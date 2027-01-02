import { getDb } from '../db'
import { readPrescription } from '../api-v1'
import { dateStamp, type History } from '$lib/wod/model'
import { valid, validated } from './core'

export function calendar(zone: string) {
  const format = validated(
    'time_zone',
    () =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
  )
  const dateFor = (ms: number) => format.format(ms)
  // Find the local midnight, including days shorter or longer than 24h.
  function start(day: string) {
    const pivot = validated('day', () => dateStamp(day))
    let lo = pivot - 86400000,
      hi = pivot + 86400000
    while (hi - lo > 1) {
      const ms = Math.floor((lo + hi) / 2)
      if (dateFor(ms) < day) lo = ms
      else hi = ms
    }
    valid(dateFor(hi) === day, 'day', 'No such local date')
    return hi
  }
  return { dateFor, start }
}
export function trainingResults(uid: string, until: number) {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT id, planned_workout_id, title, started_at, finished_at, created_at, rpe
    FROM completed_workouts WHERE user_id = ? AND COALESCE(started_at, finished_at, created_at) <= ?
    ORDER BY COALESCE(started_at, finished_at, created_at) DESC, id LIMIT 1000`
    )
    .all(uid, Math.min(until, Date.now())) as any[]
  if (!rows.length) return []
  const sets = db
    .prepare(
      `SELECT completed_workout_id, round_label, set_label, reps, weight, duration_s, rpe,
    prescription_json, auto_filled FROM completed_sets WHERE completed_workout_id IN (${rows.map(() => '?').join(',')})
    AND (type IS NULL OR type = 'work') ORDER BY completed_workout_id, position`
    )
    .all(...rows.map((r) => r.id)) as any[]
  const grouped = Map.groupBy(sets, (row) => row.completed_workout_id)
  return rows.map((row) => ({
    ...row,
    sets: (grouped.get(row.id) ?? []).map(
      ({ completed_workout_id, prescription_json, auto_filled, ...set }) => ({
        ...set,
        ...readPrescription(prescription_json),
        auto_filled: !!auto_filled
      })
    )
  }))
}

export function calendarHint(row: any) {
  const { id, planned_for, title, plan_json } = row
  const hint = (s: any) => ({ label: s?.label, movementId: s?.movementId })
  const rounds = Array.isArray(plan_json?.rounds)
    ? plan_json.rounds.map((r: any) => ({
        sets: Array.isArray(r?.sets)
          ? r.sets.flatMap((s: any) =>
              Array.isArray(s?.tasks) ? [...(s.movementId ? [hint(s)] : []), ...s.tasks.map(hint)] : [hint(s)]
            )
          : []
      }))
    : []
  return { id, title, planned_for, plan_json: { rounds } }
}

export function training(uid: string, day: string, zone: string, omitPlan?: string): History {
  valid(typeof zone === 'string' && zone.length > 0, 'time_zone', 'Supply an IANA time zone')
  const { dateFor, start } = calendar(zone)
  const pivot = validated('day', () => dateStamp(day))
  const until = start(new Date(pivot + 86400000).toISOString().slice(0, 10)) - 1
  const margin = 16 * 86400000
  const rows = getDb()
    .prepare(
      `SELECT id,title,planned_for,plan_json FROM planned_workouts
    WHERE user_id=? AND planned_for BETWEEN ? AND ? ORDER BY planned_for,id`
    )
    .all(uid, pivot - margin, pivot + margin) as any[]
  return {
    completed: trainingResults(uid, until),
    planned: rows
      .filter((r) => r.id !== omitPlan)
      .map((r) => calendarHint({ ...r, plan_json: r.plan_json ? JSON.parse(r.plan_json) : null })),
    dateFor,
    now: Date.now(),
    omitPlan
  }
}
