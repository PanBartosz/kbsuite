import { getDb } from '../db'
import { readProfile, parseDocument, writeDocument, requestFor } from '$lib/wod/profile'
import { analyse, withEstimates } from '$lib/wod/history'
import type { Athlete } from '$lib/wod/model'
import {
  endpoint,
  expectVersion,
  fail,
  keys,
  mergePatch,
  object,
  result,
  valid,
  validated,
  version,
  yamlResult
} from './core'
import { training } from './training'
import { operations } from './registry'

export const identity = endpoint(({ user }) =>
  result({
    userId: user.userId,
    username: user.username,
    isAnonymous: user.isAnonymous,
    contract: '1.1.0',
    capabilities: operations.map((o) => o.id)
  })
)

export function profileFor(uid: string) {
  const row = getDb().prepare('SELECT data,revision FROM wod_profiles WHERE user_id=?').get(uid) as
    { data: string; revision: number } | undefined
  const profile: Athlete | null = row ? JSON.parse(row.data) : null
  return {
    profile,
    revision: row?.revision ?? 0,
    etag: row ? version([uid, row.revision, row.data]) : undefined
  }
}

export function storeProfile(uid: string, revision: number, profile: Athlete) {
  const db = getDb()
  const data = JSON.stringify(profile)
  if (data.length > 256000) fail(413, 'too_large', 'Profile too large')
  const saved =
    revision === 0
      ? db.prepare('INSERT OR IGNORE INTO wod_profiles(user_id,data,revision) VALUES(?,?,1)').run(uid, data)
      : db
          .prepare('UPDATE wod_profiles SET data=?,revision=revision+1 WHERE user_id=? AND revision=?')
          .run(data, uid, revision)
  return saved.changes === 1
}
function existing(p: Athlete | null) {
  if (!p) fail(404, 'profile_missing', 'Create a training profile first')
  return p
}
export const getProfile = endpoint(({ uid }) => {
  const { profile, etag } = profileFor(uid)
  return result(existing(profile), 200, etag)
})
export const exportProfile = endpoint((ctx) => {
  let p = existing(profileFor(ctx.uid).profile)
  if (ctx.query.get('estimates') === '1') {
    const zone = ctx.query.get('time_zone') ?? 'UTC'
    const day =
      ctx.query.get('day') ??
      validated('time_zone', () => new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(Date.now()))
    const history = training(ctx.uid, day, zone)
    p = withEstimates(p, analyse(p, requestFor(p, day), { ...history, planned: [] }))
  }
  return yamlResult(writeDocument(p))
})
function compare(
  previous: unknown,
  next: unknown,
  path = '',
  changed: string[] = [],
  removed: string[] = []
) {
  if (object(previous) && object(next)) {
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)]))
      compare(previous[key], next[key], path ? path + '.' + key : key, changed, removed)
  } else if (JSON.stringify(previous) !== JSON.stringify(next)) {
    if (next === undefined) removed.push(path)
    else changed.push(path)
  }
  return { changed, removed }
}
export const profileChange = endpoint((ctx) => {
  const { uid, body, op } = ctx
  const prior = profileFor(uid)
  const preview = op.id === 'previewProfile'
  if (!preview) expectVersion(ctx, prior.etag, true)
  const input = preview
    ? body
    : op.method === 'PATCH'
      ? { patch: body }
      : 'yaml_source' in body
        ? body
        : { profile: body }
  keys(input, ['patch', 'profile', 'yaml_source'])
  valid(Object.keys(input).length === 1, 'body', 'Choose one of profile, patch, yaml_source')
  if ('patch' in input) valid(object(input.patch), 'patch')
  if ('yaml_source' in input) valid(typeof input.yaml_source === 'string', 'yaml_source')
  const profile = validated('profile', () =>
    readProfile(
      'patch' in input
        ? mergePatch(existing(prior.profile), input.patch)
        : 'yaml_source' in input
          ? parseDocument(input.yaml_source)
          : input.profile
    )
  )
  if (JSON.stringify(profile).length > 256000) fail(413, 'too_large', 'Profile too large')
  const diff = compare(prior.profile ?? {}, profile)
  if (preview)
    return result({
      userId: uid,
      username: ctx.user.username,
      base_etag: prior.etag ?? null,
      revision: prior.revision,
      profile,
      ...diff,
      warnings: diff.removed.length ? ['Review removed fields before replacing this profile.'] : []
    })
  if ((diff.changed.length || diff.removed.length) && !storeProfile(uid, prior.revision, profile))
    fail(412, 'version_conflict', 'Profile changed')
  const saved = profileFor(uid)
  return result(saved.profile, prior.revision ? 200 : 201, saved.etag)
})
