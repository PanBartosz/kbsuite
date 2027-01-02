import { getSession, saveSession, removeSession } from '$lib/server/v1/history'

export const GET = getSession
export const PATCH = saveSession
export const PUT = saveSession
export const DELETE = removeSession
