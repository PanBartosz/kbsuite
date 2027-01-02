import { randomUUID } from 'node:crypto'
import { findUserByUsername, clonePlannedToUser, serializeInvite } from '../db'
import { withoutLoads } from '$lib/timer/lib/workoutLoads'
import { planned, links } from './plans'
import { endpoint, result, expectVersion, fail, valid, validated, owned, version, digest, keys } from './core'

const invitations = `SELECT i.*,su.username AS sender_username,ru.username AS recipient_username
  FROM shared_workout_invites i JOIN users su ON su.id=i.sender_id JOIN users ru ON ru.id=i.recipient_id`
function withTag(row: unknown) {
  const invite = serializeInvite(row)
  return { ...invite, etag: version(invite) }
}

export const share = endpoint((ctx) => {
  const { uid, id, db, body: b } = ctx
  if (ctx.user.isAnonymous) fail(403, 'registration_required', 'Sign in to share')
  keys(b, [
    'recipient',
    'recipientUsername',
    'planned_for',
    'plannedFor',
    'message',
    'omit_loads',
    'omitLoads',
    'include_notes',
    'include_tags',
    'preview_hash'
  ])
  const item = planned(uid, id, db)
  const name = b.recipient ?? b.recipientUsername
  valid(typeof name === 'string' && name.trim(), 'recipient')
  const recipient = owned(findUserByUsername(name.trim()))
  valid(recipient.id !== uid, 'recipient', 'Cannot share with yourself')
  const when = b.planned_for ?? b.plannedFor ?? item.planned_for
  valid(Number.isSafeInteger(when), 'planned_for')
  const omit = b.omit_loads ?? b.omitLoads ?? true
  valid(typeof omit === 'boolean', 'omit_loads')
  const copy = omit
    ? validated('yaml_source', () => withoutLoads(item.yaml_source))
    : { source: item.yaml_source, plan: item.plan_json }
  const invite = {
    recipient: recipient.username,
    title: item.title,
    planned_for: when,
    yaml_source: copy.source,
    notes: b.include_notes === true ? item.notes : '',
    tags: b.include_tags === true ? item.tags : [],
    message: String(b.message ?? '')
      .trim()
      .slice(0, 240)
  }
  const preview_hash = digest([uid, recipient.id, item, invite])
  if (ctx.op.effect === 'read')
    return result({
      invite,
      preview_hash,
      plan_etag: version(item),
      warnings: ['Check titles, cues and free text for private details and weights.']
    })
  expectVersion(ctx, version(item), true)
  if (b.preview_hash !== preview_hash)
    fail(409, 'preview_changed', 'Review the exact invitation before sending')
  const inviteId = randomUUID()
  db.prepare(
    `INSERT INTO shared_workout_invites
    (id,sender_id,recipient_id,source_planned_id,title,yaml_source,plan_json,planned_for,notes,tags,message,status,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?)`
  ).run(
    inviteId,
    uid,
    recipient.id,
    id,
    item.title,
    copy.source,
    JSON.stringify(copy.plan),
    when,
    invite.notes,
    JSON.stringify(invite.tags),
    invite.message,
    Date.now()
  )
  const sent = withTag(db.prepare(invitations + ' WHERE i.id=?').get(inviteId))
  return result({ invite: sent }, 201, sent.etag)
})
export const listInvites = endpoint(({ db, uid, query }) => {
  const sent = query.get('scope') === 'sent',
    status = query.get('status')
  const rows = db
    .prepare(
      invitations +
        (sent ? ' WHERE i.sender_id=?' : ' WHERE i.recipient_id=?') +
        ' AND (? IS NULL OR i.status=?) ORDER BY i.created_at DESC LIMIT 200'
    )
    .all(uid, status, status)
  const pending = db
    .prepare("SELECT COUNT(*) AS n FROM shared_workout_invites WHERE recipient_id=? AND status='pending'")
    .get(uid) as { n: number }
  return result({ items: rows.map(withTag), pendingCount: pending.n })
})
export const reply = endpoint((ctx) => {
  const { db, id, uid, body } = ctx
  const get = () => owned(db.prepare(invitations + ' WHERE i.id=? AND i.recipient_id=?').get(id, uid)) as any
  const current = get()
  expectVersion(ctx, withTag(current).etag)
  const action = body.action
  const when = body.planned_for ?? body.plannedFor
  valid(!when || Number.isSafeInteger(when), 'planned_for')
  valid(['accept', 'reject', 'seen'].includes(action), 'action')
  let copy
  if (action === 'seen')
    db.prepare('UPDATE shared_workout_invites SET seen_at=? WHERE id=?').run(Date.now(), id)
  else {
    if (current.status !== 'pending') fail(409, 'already_handled', 'Invite already handled')
    if (action === 'accept') copy = clonePlannedToUser(current, uid, when)
    db.prepare('UPDATE shared_workout_invites SET status=?,responded_at=? WHERE id=?').run(
      action === 'accept' ? 'accepted' : 'rejected',
      Date.now(),
      id
    )
  }
  const invite = withTag(get())
  return result({ invite, ...(copy ? { planned: copy, links: links(copy.id, true) } : {}) }, 200, invite.etag)
})
