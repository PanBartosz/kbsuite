import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTimeline } from '../src/lib/timer/lib/timeline'
import { computePlanTotals } from '../src/lib/timer/lib/planTotals'
import { buildWorkoutSummary } from '../src/lib/stats/workoutSummary'
import { prepareShareCard } from '../src/lib/stats/shareCard'

test('plan totals match the actual timer including final rests and transitions', () => {
  let cases = 0
  for (const restAfterSeconds of [undefined, 0, 25]) {
    for (const transitionAfterSeconds of [undefined, '', 0, 45]) {
      for (const repetitions of [0, 1, 3]) {
        for (const setCount of [1, 2, 4]) {
          for (const roundCount of [1, 2, 3]) {
            const plan = {
              preStartSeconds: 15,
              rounds: Array.from({ length: roundCount }, () => ({
                repetitions, restAfterSeconds, transitionAfterSeconds,
                sets: Array.from({ length: setCount }, (_, i) => ({
                  repetitions: i + 2, workSeconds: 30, restSeconds: 10, transitionSeconds: 5
                }))
              }))
            }
            const expected = { work: 0, rest: 0, total: 0 }
            for (const phase of buildTimeline(plan)) {
              expected[phase.type === 'work' ? 'work' : 'rest'] += phase.durationSeconds
              expected.total += phase.durationSeconds
            }
            assert.deepEqual(computePlanTotals(plan), expected, JSON.stringify(plan))
            cases++
          }
        }
      }
    }
  }
  assert.equal(cases, 324)
})

test('share card merges breaks without modifying the log or shifting highlights', () => {
  const sets = [
    { type: 'prep', duration_s: 30 },
    { type: 'work', set_label: 'Swing', reps: 12, weight: 20, duration_s: 40 },
    { type: 'rest', duration_s: 15 },
    { type: 'roundTransition', duration_s: 20 },
    { set_label: 'Press', reps: 6, weight: 16, duration_s: 20 }
  ]
  const copy = structuredClone(sets)
  const card = prepareShareCard({ sets }, 'Today')
  assert.deepEqual(card.rows.map(r => r.duration_s), [40, 35, 20])
  assert.deepEqual(card.selectable, [{ index: 0, label: 'Swing' }, { index: 2, label: 'Press' }])
  assert.deepEqual(card.totals, { totalSets: 2, totalReps: 18, totalWorkSeconds: 60, tonnage: 336, avgWeight: 18 })
  assert.equal(card.summary(), card.summary())
  assert.deepEqual(sets, copy)
})

test('long share cards keep the last work set selectable', () => {
  const sets = Array.from({ length: 60 }, (_, i) => ({ type: 'work', set_label: 'Set ' + (i + 1) }))
  const card = prepareShareCard({ sets }, 'Today')
  assert.equal(card.rows.length, 60)
  assert.deepEqual(card.selectable.at(-1), { index: 59, label: 'Set 60' })
})

test('summary recognizes repeated cycles without losing unequal exercise counts or timings', () => {
  const a = { set_label: 'Clean', duration_s: 30 }
  const b = { set_label: 'Jerk', duration_s: 60 }
  const rest = { type: 'rest', duration_s: 10 }
  const cycle = buildWorkoutSummary([a, b, a, b, a, b])
  assert.equal(cycle.blocks[0].title, '3 × Session')
  assert.deepEqual(cycle.blocks[0].items.map(i => i.label), ['Clean', 'Jerk'])
  const unequal = buildWorkoutSummary([a, a, b, a, b])
  assert.deepEqual(unequal.blocks[0].items.map(i => i.count), [2, 1, 1, 1])
  const varying = buildWorkoutSummary([a, rest, { ...a, duration_s: 60 }])
  assert.deepEqual(varying.blocks[0].items.map(i => i.on), ['0:30', '1:00'])
})

test('history and compact share distinguish measured reps from a bilateral goal', () => {
  const prescription = {movement:'oalc',format:'minutes',goal:'mixed',role:'sport',style:'pace',
    effort:5,bells:1,side:'switch',target:6} as const
  const set = {set_label:'One-arm long cycle',reps:6,weight:32,duration_s:60,prescription}
  const rest = {type:'roundRest',duration_s:75}
  const card = prepareShareCard({sets:[set,rest,set,rest,set]},'Today')
  assert.equal(card.totals.totalReps,18)
  assert.equal(card.totals.tonnage,576)
  assert.equal(card.summary()[0].items[0].count,3)
  assert.equal(card.summary()[0].items[0].work,'6 reps @ 32 kg · Target 6 total · 3/side')
  const rows = buildWorkoutSummary([
    {...set,reps:0}, {...set,reps:null}, {...set,reps:5,prescription:{...prescription,target:5}},
    set, rest, {...set,prescription:{...prescription,side:undefined}}
  ]).blocks[0].items
  assert.match(rows[0].work,/^0 reps/)
  assert.match(rows[1].work,/^Reps not logged/)
  assert.equal(rows[2].work,'5 reps @ 32 kg · Target 5 total')
  assert.equal(rows[3].count,1)
  assert.match(rows[4].work,/Target 6 reps$/)
})
