import { ensureSessionUser } from '$lib/server/db'

// This response establishes the session before mounted components make API calls.
// On client-only routes the cookie arrives with the layout data, after the HTML.
export const load = ({ cookies, setHeaders }) => {
  const session = ensureSessionUser(cookies.get('kb_session'))
  cookies.set('kb_session', session.token, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 31536000
  })
  setHeaders({ 'cache-control': 'private, no-store' })
  return { sessionUserId: session.userId }
}
