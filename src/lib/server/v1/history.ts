import { randomUUID } from 'node:crypto'
import { safeParse } from 'valibot'
import { prescriptionSchema } from '$lib/wod/model'
import { computeCompletedProgramMetrics } from '$lib/programming/metrics'
import { syncProgramWorkoutCompletion } from '../programming'
import { rankSimilarWorkouts } from '$lib/stats/workoutSimilarity'
import { workoutTotals } from '$lib/stats/totals'
import {
  clientIdFromBody,
  completedSetsForWorkout,
  insertCompletedSetRows,
  limitParam,
  offsetParam,
  parseTags,
  requireOwnedWorkout,
  serializeCompletedWorkout
} from '../api-v1'
import { getDb } from '../db'
import { hasHrDirectory } from '../hr'
import { calendar } from './training'
import { timerPlan } from './preview'
import {
  endpoint,
  expectVersion,
  fail,
  keys,
  object,
  owned,
  result,
  valid,
  validated,
  version,
  type Fields
} from './core'

const select = `SELECT c.*,EXISTS(SELECT 1 FROM completed_wods w WHERE w.completed_workout_id=c.id) AS has_wod
 FROM completed_workouts c WHERE c.user_id=?`
const stamp = 'COALESCE(started_at,finished_at,created_at)'
const one = (uid: string, id: string) =>
  owned(
    getDb()
      .prepare(select + ' AND id=?')
      .get(uid, id)
  ) as Fields
export function sessionVersion(row: Fields, sets: Fields[]) {
  return version(serializeCompletedWorkout(row, sets))
}
function decorate(row: Fields, sets: Fields[], summary = false) {
  const item = serializeCompletedWorkout(row, sets)
  const { sets: entries, ...meta } = item
  const head = { ...meta, has_wod: !!row.has_wod, totals: workoutTotals(entries) }
  if (summary) return head
  return {
    ...head,
    sets: entries.map((s) => {
      const p = s.prescription
      const bells = p?.bells ?? null
      return {
        ...s,
        target: p
          ? {
              reps: p.target ?? null,
              reps_per_side: p.side === 'switch' && p.target && p.target % 2 === 0 ? p.target / 2 : null,
              bells,
              kg_per_bell: p.kg ?? null,
              total_kg: p.kg && bells ? p.kg * bells : null,
              rpm: p.rpm ?? null
            }
          : null,
        actual: {
          reps: s.reps,
          total_kg: s.weight,
          bells,
          kg_per_bell: bells && s.weight != null ? s.weight / bells : null,
          duration_s: p && !p.performed && s.reps == null ? null : s.duration_s,
          performed: p?.performed ?? null,
          auto_filled: s.auto_filled
        }
      }
    })
  }
}
function batch(rows: Fields[], summary = false) {
  if (!rows.length) return []
  const sets = getDb()
    .prepare(
      `SELECT * FROM completed_sets WHERE completed_workout_id IN (${rows.map(() => '?').join(',')})
    ORDER BY completed_workout_id,position`
    )
    .all(...rows.map((r) => r.id)) as Fields[]
  const groups = Map.groupBy(sets, (s) => s.completed_workout_id)
  return rows.map((r) => decorate(r, groups.get(r.id) ?? [], summary))
}

export const listHistory = endpoint(({ query, db, uid }) => {
  const limit = limitParam(query.get('limit'), 200, 500),
    offset = offsetParam(query.get('offset'))
  const summary = query.get('view') === 'summary'
  const byTime =
    summary ||
    ['from', 'to', 'cursor', 'time_zone'].some((k) => query.has(k)) ||
    query.get('order') === 'performed'
  const args: (number | string)[] = [uid]
  let where = ''
  for (const key of ['from', 'to']) {
    const value = query.get(key)
    if (value == null) continue
    const zone = query.get('time_zone')
    if (value.includes('-')) valid(zone, 'time_zone', 'Supply time_zone for calendar dates')
    const ms = value.includes('-') ? calendar(zone!).start(value) : Number(value)
    valid(value.trim().length > 0, key)
    valid(Number.isSafeInteger(ms), key)
    where += ' AND ' + stamp + (key === 'from' ? '>=?' : '<?')
    args.push(ms)
  }
  const total = (
    db.prepare('SELECT COUNT(*) AS n FROM completed_workouts WHERE user_id=?' + where).get(...args) as {
      n: number
    }
  ).n
  const cursor = query.get('cursor')
  if (cursor) {
    const value = validated('cursor', () => JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')))
    valid(
      Array.isArray(value) && Number.isFinite(value[0]) && typeof value[1] === 'string' && !offset,
      'cursor'
    )
    where += ' AND (' + stamp + ',id)<(?,?)'
    args.push(value[0], value[1])
  }
  const rows = db
    .prepare(
      select + where + ' ORDER BY ' + (byTime ? stamp : 'created_at') + ' DESC,id DESC LIMIT ? OFFSET ?'
    )
    .all(...args, limit + 1, offset) as Fields[]
  const last = rows[limit - 1]
  const next =
    rows.length > limit
      ? Buffer.from(
          JSON.stringify([last.started_at ?? last.finished_at ?? last.created_at, last.id])
        ).toString('base64url')
      : null
  return result({
    items: batch(rows.slice(0, limit), summary),
    total,
    ...(byTime ? { next_cursor: next } : {})
  })
})
function session(uid: string, id: string, status = 200) {
  const row = one(uid, id),
    sets = completedSetsForWorkout(id)
  return result({ item: decorate(row, sets) }, status, sessionVersion(row, sets))
}
export const getSession = endpoint(({ uid, id }) => session(uid, id))
export const snapshot = endpoint(({ uid, id, db }) => {
  const row = one(uid, id)
  if (!row.has_wod) fail(404, 'snapshot_missing', 'No original WOD was saved')
  const item = db
    .prepare('SELECT yaml_source FROM completed_wods WHERE completed_workout_id=?')
    .get(id) as Fields
  return result({ item }, 200, version(item.yaml_source))
})
export const similar = endpoint(({ uid, id, db, query }) => {
  const source = decorate(one(uid, id), completedSetsForWorkout(id))
  const rows = db
    .prepare(select + ' AND id!=? ORDER BY created_at DESC LIMIT ?')
    .all(uid, id, limitParam(query.get('pool'), 200, 500)) as Fields[]
  const ranked = rankSimilarWorkouts(source, batch(rows), { limit: limitParam(query.get('limit'), 5, 12) })
  return result({
    source,
    suggestions: ranked.map((r) => ({
      workout: r.workout,
      score: +r.score.toFixed(3),
      reasons: r.reasons.slice(0, 4),
      totals: r.fingerprint.totals
    }))
  })
})

function numberValue(value: unknown, field: string, max = Number.MAX_SAFE_INTEGER) {
  if (value == null || value === '') return null
  const n = Number(value)
  valid(['number', 'string'].includes(typeof value) && Number.isFinite(n) && n >= 0 && n <= max, field)
  return n
}
function changeSets(id: string, sets: Fields[], changes: unknown) {
  valid(Array.isArray(changes) && changes.length > 0 && changes.length <= sets.length, 'set_changes')
  const available = new Map(sets.map((s) => [s.id, s]))
  const update = getDb()
    .prepare(`UPDATE completed_sets SET reps=?,weight=?,duration_s=?,rpe=?,prescription_json=?,auto_filled=?
    WHERE id=? AND completed_workout_id=?`)
  for (const change of changes) {
    keys(change, ['id', 'reps', 'weight', 'duration_s', 'rpe', 'quality', 'performed'])
    const row = owned(available.get(change.id))
    available.delete(change.id)
    const p = row.prescription_json ? JSON.parse(row.prescription_json) : null
    for (const key of ['quality', 'performed'])
      if (key in change) {
        valid(p, key, 'No structured prescription for this set')
        if (change[key] === null) delete p[key]
        else p[key] = change[key]
      }
    if (p) valid(safeParse(prescriptionSchema, p).success, 'prescription')
    const reps = 'reps' in change ? numberValue(change.reps, 'reps') : row.reps
    valid(reps === null || Number.isInteger(reps), 'reps')
    update.run(
      reps,
      'weight' in change ? numberValue(change.weight, 'weight') : row.weight,
      'duration_s' in change ? numberValue(change.duration_s, 'duration_s') : row.duration_s,
      'rpe' in change ? numberValue(change.rpe, 'rpe', 10) : row.rpe,
      p ? JSON.stringify(p) : null,
      'reps' in change ? 0 : row.auto_filled,
      row.id,
      id
    )
  }
}
function unlink(uid: string, id: string) {
  getDb()
    .prepare(
      `UPDATE program_workouts SET completed_workout_id=NULL,actual_metrics_json=NULL,status='planned',
    updated_at=? WHERE completed_workout_id=? AND user_id=?`
    )
    .run(Date.now(), id, uid)
}
export const removeSession = endpoint((ctx) => {
  const { uid, id, db } = ctx
  expectVersion(ctx, sessionVersion(one(uid, id), completedSetsForWorkout(id)))
  unlink(uid, id)
  db.prepare('DELETE FROM completed_workouts WHERE id=? AND user_id=?').run(id, uid)
  return result({ ok: true })
})
export const saveSession = endpoint((ctx) => {
  const { db, uid, body: b } = ctx
  if (ctx.op.method === 'PATCH')
    keys(b, ['set_changes', 'notes', 'tags', 'rpe', 'title', 'started_at', 'finished_at', 'duration_s'])
  const id = ctx.id || ('id' in b ? clientIdFromBody(b.id) : randomUUID())
  valid(id, 'id')
  const old = ctx.id ? one(uid, id) : undefined
  const sets = old ? completedSetsForWorkout(id) : []
  if (old) expectVersion(ctx, sessionVersion(old, sets))
  else if (
    db.prepare('SELECT id FROM completed_workouts WHERE id=?').get(id) ||
    ('id' in b && hasHrDirectory(id))
  )
    fail(409, 'already_exists', 'ID already in use')
  const field = (k: string, alias?: string) => (k in b ? b[k] : alias && alias in b ? b[alias] : old?.[k])
  const workout = field('workout_id', 'workoutId') || null
  const plan = field('planned_workout_id', 'plannedWorkoutId') || null
  valid(!workout || typeof workout === 'string', 'workout_id')
  valid(!plan || typeof plan === 'string', 'planned_workout_id')
  if (workout) owned(requireOwnedWorkout(workout, uid))
  if (plan) owned(db.prepare('SELECT id FROM planned_workouts WHERE id=? AND user_id=?').get(plan, uid))
  const values = [
    workout,
    plan,
    String(field('title') ?? ''),
    numberValue(field('started_at', 'startedAt'), 'started_at'),
    numberValue(field('finished_at', 'finishedAt'), 'finished_at'),
    numberValue(field('duration_s', 'durationSeconds'), 'duration_s'),
    String(field('notes') ?? ''),
    numberValue(field('rpe'), 'rpe', 10),
    JSON.stringify(parseTags(field('tags')))
  ]
  if (old)
    db.prepare(
      `UPDATE completed_workouts SET workout_id=?,planned_workout_id=?,title=?,started_at=?,finished_at=?,
    duration_s=?,notes=?,rpe=?,tags=? WHERE id=? AND user_id=?`
    ).run(...values, id, uid)
  else
    db.prepare(
      `INSERT INTO completed_workouts(id,user_id,workout_id,planned_workout_id,title,started_at,finished_at,
    duration_s,notes,rpe,tags,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(id, uid, ...values, numberValue(b.created_at, 'created_at', 8640000000000000) ?? Date.now())
  const source = b.wod_source ?? b.wodSource
  if (source != null) {
    valid(!old, 'wod_source', 'The original workout cannot be replaced')
    valid(timerPlan(source).raw?.wod?.version === 1, 'wod_source', 'Expected a WOD snapshot')
    db.prepare('INSERT INTO completed_wods(completed_workout_id,yaml_source) VALUES (?,?)').run(id, source)
  }
  const replace = 'entries' in b || 'sets' in b
  if (replace) {
    const entries = 'entries' in b ? b.entries : b.sets
    valid(Array.isArray(entries) && entries.length <= 20000, 'sets')
    for (const [i, entry] of entries.entries()) {
      const path = 'sets.' + i
      valid(object(entry), path)
      for (const field of ['round_label', 'roundLabel', 'set_label', 'setLabel', 'type']) {
        valid(entry[field] == null || typeof entry[field] === 'string', path + '.' + field)
      }
      for (const field of ['reps', 'loggedReps', 'weight', 'durationSeconds', 'duration_s', 'rpe']) {
        if (field in entry)
          numberValue(entry[field], path + '.' + field, field === 'rpe' ? 10 : Number.MAX_SAFE_INTEGER)
      }
      if (entry.prescription != null)
        valid(safeParse(prescriptionSchema, entry.prescription).success, path + '.prescription')
    }
    valid(!('set_changes' in b), 'set_changes')
    if (old) db.prepare('DELETE FROM completed_sets WHERE completed_workout_id=?').run(id)
    insertCompletedSetRows(db, id, entries)
  } else if ('set_changes' in b) changeSets(id, sets, b.set_changes)
  if (old && plan !== old.planned_workout_id) unlink(uid, id)
  if (plan && (replace || b.set_changes || plan !== old?.planned_workout_id)) {
    const entries = serializeCompletedWorkout({}, completedSetsForWorkout(id)).sets
    syncProgramWorkoutCompletion({
      userId: uid,
      completedWorkoutId: id,
      plannedWorkoutId: plan,
      actualMetrics: computeCompletedProgramMetrics(entries)
    })
  }
  return session(uid, id, old ? 200 : 201)
})
