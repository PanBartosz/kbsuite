import type { Athlete, CalendarEntry, History, Request, Session, Sheet } from './model'
import { dateStamp, localDate } from './model'
import type { WodPlan } from './plan'
import { readProfile, requestFor, parseDocument } from './profile'

export type Identity = { userId: string, revision: number }
export type Draft = { sheet: Sheet, request: Request }
export type SavedPlan = {
  id: string, planned_for: number, title: string, notes?: string, tags?: string[],
  yaml_source: string, plan_json: WodPlan, updated_at?: number
}

export function message(e: unknown) {
  return e instanceof Error ? e.message : 'Could not complete the request.'
}

async function api<T>(url: string, payload?: object, method = 'POST'): Promise<T> {
  const response = await fetch(url, {
    cache: 'no-store',
    ...(payload ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {})
  })
  return readResponse<T>(response)
}

async function readResponse<T>(response: Response): Promise<T> {
  const value = await response.json().catch(() => null)
  if (!response.ok || !value) throw new Error(value?.error || 'Check your connection and try again.')
  return value
}
export async function getProfile() {
  const { profile, userId, revision } = await api<Identity & { profile: Athlete | null }>('/api/wod-profile')
  return { profile: profile && readProfile(profile), identity: { userId, revision } }
}
export const saveProfile = (id: Identity, profile: Athlete) =>
  api<{ revision: number }>('/api/wod-profile', { ...id, profile }, 'PUT')

export async function loadHistory(day: string, identity: Identity, omitPlan?: string): Promise<History> {
  const pivot = dateStamp(day)
  // The maximum configured planning horizon is 14 days. Include timezone boundaries.
  const margin = 16 * 86400000
  const until = new Date(day + 'T23:59:59.999').getTime()
  const [response, calendar] = await Promise.all([
    fetch('/api/completed-workouts?training=1&until=' + until, {cache:'no-store'}),
    api<{ items: CalendarEntry[], userId?: string }>(`/api/planned-workouts?training=1&start=${pivot - margin}&end=${pivot + margin}`)
  ])
  const results = await readResponse<{items:Session[], userId:string}>(response)
  const completedRevision = response.headers.get('x-training-revision') ?? undefined
  if (results.userId !== identity.userId || calendar.userId !== identity.userId) throw new Error('Account changed. Reload the page.')
  return { completed: results.items, planned: calendar.items, now: Date.now(), omitPlan, completedRevision }
}

export const loadPlan = async (id: string) =>
  (await api<{ item: SavedPlan }>('/api/planned-workouts/' + encodeURIComponent(id))).item

export async function loadCompleted(id: string) {
  const result = await api<{ item: { yaml_source: string } }>('/api/completed-workouts/' + encodeURIComponent(id))
  return parseDocument(result.item.yaml_source) as WodPlan
}

export const loadLibrary = async (id: string) => {
  const data = await api<{ workout: { plan_json: WodPlan } }>('/api/workouts/' + encodeURIComponent(id))
  return data.workout.plan_json
}

export async function saveToPlan(identity: Identity, sheet: Sheet, source: string, when: number, prior?: SavedPlan) {
  const response = await api<{ item: SavedPlan }>('/api/planned-workouts', {
    expectedUserId: identity.userId,
    ...(prior ? { id: prior.id, expectedUpdatedAt: prior.updated_at } : {}),
    title: sheet.title, plannedFor: when, yaml_source: source,
    notes: prior?.notes ?? '', tags: [...new Set([...(prior?.tags ?? []), 'WOD'])]
  })
  if (!response.item?.id) throw new Error('Planner did not confirm the save.')
  return response.item
}

export const saveToLibrary = async (identity: Identity, plan: WodPlan, source: string) => {
  const result = await api<{ workout: { id: string } }>('/api/workouts', {
    expectedUserId: identity.userId, name: plan.title, description: plan.description, yaml_source: source
  })
  if (!result.workout?.id) throw new Error('The library did not confirm the save.')
  return result.workout.id
}

const programRevision = 2
const key = (account: Identity, day: string) => 'kb-wod-draft-' + account.userId + '/' + day
// Only settings still following the profile should take on new defaults.
export function updateDefaults(request:Request, from: Request, profile: Athlete): Request {
  const defaults = requestFor(profile, request.day, request.seed)
  const next = { ...request }
  const apply = <K extends keyof Request>(key:K) => {
    if (request[key] === from[key]) next[key] = defaults[key]
  }
  apply('minutes')
  apply('goal')
  apply('scale')
  apply('exploration')
  apply('readiness')
  apply('warmupMinutes')
  apply('rangeMinutes')
  apply('mobilityArea')
  return next
}

export function rememberDraft(identity: Identity, draft: Draft, latest: string, profile: Athlete) {
  try {
    sessionStorage.setItem(key(identity, draft.request.day), JSON.stringify({
      ...draft, programRevision, revision: identity.revision, today: localDate(), latest,
      defaults: requestFor(profile,draft.request.day)
    }))
  } catch { /* The active sheet is usable even with browser storage disabled. */ }
}

export function draftFor(account: Identity, profile: Athlete, day: string, latest: string): { draft: Draft, outdated: boolean, legacy: boolean, updated?:Request } | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(key(account, day)) ?? 'null')
    if (data?.today !== localDate() || data.request?.day !== day) return null
    // JSON omits intentionally cleared optional fields. Do not silently restore
    // a mobility area or a timing override that was turned off in this tab.
    const request = data.defaults ? data.request : { ...requestFor(profile,day), ...data.request }
    const updated = data.revision === account.revision ? undefined :
      data.defaults ? updateDefaults(request,data.defaults,profile) : request
    return { draft:{sheet:data.sheet,request}, outdated:data.latest !== latest,
      legacy:data.programRevision !== programRevision, updated }
  } catch { return null }
}

export function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
