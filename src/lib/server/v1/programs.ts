import crypto from 'node:crypto'
import { getProgramAdapter, listProgramAdapters } from '$lib/programming/registry'
import { serializeProgramRun, getProgramRunForUser } from '../programming'
import { parsePlanJson, serializePlannedWorkout } from '../api-v1'
import { type Context, endpoint, expectVersion, fail, owned, validated, result, version } from './core'

function program(ctx: Context) {
  const item = owned(getProgramRunForUser(ctx.id, ctx.uid))
  return item
}
function details(ctx: Context) {
  const input = ctx.body.spec ?? ctx.body
  const adapter = getProgramAdapter(input.kind)
  if (!adapter) fail(400, 'unknown_program', 'Unsupported program kind')
  const spec = validated('spec', () => adapter.normalizeSpec(input))
  return { adapter, spec }
}
export const programList = endpoint(({ uid, db }) => {
  const rows = db
    .prepare('SELECT * FROM program_runs WHERE user_id=? ORDER BY created_at DESC LIMIT 100')
    .all(uid) as any[]
  const workouts = db
    .prepare(
      `SELECT * FROM program_workouts WHERE user_id=? AND program_run_id IN
    (SELECT id FROM program_runs WHERE user_id=? ORDER BY created_at DESC LIMIT 100)
    ORDER BY cycle_index,day_index,planned_for`
    )
    .all(uid, uid) as any[]
  const byRun = Map.groupBy(workouts, (w) => w.program_run_id)
  return result({
    adapters: listProgramAdapters(),
    items: rows.map((r) => serializeProgramRun(r, byRun.get(r.id) ?? [])),
    total: rows.length
  })
})
export const getProgram = endpoint((ctx) => {
  const item = program(ctx)
  return result({ item }, 200, version(item))
})
export const removeProgram = endpoint((ctx) => {
  expectVersion(ctx, version(program(ctx)))
  ctx.db.prepare('DELETE FROM program_runs WHERE id=? AND user_id=?').run(ctx.id, ctx.uid)
  return result({ ok: true })
})
export const compareProgram = endpoint((ctx) => {
  const source = program(ctx)
  const rows = ctx.db
    .prepare(
      'SELECT id FROM program_runs WHERE user_id=? AND kind=? AND id!=? ORDER BY created_at DESC LIMIT 12'
    )
    .all(ctx.uid, source.kind, ctx.id) as { id: string }[]
  return result({ source, candidates: rows.map((r) => getProgramRunForUser(r.id, ctx.uid)) })
})
export const previewProgram = endpoint((ctx) => {
  const { adapter, spec } = details(ctx)
  return result({
    spec,
    workouts: validated('spec', () => adapter.generateWorkouts(spec, { runId: 'preview' }))
  })
})
export const createProgram = endpoint((ctx) => {
  const { adapter, spec } = details(ctx)
  const id = crypto.randomUUID(),
    now = Date.now()
  ctx.db
    .prepare(
      `INSERT INTO program_runs(id,user_id,kind,title,spec_json,state_json,status,started_at,created_at,updated_at)
    VALUES(?,?,?,?,?,?,'draft',?,?,?)`
    )
    .run(
      id,
      ctx.uid,
      adapter.id,
      spec.title,
      JSON.stringify(spec),
      JSON.stringify({ generatedAt: null }),
      Date.parse(spec.startDate) || now,
      now,
      now
    )
  const item = getProgramRunForUser(id, ctx.uid)
  return result({ item }, 201, version(item))
})
export const schedule = endpoint((ctx) => {
  const { id, uid, db } = ctx
  const run = program(ctx)
  if (run.workouts.length)
    fail(409, 'already_generated', 'This program already has planner entries', undefined, { item: run })
  const adapter = getProgramAdapter(run.kind)
  if (!adapter) fail(400, 'unknown_program', 'Unsupported program kind')
  const spec = adapter.normalizeSpec(run.spec)
  const drafts = validated('spec', () => adapter.generateWorkouts(spec, { runId: id }))
  const now = Date.now()
  const insertPlanned = db.prepare(
    `INSERT INTO planned_workouts
      (id, user_id, planned_for, title, yaml_source, plan_json, notes, tags, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const insertProgramWorkout = db.prepare(
    `INSERT INTO program_workouts
      (id, program_run_id, user_id, planned_workout_id, completed_workout_id, cycle_index, day_index,
       role, title, planned_for, planned_metrics_json, actual_metrics_json, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, 'planned', ?, ?)`
  )

  const plannedRows: any[] = []
  const transaction = db.transaction(() => {
    drafts.forEach((draft) => {
      const plannedId = crypto.randomUUID()
      const programWorkoutId = crypto.randomUUID()
      const planJson = parsePlanJson(draft.yamlSource)
      insertPlanned.run(
        plannedId,
        uid,
        draft.plannedFor,
        draft.title,
        draft.yamlSource,
        planJson ? JSON.stringify(planJson) : null,
        draft.notes ?? '',
        JSON.stringify(draft.tags ?? []),
        now,
        now
      )
      insertProgramWorkout.run(
        programWorkoutId,
        id,
        uid,
        plannedId,
        draft.cycleIndex,
        draft.dayIndex,
        draft.role,
        draft.title,
        draft.plannedFor,
        JSON.stringify(draft.plannedMetrics ?? {}),
        now,
        now
      )
      const row = db.prepare('SELECT * FROM planned_workouts WHERE id = ?').get(plannedId)
      if (row) plannedRows.push(serializePlannedWorkout(row))
    })

    db.prepare(
      `UPDATE program_runs
       SET status = 'planned',
           state_json = ?,
           updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(JSON.stringify({ generatedAt: now, generatedWorkoutCount: drafts.length }), now, id, uid)
  })

  transaction()

  return result({ item: getProgramRunForUser(id, uid), planned: plannedRows })
})
