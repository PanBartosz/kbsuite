import { ensureSessionUser } from '$lib/server/db'

// Set the cookie on the page response so a first visit cannot create parallel anonymous sessions across the dashboard, planner and builder.
export const load = ({ cookies, setHeaders }) => {
  const session = ensureSessionUser(cookies.get('kb_session'))
  cookies.set('kb_session', session.token, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 31536000
  })
  setHeaders({ 'cache-control': 'private, no-store' })
  return { sessionUserId: session.userId }
}
