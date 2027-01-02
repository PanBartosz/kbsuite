import assert from 'node:assert/strict'
import { test } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

test('OpenAPI describes every public and authenticated operation', async ({ baseURL }) => {
  const doc = await (await fetch(baseURL + '/api/v1/openapi.json')).json()
  const { operations } = await (await fetch(baseURL + '/api/v1')).json()
  const dir = 'src/routes/api/v1'
  const routes = [],
    contract = [],
    ids = new Set()
  for (const path of readdirSync(dir, { recursive: true }).filter((p) => p.endsWith('+server.ts'))) {
    const route = ('/api/v1/' + path).replace('/+server.ts', '').replace('[id]', '{id}')
    const code = readFileSync(join(dir, path), 'utf8')
    for (const [, method] of code.matchAll(/export (?:const |\{ )(GET|POST|PATCH|PUT|DELETE)\b/g))
      routes.push(method + ' ' + route)
  }
  for (const [path, verbs] of Object.entries(doc.paths))
    for (const [verb, op] of Object.entries(verbs)) {
      const method = verb.toUpperCase()
      contract.push(method + ' ' + path)
      assert.ok(op.operationId && !ids.has(op.operationId), path)
      ids.add(op.operationId)
      const params = (op.parameters ?? []).map((p) => p.in + p.name)
      assert.equal(new Set(params).size, params.length, path)
      const registry = operations.find((o) => o.path === path && o.method === method)
      if (['/api/v1', '/api/v1/openapi', '/api/v1/openapi.json'].includes(path))
        assert.deepEqual(op.security, [])
      else {
        assert.equal(registry?.id, op.operationId)
        assert.equal(registry.effect, op['x-effect'])
        assert.deepEqual(op.security, [{ bearerAuth: [] }])
      }
    }
  assert.deepEqual(contract.sort(), routes.sort())
  for (const [, path] of JSON.stringify(doc).matchAll(/"\$ref":"#\/([^"]+)"/g)) {
    assert.ok(
      path.split('/').reduce((data, k) => data?.[k], doc),
      path
    )
  }
})

test('personal token covers the whole training flow without a browser', async ({ baseURL: origin }) => {
  const partnerName = 'partner-' + crypto.randomUUID()
  const req = async (path, { headers = {}, method = 'GET', body, status = 200 } = {}) => {
    const resp = await fetch(origin + '/api/' + path, {
      method,
      headers: { origin, 'content-type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined
    })
    if (resp.status !== status)
      throw Error(
        method + ' ' + path + ' ' + resp.status + ' vs ' + status + ' ' + (await resp.text()).slice(0, 320)
      )
    return [resp.headers, await resp.json()]
  }

  const [cookieHeader, owner] = await req('auth/register', {
    method: 'POST',
    body: { username: 'plan-' + crypto.randomUUID(), password: crypto.randomUUID() }
  })
  const cookie = { cookie: cookieHeader.get('set-cookie').split(';')[0] }
  const [, apiKey] = await req('api-tokens', {
    method: 'POST',
    body: { name: 'audit' },
    headers: cookie,
    status: 201
  })
  const token = { authorization: 'Bearer ' + apiKey.token }
  const [, me] = await req('v1/me', { headers: token })
  const [, uiProfile] = await req('wod-profile', { headers: cookie })
  const [, guest] = await req('wod-profile', { headers: token })
  assert.equal(owner.userId, me.userId)
  assert.equal(uiProfile.userId, me.userId)
  assert.notEqual(guest.userId, me.userId)
  await req('v1/me', { headers: cookie, status: 401 })
  await req('v1/me', { headers: { ...token, 'x-expected-user-id': 'other' }, status: 409 })
  assert.equal(
    (
      await fetch(origin + '/api/v1/wod-profile/preview', {
        method: 'POST',
        headers: { ...token, 'content-type': 'application/json' },
        body: '{'
      })
    ).status,
    400
  )
  const agent = async (path, method = 'GET', body, status = 200, extra = {}) =>
    (await req('v1/' + path, { method, body, status, headers: { ...token, ...extra } }))[1]
  const getContext = () => agent('wod/context?day=2027-01-03&time_zone=Europe/Warsaw')
  assert.equal((await getContext()).needs_profile, true)
  await agent('wod/context?day=bad&time_zone=Europe/Warsaw', 'GET', undefined, 422)
  await agent('wod/context?day=2027-01-01&time_zone=bad', 'GET', undefined, 422)
  const profile = {
    version: 1,
    since: '2027-01-03',
    progression: 'return',
    singles: [16, 20, 24],
    pairs: [24],
    equipment: ['band'],
    preferred: ['band-pass-through'],
    excluded: ['pull-up'],
    unavailableFormats: [],
    aliases: [],
    references: [],
    minutes: 45,
    goal: 'mixed',
    scale: 'base',
    firstSide: 'right'
  }
  const preview = await agent('wod-profile/preview', 'POST', { profile })
  assert.equal(preview.userId, me.userId)
  await agent('wod-profile', 'GET', undefined, 404)
  await agent('wod-profile', 'PUT', profile, 428)
  await agent('wod-profile', 'PUT', profile, 201, { 'If-None-Match': '*' })
  const [profileHeaders, p1] = await req('v1/wod-profile', { headers: token })
  assert.match(profileHeaders.get('cache-control'), /no-store/)
  assert.equal(p1.minutes, 45)
  const catalog = await agent('wod/catalog')
  assert.equal(catalog.movements.find((m) => m.id === 'pull-up').available, false)
  const match = { 'If-Match': profileHeaders.get('etag') }
  await agent('wod-profile', 'PATCH', { minutes: 46 }, 200, match)
  await agent('wod-profile', 'PATCH', { minutes: 45 }, 412, match)
  const exported = await fetch(origin + '/api/v1/wod-profile/export', { headers: token })
  assert.match(await exported.text(), /minutes: 46/)
  const inputs = {
    day: '2027-01-03',
    time_zone: 'Europe/Warsaw',
    request: {
      minutes: 45,
      seed: 17,
      focus: 'oalc',
      goal: 'mixed',
      rack: { singles: [24], pairs: [24], equipment: ['band'] }
    }
  }
  const draft = await agent('wod/preview', 'POST', inputs)
  assert.equal((await agent('wod/preview', 'POST', inputs)).yaml_source, draft.yaml_source)
  await agent('wod/preview', 'POST', { ...inputs, request: { minutes: 0 } }, 422)
  await agent('workouts/preview', 'POST', { yaml_source: 'rounds: []' }, 422)
  const manual = await agent('workouts/preview', 'POST', {
    yaml_source: 'rounds: [{sets: [{work: 30, repCounterMode: swing}]}]',
    include_phases: true
  })
  assert.equal(manual.builder_editable, false)
  assert.equal(manual.phases[0].counter, 'swing')
  assert.ok(draft.yaml_source)
  assert.ok(draft.unresolved_loads.some((m) => m.movement === 'oalc'))
  const inspected = await agent('workouts/preview', 'POST', {
    yaml_source: draft.yaml_source,
    include_phases: true
  })
  assert.equal(inspected.duration_s, draft.duration_s)
  assert.ok(inspected.phases.length > 3)

  const edit = { ...inputs, sheet: draft.sheet, basis: draft.basis }
  const block = draft.sheet.blocks.findIndex((b) => b.role === 'sport')
  const load = { op: 'set_load', block, station: 0, expected_movement: 'oalc', kg_per_bell: 24 }
  const loaded = await agent('wod/transform', 'POST', { ...edit, operations: [load] })
  assert.equal(loaded.sheet.blocks[block].stations[0].kg, 24)
  await agent(
    'wod/transform',
    'POST',
    { ...edit, operations: [{ op: 'lock', block, locked: true }, load] },
    409
  )
  const choices = await agent('wod/alternatives', 'POST', { ...edit, block, station: 0 })
  assert.ok(Array.isArray(choices.items))

  const writePlan = {
    yaml_source: draft.yaml_source,
    basis: draft.basis,
    planned_for: Date.parse('2027-01-03T11:00:00Z')
  }
  const duplicateKey = { 'Idempotency-Key': 'fixture-plan' }
  const saved = await agent('planned-workouts', 'POST', writePlan, 201, duplicateKey)
  const pid = saved.item.id
  assert.ok(saved.links.big_picture.endsWith('?planned=' + pid))
  assert.equal((await agent('planned-workouts', 'POST', writePlan, 201, duplicateKey)).item.id, pid)
  await agent('planned-workouts', 'POST', { ...writePlan, title: 'Another' }, 409, duplicateKey)
  await agent('planned-workouts', 'POST', writePlan, 409, { 'Idempotency-Key': 'stale' })
  const [planHeaders] = await req('v1/planned-workouts/' + pid, { headers: token })
  const matchPlan = { 'If-Match': planHeaders.get('etag') }
  await agent('planned-workouts/' + pid, 'PATCH', { notes: 'Keep' }, 200, matchPlan)
  await req('planned-workouts', {
    method: 'POST',
    headers: cookie,
    status: 409,
    body: {
      id: pid,
      plannedFor: writePlan.planned_for,
      expectedUpdatedAt: saved.item.updated_at,
      notes: 'Old'
    }
  })
  await agent('planned-workouts/' + pid, 'PATCH', { notes: 'Conflict' }, 412, matchPlan)
  const prescription = {
    movement: 'oalc',
    role: 'sport',
    goal: 'mixed',
    format: 'oalc',
    effort: 6,
    style: 'pace',
    bells: 1,
    side: 'switch',
    target: 6,
    kg: 24
  }
  const log = await agent(
    'completed-workouts',
    'POST',
    {
      title: 'Example',
      planned_workout_id: pid,
      wod_source: draft.yaml_source,
      started_at: Date.parse('2025-01-01T23:10:00Z'),
      sets: [
        { set_label: 'OALC', reps: 6, weight: 24, prescription },
        { reps: 8, weight: 32 }
      ]
    },
    201
  )
  const hid = log.item.id
  const base = 'completed-workouts/' + hid
  const [h] = await req('v1/' + base, { headers: token })
  const beforeCorrection = await getContext()
  const [, uiHistory] = await req('completed-workouts', { headers: cookie })
  assert.equal(uiHistory.items[0].etag, h.get('etag'))
  const change = { set_changes: [{ id: log.item.sets[0].id, reps: 5, quality: 'breaks' }] }
  const updated = await agent(base, 'PATCH', change, 200, { 'If-Match': h.get('etag') })
  await req(base, {
    method: 'PUT',
    headers: cookie,
    body: { expectedVersion: uiHistory.items[0].etag, notes: 'Stale' },
    status: 409
  })
  const afterCorrection = await getContext()
  assert.notEqual(beforeCorrection.basis.history, afterCorrection.basis.history)
  const [revised] = await req('v1/' + base, { headers: token })
  await agent(base, 'PATCH', { notes: 'Private' }, 200, { 'If-Match': revised.get('etag') })
  assert.equal((await getContext()).basis.history, afterCorrection.basis.history)
  assert.ok(!JSON.stringify(await getContext()).includes('Private'))
  assert.deepEqual(
    updated.item.sets.map((s) => s.id),
    log.item.sets.map((s) => s.id)
  )
  assert.equal(updated.item.sets[0].target.reps_per_side, 3)
  assert.equal(updated.item.sets[0].actual.reps, 5)
  await agent(base, 'PATCH', change, 412, { 'If-Match': h.get('etag') })
  assert.equal((await agent(base + '/wod')).item.yaml_source, draft.yaml_source)
  assert.equal(
    (await agent('completed-workouts?view=summary&time_zone=Europe/Warsaw&from=2025-01-02&to=2025-01-03'))
      .total,
    1
  )
  assert.equal(
    (await agent('completed-workouts?view=summary&time_zone=UTC&from=2025-01-02&to=2025-01-03')).total,
    0
  )
  const [prefs] = await req('v1/settings', { headers: token })
  const patched = await agent(
    'settings',
    'PATCH',
    { settings: { timer: { bigPictureLayout: 'halves' }, openAiKey: 'local-only' } },
    200,
    { 'If-Match': prefs.get('etag') }
  )
  assert.ok(!('openAiKey' in patched.settings))
  assert.equal(patched.settings.timer.bigPictureLayout, 'halves')
  assert.equal(patched.settings.timer.audioEnabled, true)

  const [headers2] = await req('auth/register', {
    method: 'POST',
    body: { username: partnerName, password: crypto.randomUUID() }
  })
  const [, secondKey] = await req('api-tokens', {
    method: 'POST',
    body: { name: 'partner' },
    headers: { cookie: headers2.get('set-cookie').split(';')[0] },
    status: 201
  })
  const second = { authorization: 'Bearer ' + secondKey.token }
  const partner = (path, method = 'GET', body, status = 200, extra = {}) =>
    agent(path, method, body, status, { ...second, ...extra })
  await partner('planned-workouts/' + pid, 'GET', undefined, 404)
  await partner(base + '/wod', 'GET', undefined, 404)
  await partner(base + '/hr', 'GET', undefined, 404)
  await partner('wod-profile', 'GET', undefined, 404)
  const loadedPlan = await agent(
    'planned-workouts',
    'POST',
    {
      title: 'Shared clock',
      notes: 'private',
      tags: ['private'],
      planned_for: writePlan.planned_for,
      yaml_source: loaded.yaml_source
    },
    201
  )
  const sharePath = 'planned-workouts/' + loadedPlan.item.id + '/share'
  const previewInvite = await agent(sharePath + '/preview', 'POST', { recipient: partnerName })
  assert.ok(!previewInvite.invite.yaml_source.includes('weight:'))
  assert.equal(previewInvite.invite.notes, '')
  assert.deepEqual(previewInvite.invite.tags, [])
  assert.equal((await partner('shared-workouts')).pendingCount, 0)
  const reviewed = { recipient: partnerName, preview_hash: previewInvite.preview_hash }
  const hdr = { 'Idempotency-Key': 'fixture-send', 'If-Match': previewInvite.plan_etag }
  await agent(sharePath, 'POST', { ...reviewed, message: 'changed' }, 409, hdr)
  const sent = await agent(sharePath, 'POST', reviewed, 201, hdr)
  assert.equal((await agent(sharePath, 'POST', reviewed, 201, hdr)).invite.id, sent.invite.id)
  const invitePath = 'shared-workouts/' + sent.invite.id
  const accept = { 'Idempotency-Key': 'fixture-accept', 'If-Match': sent.invite.etag }
  const copy = await partner(invitePath, 'PATCH', { action: 'accept' }, 200, accept)
  assert.equal(
    (await partner(invitePath, 'PATCH', { action: 'accept' }, 200, accept)).planned.id,
    copy.planned.id
  )
  assert.equal((await partner('planned-workouts')).items.length, 1)
  await partner('wod-profile', 'PUT', { ...profile, singles: [12, 16, 20], pairs: [16] }, 201, {
    'If-None-Match': '*'
  })
  const matched = await partner('wod/transform', 'POST', {
    day: inputs.day,
    time_zone: inputs.time_zone,
    planned_id: copy.planned.id,
    operations: [{ op: 'match_clock' }],
    include_phases: true
  })
  await partner('wod/transform', 'POST', {
    day: inputs.day,
    time_zone: inputs.time_zone,
    sheet: matched.sheet,
    request: matched.request,
    basis: matched.basis,
    operations: [{ op: 'lock', block, locked: true }]
  })
  assert.deepEqual(
    matched.phases.map((p) => [p.type, p.duration_s]),
    inspected.phases.map((p) => [p.type, p.duration_s])
  )

  const spec = { kind: 'dep-total-work', startDate: inputs.day }
  const pPreview = await agent('program-runs/preview', 'POST', { spec })
  assert.ok(pPreview.workouts.length)
  const run = await agent('program-runs', 'POST', { spec }, 201)
  const programPath = 'program-runs/' + run.item.id
  assert.deepEqual((await agent(programPath + '/compare')).candidates, [])
  const schedule = await agent(programPath + '/generate', 'POST', {}, 200, { 'Idempotency-Key': 'schedule' })
  assert.equal(schedule.planned.length, pPreview.workouts.length)
  const payload = { version: 'v1', config: { window: 15 }, block: 'GS' }
  await agent(base + '/hr-interval-analysis', 'POST', { analysis: payload })
  assert.deepEqual((await agent(base + '/hr-interval-analysis')).analysis, payload)
  assert.equal((await agent('hr-interval-analysis')).items[0].id, hid)
  assert.ok((await agent(base + '/similar')).suggestions)

  // Import the same training log twice, preserving its links, times, WOD, original file and analysis.
  const tcx = `<TrainingCenterDatabase><Activities><Activity><Lap><Track>
<Trackpoint><Time>2027-01-02T09:00:00Z</Time><HeartRateBpm><Value>120</Value></HeartRateBpm></Trackpoint>
<Trackpoint><Time>2027-01-02T09:01:00Z</Time><HeartRateBpm><Value>150</Value></HeartRateBpm></Trackpoint>
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`
  const form = new FormData()
  form.set('file', new Blob([tcx]), 'fixture.tcx')
  const upload = await fetch(origin + '/api/v1/' + base + '/hr?sync_times=0', {
    method: 'POST',
    headers: { ...token, origin },
    body: form
  })
  assert.equal(upload.status, 200)
  assert.equal((await upload.json()).summary.maxHr, 150)
  await partner(base + '/hr/file', 'GET', undefined, 404)
  const dir = await mkdtemp(join(tmpdir(), 'kb-cli-'))
  try {
    const run = async (key, ...args) =>
      (
        await promisify(execFile)(process.execPath, ['scripts/kb.mjs', ...args], {
          env: { ...process.env, KB_TOKEN: key.token, KB_URL: origin, KB_USER_ID: '' }
        })
      ).stdout
    const cli = async (key, ...args) => JSON.parse(await run(key, ...args))
    const path = join(dir, 'history.json')
    const file = join(dir, 'profile.yaml')
    await writeFile(file, await run(apiKey, 'profile', 'export'))
    assert.ok((await cli(secondKey, 'profile', 'diff', file)).changed.includes('minutes'))
    assert.ok((await cli(secondKey, 'profile', 'import', file)).verified)
    assert.equal((await cli(secondKey, 'profile', 'import', file)).saved, false)
    assert.equal(await run(secondKey, 'profile', 'export'), await run(apiKey, 'profile', 'export'))
    assert.equal((await cli(apiKey, 'history', 'export', path)).sessions, 1)
    const imported = await cli(secondKey, 'history', 'import', path)
    assert.equal(imported.created, 2)
    assert.equal(imported.hr, 1)
    assert.equal(imported.analyses, 1)
    assert.deepEqual(imported.missing, [])
    const repeat = await cli(secondKey, 'history', 'import', path)
    assert.equal(repeat.created, 0)
    assert.equal(repeat.skipped, 2)
    assert.deepEqual(repeat.conflicts, [])
    const restored = (await partner('completed-workouts')).items[0]
    const restoredPath = 'completed-workouts/' + restored.id
    assert.equal(restored.started_at, log.item.started_at)
    assert.equal(restored.created_at, log.item.created_at)
    assert.equal(restored.sets[0].actual.reps, 5)
    assert.equal(
      restored.planned_workout_id,
      imported.links.find((l) => l.source === 'planned-workouts/' + pid).id
    )
    assert.equal((await partner(restoredPath + '/wod')).item.yaml_source, draft.yaml_source)
    assert.equal((await partner(restoredPath + '/hr')).summary.maxHr, 150)
    assert.deepEqual((await partner(restoredPath + '/hr-interval-analysis')).analysis, payload)
    assert.equal(
      await (await fetch(origin + '/api/v1/' + restoredPath + '/hr/file', { headers: second })).text(),
      tcx
    )
    const wodFile = join(dir, 'wod.json')
    await writeFile(wodFile, JSON.stringify({ ...inputs, day: '2027-07-14' }))
    const generated = await cli(apiKey, 'wod', 'preview', wodFile)
    await writeFile(wodFile, JSON.stringify(generated))
    const booking = await cli(apiKey, 'wod', 'plan', wodFile)
    assert.equal(booking.planned_for, Date.parse('2027-07-14T10:00:00Z'))
    assert.equal(booking.big_picture, origin + '/big-picture?planned=' + booking.id)
    assert.equal(booking.id, (await cli(apiKey, 'wod', 'plan', wodFile)).id)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  // Clocks moved forward on March 29, 2026. Midnight to midnight was only 23 hours.
  const dst = 'completed-workouts?view=summary&time_zone=Europe/Warsaw&from=2026-03-29&to=2026-03-30&limit=1'
  for (const timestamp of [
    '2026-03-28T23:00:00Z',
    '2026-03-29T21:59:59Z',
    '2026-03-29T21:59:59Z',
    '2026-03-29T22:00:00Z'
  ]) {
    await agent(
      'completed-workouts',
      'POST',
      { title: 'DST', startedAt: Date.parse(timestamp), entries: [] },
      201
    )
  }
  const seen = new Set()
  let cursor = ''
  do {
    const page = await agent(dst + '&cursor=' + cursor)
    assert.equal(page.total, 3)
    assert.equal(page.items.length, 1)
    assert.equal(page.items[0].sets, undefined)
    assert.ok(!seen.has(page.items[0].id))
    seen.add(page.items[0].id)
    cursor = page.next_cursor
  } while (cursor)
  assert.equal(seen.size, 3)
  const scheduled = schedule.planned[0]
  const [plannedHeaders] = await req('v1/planned-workouts/' + scheduled.id, { headers: token })
  const moved = scheduled.planned_for + 3600000
  await agent('planned-workouts/' + scheduled.id, 'PATCH', { planned_for: moved }, 200, {
    'If-Match': plannedHeaders.get('etag')
  })
  assert.equal(
    (await agent(programPath)).item.workouts.find((w) => w.planned_workout_id === scheduled.id).planned_for,
    moved
  )
  await agent(base, 'DELETE')
  await partner('completed-workouts', 'POST', { id: hid, title: 'Different account' }, 409)
  await req('api-tokens/' + apiKey.item.id, { method: 'DELETE', headers: cookie })
  await agent('me', 'GET', undefined, 401)
})
