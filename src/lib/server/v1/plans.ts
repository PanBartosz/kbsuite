import { randomUUID } from 'node:crypto'
import {
  clientIdFromBody,
  parsePlanJson,
  parseTags,
  resolveTitle,
  serializePlannedWorkout,
  serializeWorkout,
  requireOwnedWorkout,
  toInteger
} from '../api-v1'
import { checkBasis } from './wod-context'
import { timerPlan } from './preview'
import { type Context, endpoint, expectVersion, fail, keys, owned, result, valid, version } from './core'

const planner = (c: Context) => c.op.path.startsWith('/api/v1/planned-workouts')
export function planned(uid: string, id: string, db: Context['db']) {
  return serializePlannedWorkout(
    owned(db.prepare('SELECT * FROM planned_workouts WHERE id=? AND user_id=?').get(id, uid))
  )
}
function library(uid: string, id: string) {
  return serializeWorkout(owned(requireOwnedWorkout(id, uid)))
}
export function links(id: string, planned: boolean) {
  const suffix = '?' + (planned ? 'planned' : 'workout') + '=' + encodeURIComponent(id)
  return { builder: '/wod' + suffix, timer: '/timer' + suffix, big_picture: '/big-picture' + suffix }
}

export const list = endpoint((ctx) => {
  const { uid, db, query } = ctx
  let items
  if (planner(ctx)) {
    const start = toInteger(query.get('start')),
      end = toInteger(query.get('end'))
    const rows =
      start !== null && end !== null
        ? db
            .prepare(
              `SELECT * FROM planned_workouts
      WHERE user_id=? AND planned_for BETWEEN ? AND ? ORDER BY planned_for,id`
            )
            .all(uid, start, end)
        : db
            .prepare('SELECT * FROM planned_workouts WHERE user_id=? ORDER BY planned_for,id LIMIT 500')
            .all(uid)
    items = rows.map(serializePlannedWorkout)
  } else {
    items = db
      .prepare(
        'SELECT * FROM workouts WHERE owner_id=? OR is_template=1 ORDER BY is_template DESC, updated_at DESC'
      )
      .all(uid)
      .map(serializeWorkout)
  }
  return result({ items, total: items.length })
})
export const getOne = endpoint((ctx) => {
  const item = planner(ctx) ? planned(ctx.uid, ctx.id, ctx.db) : library(ctx.uid, ctx.id)
  return result({ item, links: links(item.id, planner(ctx)) }, 200, version(item))
})
export const remove = endpoint((ctx) => {
  const { uid, id, db } = ctx
  if (planner(ctx)) {
    expectVersion(ctx, version(planned(uid, id, db)))
    db.prepare('DELETE FROM planned_workouts WHERE id=? AND user_id=?').run(id, uid)
  } else {
    const item = library(uid, id)
    if (item.is_template) fail(403, 'template', 'Template workouts cannot be modified')
    expectVersion(ctx, version(item))
    db.prepare('DELETE FROM workouts WHERE id=? AND owner_id=? AND is_template=0').run(id, uid)
  }
  return result({ ok: true })
})
function recordId(ctx: Context, table: 'planned_workouts' | 'workouts') {
  if (ctx.id) return ctx.id
  const id = 'id' in ctx.body ? clientIdFromBody(ctx.body.id) : randomUUID()
  valid(id, 'id')
  if (ctx.db.prepare('SELECT 1 FROM ' + table + ' WHERE id=?').get(id))
    fail(409, 'already_exists', 'ID already in use')
  return id
}

function planSource(ctx: Context, prior?: { yaml_source: string; plan_json: unknown }, when?: number) {
  const { body, uid } = ctx
  const source = 'yaml_source' in body ? body.yaml_source : (prior?.yaml_source ?? '')
  valid(typeof source === 'string', 'yaml_source')
  if ('basis' in body) checkBasis(uid, body.basis, source, when)
  // Preserve old timer drafts and aliases on manual POST/PUT and metadata-only edits.
  const validate = 'basis' in body || (ctx.op.method === 'PATCH' && source && source !== prior?.yaml_source)
  const parsed = validate
    ? timerPlan(source).raw
    : source === prior?.yaml_source
      ? prior.plan_json
      : parsePlanJson(source)
  return { source, parsed, encoded: parsed ? JSON.stringify(parsed) : null }
}
export const savePlan = endpoint((ctx) => {
  const { db, uid, body: b } = ctx
  if (ctx.op.method === 'PATCH')
    keys(b, ['planned_for', 'plannedFor', 'title', 'notes', 'tags', 'yaml_source', 'basis'])
  const id = recordId(ctx, 'planned_workouts')
  const old = ctx.id ? planned(uid, id, db) : undefined
  if (old) expectVersion(ctx, version(old))
  const when =
    'planned_for' in b || 'plannedFor' in b ? toInteger(b.planned_for ?? b.plannedFor) : old?.planned_for
  valid(
    when && Number.isSafeInteger(when) && Math.abs(when) <= 8640000000000000,
    'planned_for',
    'Supply a timestamp in milliseconds'
  )
  const { source, parsed, encoded } = planSource(ctx, old, when)
  const title =
    'title' in b || 'yaml_source' in b ? resolveTitle(b.title, parsed, old?.title ?? '') : (old?.title ?? '')
  const notes = 'notes' in b ? String(b.notes ?? '') : (old?.notes ?? '')
  const tags = JSON.stringify('tags' in b ? parseTags(b.tags) : (old?.tags ?? []))
  const now = Math.max(Date.now(), (old?.updated_at ?? 0) + 1)
  if (old) {
    const program = db
      .prepare('SELECT id FROM program_workouts WHERE planned_workout_id=? AND user_id=?')
      .get(id, uid)
    if (program && source !== old.yaml_source)
      fail(409, 'program_linked', 'Save a separate copy to change the program workout')
    db.prepare(
      `UPDATE planned_workouts SET planned_for=?,title=?,yaml_source=?,plan_json=?,notes=?,tags=?,updated_at=?
      WHERE id=? AND user_id=?`
    ).run(when, title, source, encoded, notes, tags, now, id, uid)
    if (program)
      db.prepare(
        'UPDATE program_workouts SET planned_for=?,title=?,updated_at=? WHERE planned_workout_id=? AND user_id=?'
      ).run(when, title, now, id, uid)
  } else
    db.prepare(
      `INSERT INTO planned_workouts(id,user_id,planned_for,title,yaml_source,plan_json,notes,tags,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`
    ).run(id, uid, when, title, source, encoded, notes, tags, now, now)
  const item = planned(uid, id, db)
  return result({ item, links: links(id, true) }, old ? 200 : 201, version(item))
})
export const saveWorkout = endpoint((ctx) => {
  const { db, uid, body: b } = ctx
  if (ctx.op.method === 'PATCH') keys(b, ['name', 'description', 'yaml_source', 'basis'])
  const id = recordId(ctx, 'workouts')
  const old = ctx.id ? library(uid, id) : undefined
  if (old?.is_template) fail(403, 'template', 'Template workouts cannot be modified')
  if (old) expectVersion(ctx, version(old))
  const { source, parsed, encoded } = planSource(ctx, old)
  const name = 'name' in b ? String(b.name ?? '').trim() : (old?.name ?? parsed?.title)
  valid(name && typeof name === 'string' && source, 'name', 'Name and yaml_source required')
  const description = 'description' in b ? String(b.description ?? '') : (old?.description ?? '')
  const now = Math.max(Date.now(), (old?.updated_at ?? 0) + 1)
  if (old)
    db.prepare(
      `UPDATE workouts SET name=?,description=?,yaml_source=?,plan_json=?,updated_at=?
    WHERE id=? AND owner_id=? AND is_template=0`
    ).run(name, description, source, encoded, now, id, uid)
  else
    db.prepare(
      `INSERT INTO workouts(id,owner_id,name,description,yaml_source,plan_json,updated_at,is_template)
    VALUES(?,?,?,?,?,?,?,0)`
    ).run(id, uid, name, description, source, encoded, now)
  const item = library(uid, id)
  return result({ item, links: links(id, false) }, old ? 200 : 201, version(item))
})
