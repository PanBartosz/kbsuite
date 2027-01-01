import { json, type Cookies } from '@sveltejs/kit'
import { ensureSessionUser, getDb } from '$lib/server/db'
import { readProfile } from '$lib/wod/profile'

const user = (cookies: Cookies) => {
  const account = ensureSessionUser(cookies.get('kb_session'))
  cookies.set('kb_session', account.token, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 31536000
  })
  return account.userId
}

const headers = { 'cache-control': 'private, no-store' }

export const GET = ({ cookies }) => {
  const userId = user(cookies)
  const row = getDb().prepare('SELECT data, revision FROM wod_profiles WHERE user_id = ?')
    .get(userId) as { data: string, revision: number } | undefined
  return json({ userId, profile: row ? JSON.parse(row.data) : null, revision: row?.revision ?? 0 }, { headers })
}

export const PUT = async ({ request, cookies }) => {
  const userId = user(cookies)
  const text = await request.text()
  if (text.length > 256000) return json({ error: 'Profile too large.' }, { status: 413 })
  let data: string
  let revision: number
  try {
    const body = JSON.parse(text)
    if (userId !== body?.userId) return json({ error: 'Account changed. Reload the page.' }, { status: 409 })
    revision = body.revision
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Missing profile revision.')
    data = JSON.stringify(readProfile(body.profile))
    if (data.length > 256000) throw new Error('Profile too large.')
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid profile.' }, { status: 400 })
  }
  const db = getDb()
  const result = revision === 0
    ? db.prepare('INSERT OR IGNORE INTO wod_profiles (user_id, data, revision) VALUES (?, ?, 1)').run(userId, data)
    : db.prepare('UPDATE wod_profiles SET data = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?')
        .run(data, userId, revision)
  if (!result.changes) return json({ error: 'Profile changed in another tab. Reload before saving.' }, { status: 409 })
  return json({ revision: revision + 1 }, { headers })
}
