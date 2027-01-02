import { createContextBuilder, alternatives, type Context as Builder } from '$lib/wod/prescribe'
import { generate, notesFor } from '$lib/wod/generate'
import { publishSheet } from '$lib/wod/publish'
import { checkSheet, compile, secondsIn, sheetSeconds, type WodPlan } from '$lib/wod/plan'
import { clone, followMain, reopen, reroll, scaleSheet, swap } from '$lib/wod/edit'
import { sessionProfile } from '$lib/wod/portable'
import { matchClock, sameClockSwaps } from '$lib/wod/adapt'
import { bellsFor, weightLimit, writeDocument } from '$lib/wod/profile'
import { explainWeight, targetText } from '$lib/wod/explain'
import type { Sheet } from '$lib/wod/model'
import { normalizePlan } from '$lib/timer/lib/workoutPlan'
import { requireOwnedWorkout, serializeWorkout, serializePlannedWorkout } from '../api-v1'
import { sessionInputs, workoutRequest } from './wod-context'
import { phases, timerPlan } from './preview'
import {
  type Context,
  type Fields,
  endpoint,
  fail,
  keys,
  object,
  owned,
  result,
  valid,
  validated,
  digest,
  version
} from './core'

function source(ctx: Context) {
  const { db, uid, body: b } = ctx
  valid(
    ['sheet', 'yaml_source', 'workout_id', 'completed_id', 'planned_id'].filter((k) => k in b).length === 1,
    'source',
    'Supply one source'
  )
  if ('sheet' in b) {
    valid(object(b.sheet), 'sheet')
    if (b.basis && digest(b.sheet) !== b.basis.sheet_hash)
      fail(409, 'source_changed', 'Sheet differs from preview')
    return
  }
  let source = b.yaml_source,
    etag: string | undefined
  if (b.planned_id) {
    const row = owned(
      db.prepare('SELECT * FROM planned_workouts WHERE id=? AND user_id=?').get(b.planned_id, uid)
    )
    const plan = serializePlannedWorkout(row)
    source = plan.yaml_source
    etag = version(plan)
  } else if (b.workout_id) {
    const workout = serializeWorkout(owned(requireOwnedWorkout(b.workout_id, uid)))
    source = workout.yaml_source
    etag = version(workout)
  } else if (b.completed_id) {
    const row = owned(
      db
        .prepare(
          `SELECT w.yaml_source FROM completed_wods w JOIN completed_workouts c
      ON c.id=w.completed_workout_id WHERE c.id=? AND c.user_id=?`
        )
        .get(b.completed_id, uid)
    ) as Fields
    source = row.yaml_source
    etag = version(source)
  }
  if (b.source_etag && etag !== b.source_etag) fail(412, 'version_conflict', 'Source changed')
  if (b.basis && digest(source) !== b.basis.yaml_hash)
    fail(409, 'source_changed', 'YAML differs from preview')
  return timerPlan(source).raw as WodPlan
}
function clocks(sheet: Sheet, c: Builder) {
  const plan = normalizePlan(compile(sheet, c.rules))
  return JSON.stringify(
    [false, true].map((guided) =>
      phases(plan, guided).map((p: { type: string; duration_s: number }) => [p.type, p.duration_s])
    )
  )
}
function station(sheet: Sheet, op: Fields) {
  const b = sheet.blocks[op.block]
  valid(Number.isInteger(op.block) && b, 'block', 'Expected a zero-based block index')
  const s = b.stations[op.station]
  valid(Number.isInteger(op.station) && s, 'station', 'Expected a zero-based station index')
  if (op.expected_movement !== undefined && op.expected_movement !== s.id)
    fail(409, 'movement_changed', 'Unexpected movement at this station')
  return { b, s }
}

function edit(sheet: Sheet, c: Builder, op: Fields, keep: boolean, warnings: string[]) {
  const draft = clone(sheet)
  if (op.op === 'match_clock') {
    const adjusted = matchClock(c, sheet, op.choices)
    if (adjusted.issues.length) fail(422, 'no_match', adjusted.issues.join(' '), 'choices')
    warnings.push(...adjusted.warnings)
    return adjusted.result
  }
  if (op.op === 'omit_loads') {
    for (const block of draft.blocks)
      for (const s of block.stations) {
        valid(!(s.kg && block.locked), 'block', 'Unlock the block before removing its weights')
        delete s.kg
      }
    return draft
  }
  const block = draft.blocks[op.block]
  valid(Number.isInteger(op.block) && block, 'block', 'Expected a zero-based block index')
  if (op.op === 'lock') {
    valid(typeof op.locked === 'boolean', 'locked')
    block.locked = op.locked
    return draft
  }
  if (block.locked) fail(409, 'locked_block', 'Unlock this block first')
  if (op.op === 'reroll') return reroll(c, sheet, op.block, keep)
  const { s } = station(draft, op)
  valid(typeof op.expected_movement === 'string', 'expected_movement', 'Identify the current movement')
  if (op.op === 'swap') draft.blocks[op.block] = swap(c, block, op.station, op.movement)
  else if (op.op === 'set_load') {
    const movement = c.movements.get(s.id)!
    valid(
      movement.bells &&
        bellsFor(c.athlete, movement).includes(op.kg_per_bell) &&
        op.kg_per_bell <= weightLimit(c.athlete, movement),
      'kg_per_bell',
      'Choose an available weight within the profile limit'
    )
    s.kg = op.kg_per_bell
  } else fail(422, 'unknown_operation', 'Unknown WOD operation', 'op')
  return followMain(c, sheet, draft, keep)
}

function build(ctx: Context) {
  const { body, op } = ctx
  const fresh = op.id === 'previewWod'
  const common = ['day', 'time_zone', 'request', 'profile', 'omit_plan', 'basis', 'include_phases', 'guided']
  const sources = [
    'sheet',
    'yaml_source',
    'planned_id',
    'workout_id',
    'completed_id',
    'source_etag',
    'keep_clock'
  ]
  keys(
    body,
    fresh
      ? common
      : [
          ...common,
          ...sources,
          ...(op.id === 'listAlternatives' ? ['block', 'station', 'expected_movement'] : ['operations'])
        ]
  )
  for (const flag of ['keep_clock', 'include_phases', 'guided'])
    if (flag in body) valid(typeof body[flag] === 'boolean', flag)
  const { history, athlete, basis, day } = sessionInputs(ctx)
  const original = fresh ? undefined : source(ctx)
  const context = createContextBuilder()
  const effective = sessionProfile(athlete, original)
  const request = workoutRequest(effective, day, body.request)
  let c = context(effective, request, history)
  let sheet = fresh ? generate(c) : original ? reopen(original, c) : checkSheet(body.sheet, c.rules)
  if (!fresh) {
    c = context(
      effective,
      {
        ...c.request,
        goal: sheet.goal,
        minutes:
          body.request?.minutes ??
          Math.min(
            c.rules.policy.maxMinutes,
            Math.max(c.request.minutes, Math.ceil(sheetSeconds(sheet, c) / 60))
          )
      },
      history
    )
  }
  const before = sheet
  const warnings: string[] = []
  if (op.id === 'listAlternatives') {
    const { b, s } = station(sheet, body)
    const options =
      (body.keep_clock ?? !!original) ? sameClockSwaps(c, b, body.station) : alternatives(c, b, body.station)
    return result({
      movement: s.id,
      items: options.filter((m) => m.id !== s.id).map((m) => ({ id: m.id, name: m.name, bells: m.bells }))
    })
  }
  if (!fresh) {
    valid(
      Array.isArray(body.operations) && body.operations.length > 0 && body.operations.length <= 24,
      'operations'
    )
    for (const change of body.operations) {
      keys(change, [
        'op',
        'block',
        'station',
        'expected_movement',
        'movement',
        'locked',
        'kg_per_bell',
        'scale',
        'choices'
      ])
      const keep = (body.keep_clock ?? !!original) || change.op === 'match_clock'
      const previous = sheet
      if (change.op === 'scale') {
        valid(typeof change.scale === 'string', 'scale')
        const next = context(effective, { ...c.request, scale: change.scale }, history)
        sheet = scaleSheet(next, sheet, c, keep)
        c = next
      } else {
        if (change.op === 'reroll')
          c = context(effective, { ...c.request, seed: c.request.seed + 1 }, history)
        sheet = edit(sheet, c, change, keep, warnings)
      }
      if (keep && clocks(previous, c) !== clocks(sheet, c))
        fail(422, 'clock_changed', 'This change would alter the shared clock')
    }
  }
  const published = publishSheet(sheet, c.rules)
  sheet = published.sheet
  const yaml = writeDocument(published.plan)
  const duration = sheetSeconds(sheet, c)
  if (duration > c.seconds) warnings.push('Session exceeds the requested time.')
  const missing: Fields[] = []
  const blocks = sheet.blocks.map((block, i) => ({
    index: i,
    role: block.role,
    duration_s: secondsIn(block, c),
    stations: block.stations.map((station, j) => {
      const m = c.movements.get(station.id)!
      const weight = explainWeight(c, sheet, block, station)
      if (m.bells && !station.kg && !m.rehearses)
        missing.push({
          block: i,
          station: j,
          movement: m.id,
          reason: !bellsFor(c.athlete, m).length
            ? 'equipment_unavailable'
            : weight.suggested
              ? 'open_load'
              : 'missing_reference'
        })
      return {
        id: m.id,
        name: m.name,
        target: targetText(c, block, station),
        bells: m.bells,
        kg_per_bell: station.kg ?? null,
        total_kg: station.kg ? station.kg * m.bells : null,
        weight
      }
    })
  }))
  return result({
    title: sheet.title,
    sheet,
    request: c.request,
    duration_s: duration,
    blocks,
    yaml_source: yaml,
    timer_ready: true,
    builder_editable: true,
    unresolved_loads: missing,
    warnings,
    reasoning: notesFor(c, sheet),
    basis: { ...basis, yaml_hash: digest(yaml), sheet_hash: digest(sheet) },
    ...(fresh
      ? {}
      : {
          changed_blocks: sheet.blocks.flatMap((b, i) => (digest(b) === digest(before.blocks[i]) ? [] : [i]))
        }),
    ...(body.include_phases ? { phases: phases(normalizePlan(published.plan), body.guided === true) } : {})
  })
}
export const buildWod = endpoint((ctx) => validated('wod', () => build(ctx)))
