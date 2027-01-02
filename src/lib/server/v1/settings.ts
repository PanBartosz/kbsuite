import { preferenceDefaults, themes } from '$lib/stores/preferenceDefaults'
import { layouts } from '$lib/bigpicture/preferences'
import { getDb } from '../db'
import { condition, endpoint, fail, mergePatch, object, result, valid, version, type Fields } from './core'

const defaults = preferenceDefaults()
const allowed: Fields = {
  theme: themes,
  'timer.bigPictureProgress': ['time', 'sets', 'simple'],
  'timer.bigPictureLayout': ['classic', ...layouts.map((l) => l.id)]
}

// Project even previously stored JSON onto explicit public fields. Local provider keys never travel.
function cleanSettings(input: Fields, strict = false, shape: Fields = defaults, path = ''): Fields {
  const clean: Fields = {}
  const template = path === 'timer.' ? { ...shape, bigPictureLayout: '', bigPictureProgress: '' } : shape
  for (const [k, value] of Object.entries(input)) {
    const field = path + k
    if (!Object.hasOwn(template, k)) {
      if (strict && k !== 'openAiKey') fail(422, 'unknown_setting', 'Unknown preference', field)
      continue
    }
    const example = template[k]
    if (object(example) && object(value)) clean[k] = cleanSettings(value, strict, example, field + '.')
    else if (Array.isArray(example) && Array.isArray(value)) {
      const templates = value.filter(
        (t) => object(t) && ['id', 'label', 'body'].every((f) => typeof t[f] === 'string')
      )
      if (strict) valid(templates.length === value.length, field)
      if (templates.length) clean[k] = templates.map(({ id, label, body }) => ({ id, label, body }))
    } else if (
      !object(example) &&
      !Array.isArray(example) &&
      typeof value === typeof example &&
      (!allowed[field] || allowed[field].includes(value)) &&
      (typeof value !== 'number' || Number.isFinite(value))
    )
      clean[k] = value
    else if (strict) fail(422, 'invalid_setting', 'Invalid preference', field)
  }
  return clean
}
export function readSettings(uid: string) {
  const row = getDb().prepare('SELECT data,updated_at FROM settings WHERE user_id=?').get(uid) as
    Fields | undefined
  let stored: Fields = {}
  if (row)
    try {
      stored = cleanSettings(JSON.parse(row.data))
    } catch {
      /* fall back to defaults */
    }
  const settings = mergePatch(defaults, stored)
  return { settings, saved: !!row, etag: version([uid, row?.updated_at, settings]) }
}
export function saveSettings(uid: string, input: unknown, headers: Headers, patch = false) {
  valid(object(input), 'settings')
  const db = getDb()
  return db.transaction(() => {
    const current = readSettings(uid)
    condition(headers, current.etag, patch)
    const clean = cleanSettings(patch ? mergePatch(current.settings, input) : input, true)
    db.prepare(
      `INSERT INTO settings (user_id,data,updated_at) VALUES (?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,updated_at=MAX(updated_at+1,excluded.updated_at)`
    ).run(uid, JSON.stringify(clean), Date.now())
    return readSettings(uid)
  })()
}
export const preferences = endpoint(({ uid, op, body, request }) => {
  const get = op.method === 'GET'
  const { settings, etag } = get
    ? readSettings(uid)
    : saveSettings(uid, 'settings' in body ? body.settings : body, request.headers, op.method === 'PATCH')
  return result({ settings, ...(!get ? { ok: true } : {}) }, 200, etag)
})
