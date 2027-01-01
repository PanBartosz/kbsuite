import { json } from '@sveltejs/kit'
import { ensureSessionUser, getDb } from '$lib/server/db'
import crypto from 'node:crypto'
import YAML from 'yaml'
import { computeCompletedProgramMetrics } from '$lib/programming/metrics'
import { syncProgramWorkoutCompletion } from '$lib/server/programming'
import { insertCompletedSetRows, readPrescription } from '$lib/server/api-v1'
import { readHrMetadataBatch } from '$lib/server/hr'

const COOKIE_NAME = 'kb_session'

// The same session count and RPE can conceal corrected reps or weights. Mark
// the exact training input, excluding notes, HR data and other display fields.
function trainingView(userId: string, items: unknown[]) {
  const body = JSON.stringify({ items, userId })
  return new Response(body, { headers: {
    'content-type': 'application/json',
    'cache-control': 'private, no-store',
    'x-training-revision': crypto.createHash('sha256').update(body).digest('base64url')
  } })
}

const safeParseTags = (value: any): string[] => {
  if (!value) return []
  try {
    if (Array.isArray(value)) {
      return value
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter(Boolean)
        .slice(0, 8)
    }
    const parsed = JSON.parse(String(value))
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((t) => (typeof t === 'string' ? t.trim() : ''))
      .filter(Boolean)
      .slice(0, 8)
  } catch {
    return []
  }
}

const serializeCompleted = (row: any, sets: any[]) => ({
  id: row.id,
  ...(row.has_wod ? { has_wod: true } : {}),
  workout_id: row.workout_id ?? null,
  planned_workout_id: row.planned_workout_id ?? null,
  title: row.title ?? '',
  started_at: row.started_at ?? null,
  finished_at: row.finished_at ?? null,
  duration_s: row.duration_s ?? null,
  rpe: row.rpe ?? null,
  notes: row.notes ?? '',
  tags: safeParseTags(row.tags),
  created_at: row.created_at,
  sets: sets.map((s) => ({
    phase_index: s.phase_index,
    position: s.position,
    round_label: s.round_label,
    set_label: s.set_label,
    reps: s.reps,
    weight: s.weight,
    duration_s: s.duration_s,
    type: s.type,
    rpe: s.rpe ?? null,
    ...readPrescription(s.prescription_json),
    auto_filled: !!s.auto_filled
  }))
})

export const GET = async ({ cookies, url }) => {
  const session = ensureSessionUser(cookies.get(COOKIE_NAME))
  cookies.set(COOKIE_NAME, session.token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365
  })
  const db = getDb()
  const training = url.searchParams.get('training') === '1'
  const until = Number(url.searchParams.get('until')) || Date.now()
  const rows = (training
    ? db.prepare(`SELECT id, planned_workout_id, title, started_at, finished_at, created_at, rpe
                    FROM completed_workouts WHERE user_id = ?
                   AND COALESCE(started_at, finished_at, created_at) <= ?
                   ORDER BY COALESCE(started_at, finished_at, created_at) DESC, id LIMIT 1000`).all(session.userId, Math.min(until, Date.now()))
    : db.prepare(`SELECT c.*, EXISTS(SELECT 1 FROM completed_wods WHERE completed_workout_id = c.id) AS has_wod
        FROM completed_workouts c WHERE c.user_id = ? ORDER BY c.created_at DESC LIMIT 200`)
        .all(session.userId)) as any[]

  if (!rows.length) return training
    ? trainingView(session.userId, [])
    : json({ items: [] })
  const ids = rows.map((row) => row.id)
  const placeholders = ids.map(() => '?').join(',')
  if (training) {
    // Training history travels on each date change. Only send fields used by the
    // analysis, excluding rest windows, private notes and HR attachments.
    const work = db.prepare(
      `SELECT completed_workout_id, round_label, set_label, reps, weight, duration_s, rpe,
        prescription_json, auto_filled FROM completed_sets
        WHERE completed_workout_id IN (${placeholders}) AND (type IS NULL OR type = 'work')
        ORDER BY completed_workout_id, position`
    ).all(...ids) as { completed_workout_id:string, prescription_json:string | null, auto_filled:number }[]
    const grouped = Map.groupBy(work, row => row.completed_workout_id)
    const items = rows.map(row => ({
      ...row,
      sets: (grouped.get(row.id) ?? []).map(({ completed_workout_id, prescription_json, auto_filled, ...set }) => ({
        ...set, ...readPrescription(prescription_json), auto_filled: !!auto_filled
      }))
    }))
    return trainingView(session.userId, items)
  }
  const sets = db.prepare(
    `SELECT * FROM completed_sets WHERE completed_workout_id IN (${placeholders})
     ORDER BY completed_workout_id, position`
  ).all(...ids) as { completed_workout_id: string }[]
  const byWorkout = Map.groupBy(sets, (row) => row.completed_workout_id)
  const metadata = await readHrMetadataBatch(ids)
  const items = rows.map((row) => ({
    ...serializeCompleted(row, byWorkout.get(row.id) ?? []), hr: metadata[row.id]
  }))
  return json({ items })
}

export const POST = async ({ request, cookies }) => {
  const session = ensureSessionUser(cookies.get(COOKIE_NAME))
  cookies.set(COOKIE_NAME, session.token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365
  })
  const body = await request.json().catch(() => ({}))
  if (body?.expectedUserId !== undefined && body.expectedUserId !== session.userId) {
    return json({error: 'Account changed. Switch back to the original account before saving.'}, { status: 409 })
  }
  const {
    workoutId,
    wodSource,
    plannedWorkoutId,
    title,
    startedAt,
    finishedAt,
    durationSeconds,
    notes,
    rpe,
    tags,
    entries
  } = body ?? {}

  if (wodSource != null) {
    try {
      if (typeof wodSource !== 'string' || wodSource.length > 512000) throw new Error()
      const parsed = YAML.parse(wodSource)
      if (parsed?.wod?.version !== 1 || !Array.isArray(parsed.rounds)) throw new Error()
    } catch { return json({ error:'Check the WOD source.' }, { status:400 }) }
  }
  const id = crypto.randomUUID()
  const db = getDb()
  const now = Date.now()
  const tagList = safeParseTags(tags)
  const plannedId =
    typeof plannedWorkoutId === 'string' && plannedWorkoutId.trim().length
      ? plannedWorkoutId.trim()
      : null
  if (plannedId) {
    const planned = db
      .prepare('SELECT id FROM planned_workouts WHERE id = ? AND user_id = ?')
      .get(plannedId, session.userId)
    if (!planned) return json({ error: 'Planned workout not found' }, { status: 404 })
  }

  db.transaction(() => {
    db.prepare(
      `INSERT INTO completed_workouts
        (id, user_id, workout_id, planned_workout_id, title, started_at, finished_at, duration_s, notes, rpe, tags, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      session.userId,
      workoutId ?? null,
      plannedId,
      title ?? '',
      startedAt ?? null,
      finishedAt ?? null,
      durationSeconds ?? null,
      notes ?? '',
      rpe ?? null,
      JSON.stringify(tagList),
      now
    )

    if (Array.isArray(entries)) insertCompletedSetRows(db, id, entries)
    if (wodSource) db.prepare('INSERT INTO completed_wods (completed_workout_id, yaml_source) VALUES (?, ?)').run(id, wodSource)
  })()

  syncProgramWorkoutCompletion({
    plannedWorkoutId: plannedId,
    completedWorkoutId: id,
    userId: session.userId,
    actualMetrics: computeCompletedProgramMetrics(Array.isArray(entries) ? entries : [])
  })

  const workout = db.prepare('SELECT * FROM completed_workouts WHERE id = ?').get(id)
  const sets = db
    .prepare('SELECT * FROM completed_sets WHERE completed_workout_id = ? ORDER BY position ASC')
    .all(id)
  return json({ item: serializeCompleted({ ...(workout as object), has_wod: !!wodSource }, sets) })
}
