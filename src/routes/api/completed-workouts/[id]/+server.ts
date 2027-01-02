import { json } from '@sveltejs/kit'
import { ensureSessionUser, getDb } from '$lib/server/db'
import { completedSetsForWorkout, insertCompletedSetRows, readPrescription } from '$lib/server/api-v1'
import { sessionVersion } from '$lib/server/v1/history'
import { computeCompletedProgramMetrics } from '$lib/programming/metrics'
import { syncProgramWorkoutCompletion } from '$lib/server/programming'

const COOKIE_NAME = 'kb_session'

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

// Fetch the original plan only when opening a completed WOD. Lists and training
// scans stay small, even for long calendars with many versions of the same workout.
export const GET = ({ params, cookies }) => {
  const session = ensureSessionUser(cookies.get(COOKIE_NAME))
  const row = getDb().prepare(`SELECT w.yaml_source FROM completed_wods w
    JOIN completed_workouts c ON c.id = w.completed_workout_id WHERE c.id = ? AND c.user_id = ?`)
    .get(params.id,session.userId)
  if (!row) return json({ error:'No WOD source for this session.' }, { status:404 })
  return json({ item:row }, { headers:{ 'cache-control':'private, no-store' } })
}

export const DELETE = async ({ params, cookies }) => {
  const session = ensureSessionUser(cookies.get(COOKIE_NAME))
  cookies.set(COOKIE_NAME, session.token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365
  })
  const { id } = params
  if (!id) return json({ ok: false }, { status: 400 })
  const db = getDb()
  db.prepare('DELETE FROM completed_workouts WHERE id = ? AND user_id = ?').run(id, session.userId)
  return json({ ok: true })
}

export const PUT = async ({ params, request, cookies }) => {
  const session = ensureSessionUser(cookies.get(COOKIE_NAME))
  cookies.set(COOKIE_NAME, session.token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365
  })
  const { id } = params
  if (!id) return json({ ok: false }, { status: 400 })

  const db = getDb()
  const body = await request.json().catch(() => null)
  if (!body) return json({error:'Invalid JSON'},{status:400})
  const owner = db
    .prepare('SELECT * FROM completed_workouts WHERE id = ? AND user_id = ?')
    .get(id, session.userId) as { id: string; planned_workout_id?: string | null } | undefined
  if (!owner) return json({ error: 'Not found' }, { status: 404 })

  if (body.expectedVersion && body.expectedVersion !== sessionVersion(owner, completedSetsForWorkout(id))) {
    return json({ error:'Session changed. Reload the latest result before editing.' }, {status:409})
  }
  const { title, entries, startedAt, finishedAt, durationSeconds, notes, rpe, tags } = body ?? {}
  const entriesProvided =
    body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body as any, 'entries')

  if (entriesProvided && !Array.isArray(entries)) {
    return json({ error: 'entries must be an array' }, { status: 400 })
  }

  db.prepare(
    `UPDATE completed_workouts
      SET title = COALESCE(?, title),
          started_at = COALESCE(?, started_at),
          finished_at = COALESCE(?, finished_at),
          duration_s = COALESCE(?, duration_s),
          notes = COALESCE(?, notes),
          rpe = CASE WHEN ? THEN ? ELSE rpe END,
          tags = COALESCE(?, tags)
      WHERE id = ?`
  ).run(
    typeof title === 'string' ? title : null,
    Number.isFinite(startedAt) ? startedAt : null,
    Number.isFinite(finishedAt) ? finishedAt : null,
    Number.isFinite(durationSeconds) ? durationSeconds : null,
    typeof notes === 'string' ? notes : null,
    rpe === null || Number.isFinite(rpe) ? 1 : 0,
    Number.isFinite(rpe) ? rpe : null,
    tags ? JSON.stringify(safeParseTags(tags)) : null,
    id
  )

  if (entriesProvided) {
    db.transaction(() => {
      db.prepare('DELETE FROM completed_sets WHERE completed_workout_id = ?').run(id)
      if (entries.length) insertCompletedSetRows(db, id, entries)
    })()

    syncProgramWorkoutCompletion({
      plannedWorkoutId: owner?.planned_workout_id ?? null,
      completedWorkoutId: id,
      userId: session.userId,
      actualMetrics: computeCompletedProgramMetrics(entries)
    })
  }

  const workout = db.prepare('SELECT * FROM completed_workouts WHERE id = ?').get(id) as any
  const sets = db
    .prepare('SELECT * FROM completed_sets WHERE completed_workout_id = ? ORDER BY position ASC')
    .all(id)
  return json({
    ok: true,
    item: workout ? { ...workout, etag:sessionVersion(workout,sets as any[]), tags: safeParseTags(workout.tags),
      sets: sets.map(({ prescription_json, ...set }: any) => ({ ...set, ...readPrescription(prescription_json) })) } : null
  })
}
