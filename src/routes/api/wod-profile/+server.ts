import { json, type Cookies } from '@sveltejs/kit'
import { profileFor, storeProfile } from '$lib/server/v1/profile'
import { ensureSessionUser } from '$lib/server/db'
import { readProfile } from '$lib/wod/profile'

const user = (cookies: Cookies) => {
  const account = ensureSessionUser(cookies.get('kb_session'))
  cookies.set('kb_session', account.token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 31536000
  })
  return account.userId
}

const headers = { 'cache-control': 'private, no-store' }

export const GET = ({ cookies }) => {
  const userId = user(cookies)
  const { profile, revision } = profileFor(userId)
  return json({ userId, profile, revision }, { headers })
}

export const PUT = async ({ request, cookies }) => {
  const userId = user(cookies)
  const text = await request.text()
  if (text.length > 256000) return json({ error: 'Profile too large.' }, { status: 413 })
  let data: ReturnType<typeof readProfile>
  let revision: number
  try {
    const body = JSON.parse(text)
    if (userId !== body?.userId) return json({ error: 'Account changed. Reload the page.' }, { status: 409 })
    revision = body.revision
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Missing profile revision.')
    data = readProfile(body.profile)
    if (JSON.stringify(data).length > 256000) throw new Error('Profile too large.')
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid profile.' }, { status: 400 })
  }
  if (!storeProfile(userId, revision, data))
    return json({ error: 'Profile changed in another tab. Reload before saving.' }, { status: 409 })
  return json({ revision: revision + 1 }, { headers })
}
