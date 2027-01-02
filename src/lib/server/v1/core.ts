import { json, type RequestHandler } from '@sveltejs/kit'
import { createHash, randomUUID } from 'node:crypto'
import { authorizeApiRequest, type ApiUser } from '../api-v1'
import { getDb } from '../db'
import { operations, type Operation } from './registry'

export type Fields = Record<string, any>
export interface Context {
  db: ReturnType<typeof getDb>
  user: ApiUser
  uid: string
  id: string
  query: URLSearchParams
  request: Request
  op: Operation
  body: Fields
}
export type Result = { data: unknown; status: number; etag?: string; type?: string; filename?: string }
export const result = (data: unknown, status = 200, etag?: string): Result => ({ data, status, etag })
export const yamlResult = (data: string): Result => ({
  data,
  status: 200,
  type: 'application/yaml; charset=utf-8'
})
export const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('base64url')
export const version = (data: unknown) => '"' + digest(data) + '"'

export class Failure extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public field?: string,
    public extra: Fields = {}
  ) {
    super(message)
  }
}
export function fail(status: number, code: string, message: string, field?: string, extra?: Fields): never {
  throw new Failure(status, code, message, field, extra)
}
export function valid(ok: unknown, field: string, message = 'Invalid value'): asserts ok {
  if (!ok) fail(422, 'invalid_field', message, field)
}
export function owned<T>(row: T): NonNullable<T> {
  if (row == null) fail(404, 'not_found', 'Not found')
  return row
}
export function object(x: unknown): x is Fields {
  return !!x && typeof x === 'object' && !Array.isArray(x)
}
export function keys(value: unknown, allowed: string[]) {
  valid(object(value), 'body', 'Expected an object')
  for (const key of Object.keys(value)) valid(allowed.includes(key), key, 'Unknown field')
}
export function validated<T>(field: string, run: () => T): T {
  try {
    return run()
  } catch (error) {
    if (error instanceof Failure) throw error
    const msg = error instanceof Error ? error.message : 'Invalid input'
    const path = msg.includes(' · ') ? msg.split(' · ')[0] : ''
    return fail(422, 'validation_failed', msg.slice(0, 320), path ? field + '.' + path : field)
  }
}

export function condition(headers: Headers, current: string | undefined, required = true) {
  const match = headers.get('if-match'),
    none = headers.get('if-none-match')
  if (none === '*' && current === undefined && !match) return
  if (match && current && match === current && !none) return
  if (!match && !none) {
    if (!required) return
    fail(
      428,
      'precondition_required',
      current ? 'Supply the current ETag in If-Match' : 'Supply If-None-Match: *'
    )
  }
  fail(412, 'version_conflict', 'The resource changed. Read it again before saving.')
}
export function expectVersion(ctx: Context, etag: string | undefined, required = ctx.op.method === 'PATCH') {
  condition(ctx.request.headers, etag, required)
}
export function mergePatch(base: any, patch: any): any {
  if (!object(patch)) return patch
  const out: Fields = object(base) ? { ...base } : {}
  for (const [k, v] of Object.entries(patch)) {
    valid(!['__proto__', 'constructor', 'prototype'].includes(k), k)
    if (v === null) delete out[k]
    else out[k] = mergePatch(out[k], v)
  }
  return out
}

async function parseBody(request: Request, op: Operation): Promise<Fields> {
  if (['GET', 'HEAD', 'DELETE'].includes(request.method)) return {}
  const max =
    op.id === 'uploadHr'
      ? 32 * 1024 * 1024
      : op.id.includes('CompletedWorkout')
        ? 4 * 1024 * 1024
        : 1024 * 1024
  if (Number(request.headers.get('content-length')) > max) fail(413, 'too_large', 'Request too large')
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (reader) {
    const { value, done } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      void reader.cancel()
      fail(413, 'too_large', 'Request too large')
    }
    chunks.push(value)
  }
  const bytes = Buffer.concat(chunks, total)
  if (op.id === 'uploadHr') {
    const form = await new Response(bytes, { headers: request.headers }).formData().catch(() => null)
    const file = form?.get('file')
    valid(file instanceof File && file.size > 0, 'file', 'Supply a FIT, TCX or ZIP file')
    return { file }
  }
  const text = bytes.toString('utf8')
  if (op.id === 'putProfile' && /yaml/i.test(request.headers.get('content-type') ?? ''))
    return { yaml_source: text }
  if (!text && ['generateProgram', 'backfillHr'].includes(op.id)) return {}
  try {
    const data = JSON.parse(text)
    if (object(data)) return data
  } catch {
    /* reported below */
  }
  return fail(400, 'invalid_json', 'Expected a JSON object')
}

type Handler = (ctx: Context) => Result

function write(ctx: Context, action: Handler) {
  const { db, request, op, uid, body } = ctx
  const key = request.headers.get('idempotency-key')
  if (key !== null)
    valid(op.replay && /^[!-~]{1,128}$/.test(key), 'Idempotency-Key', 'Unsupported or invalid replay key')
  if (!key && (op.effect === 'send' || (op.replay && body.basis)))
    fail(400, 'key_required', 'Supply Idempotency-Key')
  const path = op.id + '/' + ctx.id
  const fingerprint = key ? digest([body, request.headers.get('if-match')]) : ''
  return db
    .transaction(() => {
      if (key) {
        db.prepare('DELETE FROM api_replays WHERE expires_at<=?').run(Date.now())
        const prev = db
          .prepare(
            'SELECT fingerprint,result FROM api_replays WHERE user_id=? AND operation=? AND replay_key=?'
          )
          .get(uid, path, key) as { fingerprint: string; result: string } | undefined
        if (prev) {
          if (prev.fingerprint !== fingerprint)
            fail(409, 'replay_conflict', 'Idempotency key already used for a different request')
          return JSON.parse(prev.result) as Result
        }
      }
      const response = action(ctx)
      if (key)
        db.prepare('INSERT INTO api_replays VALUES(?,?,?,?,?,?)').run(
          uid,
          path,
          key,
          fingerprint,
          JSON.stringify(response),
          Date.now() + 86400000
        )
      return response
    })
    .immediate()
}

const limits = new Map<string, { until: number; count: number }>()
function rateLimit(uid: string, op: Operation) {
  if (
    ![
      'sendInvite',
      'previewInvite',
      'generateProgram',
      'previewProgram',
      'backfillHr',
      'uploadHr',
      'previewWod',
      'transformWod',
      'listAlternatives',
      'previewWorkout'
    ].includes(op.id)
  )
    return
  const now = Date.now()
  for (const [key, item] of limits) if (item.until <= now) limits.delete(key)
  const key = uid + '/' + op.id
  const slot = limits.get(key) ?? { until: now + 60000, count: 0 }
  limits.set(key, slot)
  if (++slot.count > (op.id === 'sendInvite' ? 15 : 90)) fail(429, 'rate_limit', 'Try again in one minute')
}

// Database writes are synchronous. File operations must never hold a SQLite transaction across await.
export function endpoint(action: Handler): RequestHandler {
  return handle(action)
}
export function fileEndpoint(action: (ctx: Context) => Promise<Result>): RequestHandler {
  return handle(undefined, action)
}
function handle(action?: Handler, files?: (ctx: Context) => Promise<Result>): RequestHandler {
  return async ({ request, url, params, route }) => {
    const requestId = randomUUID()
    const headers: Fields = { 'cache-control': 'private, no-store', 'x-request-id': requestId }
    let ctx: Context | undefined
    try {
      const method = request.method === 'HEAD' ? 'GET' : request.method
      const op = operations.find((o) => o.method === method && o.path === route.id?.replace('[id]', '{id}'))
      if (!op) fail(404, 'not_found', 'Unknown API operation')
      const auth = authorizeApiRequest(request)
      if ('response' in auth)
        fail(auth.response.status, 'authentication_failed', (await auth.response.json()).error)
      const user = auth.user
      if (
        request.headers.has('x-expected-user-id') &&
        request.headers.get('x-expected-user-id') !== user.userId
      )
        fail(409, 'account_changed', 'Unexpected account')
      rateLimit(user.userId, op)
      const body = await parseBody(request, op)
      ctx = {
        db: getDb(),
        user,
        uid: user.userId,
        id: params.id ?? '',
        query: url.searchParams,
        request,
        op,
        body
      }
      const reply = files ? await files(ctx) : op.effect === 'read' ? action!(ctx) : write(ctx, action!)
      if (reply.etag) headers.etag = reply.etag
      if (reply.filename) {
        headers['content-type'] = 'application/octet-stream'
        headers['content-disposition'] =
          'attachment; filename="' + reply.filename.replace(/[^a-zA-Z0-9._-]/g, '_') + '"'
        return new Response(reply.data as BodyInit, { headers })
      }
      return reply.type
        ? new Response(String(reply.data), {
            status: reply.status,
            headers: { ...headers, 'content-type': reply.type }
          })
        : json(reply.data, { status: reply.status, headers })
    } catch (e) {
      if (!(e instanceof Failure))
        console.error('API failure', requestId, e instanceof Error ? e.name : 'unknown')
      const error = e instanceof Failure ? e : new Failure(500, 'internal_error', 'Request failed')

      if (error.status === 401) headers['www-authenticate'] = 'Bearer'
      if (error.status === 429) headers['retry-after'] = '60'
      return json(
        {
          error: error.message,
          code: error.code,
          request_id: requestId,
          ...error.extra,
          ...(error.field ? { issues: [{ path: error.field, message: error.message }] } : {})
        },
        { status: error.status, headers }
      )
    }
  }
}
