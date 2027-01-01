import { json } from '@sveltejs/kit'
import { GuestChanged, registerWithPassword } from '$lib/server/db'

const COOKIE_NAME = 'kb_session'

export const POST = async ({ request, cookies }) => {
  const body = await request.json().catch(() => ({}))
  const { password, keepGuestId } = body ?? {}
  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  if (!username || typeof password !== 'string' || !password) {
    return json({ error: 'username and password required' }, { status: 400 })
  }
  try {
    const session = registerWithPassword(username, password, keepGuestId === undefined
      ? undefined : { id:keepGuestId, token:cookies.get(COOKIE_NAME) })
    cookies.set(COOKIE_NAME, session.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 365
    })
    return json({ ok: true, userId:session.userId, username })
  } catch (err) {
    if (err instanceof GuestChanged) return json({ error: err.message }, { status: 409 })
    const message = err instanceof Error && err.message === 'Username already taken' ? err.message : 'Registration failed'
    return json({ error: message }, { status: 400 })
  }
}
