import { json, type RequestHandler } from '@sveltejs/kit'
import { ensureSessionUser } from '$lib/server/db'
import { readSettings, saveSettings } from '$lib/server/v1/settings'
import { Failure } from '$lib/server/v1/core'

const handle: RequestHandler = async ({ cookies, request }) => {
  const { userId, token } = ensureSessionUser(cookies.get('kb_session'))
  cookies.set('kb_session', token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 31536000
  })
  const put = request.method === 'PUT'
  const body = put ? await request.json().catch(() => null) : null
  if (body?.userId && body.userId !== userId) return json({ error: 'Account changed' }, { status: 409 })
  try {
    const { settings, etag, saved } = put
      ? saveSettings(userId, body?.settings, request.headers)
      : readSettings(userId)
    return json(
      { settings, userId, saved, ok: true },
      { headers: { etag, 'cache-control': 'private, no-store' } }
    )
  } catch (e) {
    if (e instanceof Failure) return json({ error: e.message }, { status: e.status })
    throw e
  }
}
export const GET = handle
export const PUT = handle
