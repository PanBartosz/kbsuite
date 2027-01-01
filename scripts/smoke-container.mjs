// Run against a disposable container: this exercises real SQLite writes.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const base = new URL(process.argv[2] || 'http://127.0.0.1:4180')
assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local, disposable container')
const cookies = new Map()
const request = async (path, options = {}, expectedStatus) => {
  const response = await fetch(new URL(path, base), {
    ...options,
    signal: AbortSignal.timeout(10000),
    headers: {
      Origin: base.origin,
      Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      ...options.headers
    }
  })
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0]
    const separator = pair.indexOf('=')
    cookies.set(pair.slice(0, separator), pair.slice(separator + 1))
  }
  assert(expectedStatus ? response.status === expectedStatus : response.ok, `${options.method || 'GET'} ${path}: HTTP ${response.status}`)
  return response
}

let ready = false
for (let attempt = 0; attempt < 40; attempt++) {
  try {
    await request('/')
    ready = true
    break
  } catch {
    await delay(500)
  }
}
assert(ready, 'Container did not become ready')

for (const path of ['/wod', '/plan', '/timer', '/big-picture', '/programs', '/workouts', '/history', '/service-worker.js']) {
  await request(path)
}
const session = await (await request('/api/session')).json()
assert(session.userId, 'Session was not initialized')
const library = await (await request('/api/workouts')).json()
assert(library.workouts?.length > 0, 'Workout templates were not seeded')
const programs = await (await request('/api/program-runs')).json()
assert(Array.isArray(programs.items), 'Program storage is unavailable')

const empty = await (await request('/api/wod-profile')).json()
assert.equal(empty.userId, session.userId)
assert.equal(empty.revision, 0)
assert.equal(empty.profile, null)
const profile = {
  version: 1, singles: [8, 12, 16], pairs: [], equipment: [], preferred: [], excluded: [],
  references: [], unavailableFormats: [], aliases: [], progression: 'return', since: '2026-01-01',
  minutes: 45, goal: 'auto', scale: 'base', firstSide: 'right'
}
const update = {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...empty, profile })
}
assert.equal((await (await request('/api/wod-profile', update)).json()).revision, 1)
await request('/api/wod-profile', update, 409)
assert.deepEqual((await (await request('/api/wod-profile')).json()).profile, profile)

const prescription = {
  goal: 'engine', role: 'conditioning', format: 'swing-minute', style: 'clock',
  movement: 'swing', bells: 1, kg: 16, target: 14, effort: 6, side: 'switch'
}
const wodSource = JSON.stringify({
  title: 'Container smoke test',
  wod: { version: 1, goal: 'engine', firstSide: 'right', effort: 6 },
  rounds: [{ label: 'Smoke', role: 'conditioning', style: 'clock', formatId: 'swing-minute', repetitions: 1,
    sets: [{ label: 'Swings', movementId: 'swing', workSeconds: 30, weight: 16, bells: 1, plannedReps: 14 }] }]
})
const created = await (await request('/api/completed-workouts', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    title: 'Container smoke test',
    durationSeconds: 30, wodSource, notes: 'Private note',
    entries: [{ id: 'smoke-set', phaseIndex: 0, roundLabel: 'Smoke', setLabel: 'Swings', type: 'work', durationSeconds: 30, loggedReps: 12, weight: 16, prescription },
      { id: 'rest', phaseIndex: 1, type: 'rest', durationSeconds: 10 }]
  })
})).json()
assert(created.item?.id, 'Workout was not saved')
const url = '/api/completed-workouts/' + encodeURIComponent(created.item.id)
try {
  assert.equal((await (await request(url)).json()).item.yaml_source, wodSource)
  const training = await (await request('/api/completed-workouts?training=1')).json()
  assert.equal(training.userId, session.userId)
  const summary = training.items.find(item => item.id === created.item.id)
  assert.equal(summary.sets.length, 1)
  assert.equal(summary.notes, undefined)
  assert.deepEqual(summary.sets[0].prescription, prescription)
  const history = await (await request('/api/completed-workouts')).json()
  const saved = history.items?.find(item => item.id === created.item.id)
  assert.equal(saved?.sets?.[0]?.reps, 12, 'Saved reps did not round-trip')
  assert.equal(saved?.sets?.[0]?.weight, 16, 'Saved weight did not round-trip')
} finally {
  await request(url, { method: 'DELETE' })
  await request(url, {}, 404)
}
console.log('Container smoke test passed: routes, sessions, templates, programs, WOD profiles, plans, and result storage')
