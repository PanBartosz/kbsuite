import { assertOwnedCompletedWorkout, isSafeClientId, safeParseJson } from '../api-v1'
import {
  deleteHrAttachment,
  readOriginalHr,
  readHrAttachment,
  saveHrAttachment,
  rebuildHrAttachmentSummary
} from '../hr'
import {
  type Context,
  type Fields,
  endpoint,
  fileEndpoint,
  expectVersion,
  fail,
  object,
  owned,
  result,
  valid,
  version
} from './core'

function session(ctx: Context) {
  valid(isSafeClientId(ctx.id), 'id')
  if (!assertOwnedCompletedWorkout(ctx.id, ctx.uid)) fail(404, 'not_found', 'Session not found')
}
export const attachment = fileEndpoint(async (ctx) => {
  session(ctx)
  const { op, id, query, db, uid } = ctx
  if (op.id === 'downloadHr') {
    const file = owned(await readOriginalHr(id, query.get('name')))
    return { ...result(file.bytes), filename: file.filename }
  }
  if (op.id === 'getHr') {
    const data = await readHrAttachment(id, {
      details: query.get('details') === '1',
      full: query.get('full') === '1'
    })
    return result(data, 200, version(data))
  }
  if (op.method === 'DELETE') {
    if (ctx.request.headers.has('if-match')) expectVersion(ctx, version(await readHrAttachment(id)))
    await deleteHrAttachment(id)
    return result({ ok: true })
  }
  const saved = await saveHrAttachment(id, ctx.body.file).catch((e) =>
    fail(422, 'invalid_hr', e.message ?? 'Invalid HR file', 'file')
  )
  if (saved.summary?.startTime && saved.summary.durationSeconds && query.get('sync_times') !== '0') {
    const { startTime, durationSeconds } = saved.summary
    db.prepare(
      'UPDATE completed_workouts SET started_at=?,finished_at=?,duration_s=? WHERE id=? AND user_id=?'
    ).run(startTime, startTime + durationSeconds * 1000, durationSeconds, id, uid)
  }
  return result({ ok: true, ...saved })
})
export const analyses = endpoint(({ db, uid }) => {
  const rows = db
    .prepare(
      `SELECT c.id,c.title,c.started_at,c.duration_s,c.created_at,a.version,a.settings_json,
    a.updated_at AS analysis_updated_at FROM hr_interval_analysis a JOIN completed_workouts c ON a.completed_workout_id=c.id
    WHERE a.user_id=? AND c.user_id=? ORDER BY COALESCE(c.started_at,c.created_at) DESC`
    )
    .all(uid, uid) as Fields[]
  return result({
    items: rows.map(({ settings_json, ...row }) => ({ ...row, ...safeParseJson(settings_json, {}) })),
    total: rows.length
  })
})
export const analysis = endpoint((ctx) => {
  session(ctx)
  const { uid, id, db, body } = ctx
  const row = db
    .prepare('SELECT * FROM hr_interval_analysis WHERE completed_workout_id=? AND user_id=?')
    .get(id, uid) as Fields | undefined
  const etag = row ? version(row) : undefined
  if (ctx.op.method === 'GET')
    return result(
      row
        ? {
            analysis: safeParseJson(row.analysis_json, null),
            settings: safeParseJson(row.settings_json, null),
            meta: { version: row.version, createdAt: row.created_at, updatedAt: row.updated_at }
          }
        : { analysis: null },
      200,
      etag
    )
  expectVersion(ctx, etag)
  const data = body.analysis ?? body
  valid(object(data) && Object.keys(data).length > 0, 'analysis')
  const settings = { block: data.block ?? null, config: data.config ?? null }
  const now = Date.now()
  db.prepare(
    `INSERT INTO hr_interval_analysis(completed_workout_id,user_id,version,settings_json,analysis_json,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(completed_workout_id) DO UPDATE SET version=excluded.version,
    settings_json=excluded.settings_json,analysis_json=excluded.analysis_json,updated_at=excluded.updated_at`
  ).run(id, uid, String(data.version ?? 'v1'), JSON.stringify(settings), JSON.stringify(data), now, now)
  return result({ ok: true, updatedAt: now })
})

type BackfillItem = {
  id: string
  status: 'missing_hr' | 'already_present' | 'updated' | 'failed'
  samples?: number
  error?: string
}

export const backfill = fileEndpoint(async ({ db, uid }) => {
  const rows = db
    .prepare(
      `SELECT id
       FROM completed_workouts
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(uid) as { id: string }[]

  const items: BackfillItem[] = []
  let scanned = 0
  let updated = 0
  let skipped = 0
  let failed = 0

  for (const row of rows) {
    scanned += 1
    try {
      const current = await readHrAttachment(row.id, { details: true, cachedOnly: true })
      if (!current.attached) {
        skipped += 1
        items.push({ id: row.id, status: 'missing_hr' })
        continue
      }

      const cachedSummary = current.summary as { samples?: unknown[] } | null
      const existingSamples = Array.isArray(cachedSummary?.samples) ? cachedSummary.samples.length : 0
      if (existingSamples > 0) {
        skipped += 1
        items.push({ id: row.id, status: 'already_present', samples: existingSamples })
        continue
      }

      const rebuilt = await rebuildHrAttachmentSummary(row.id)
      const samples = Array.isArray(rebuilt.summary?.samples) ? rebuilt.summary.samples.length : 0
      if (rebuilt.updated && samples > 0) {
        updated += 1
        items.push({ id: row.id, status: 'updated', samples })
      } else {
        failed += 1
        items.push({ id: row.id, status: 'failed' })
      }
    } catch (error) {
      failed += 1
      items.push({
        id: row.id,
        status: 'failed',
        error: (error as any)?.message ?? 'Failed to rebuild HR sparkline samples'
      })
    }
  }

  return result({ ok: failed === 0, scanned, updated, skipped, failed, items })
})
