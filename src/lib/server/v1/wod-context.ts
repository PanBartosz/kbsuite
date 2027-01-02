import { context } from '$lib/wod/prescribe'
import { blankProfile, readProfile, requestFor, standard, bellsFor, weightLimit } from '$lib/wod/profile'
import type { Request as WodRequest, Athlete } from '$lib/wod/model'
import { profileFor } from './profile'
import { calendar, training } from './training'
import {
  type Context,
  type Fields,
  digest,
  endpoint,
  result,
  fail,
  object,
  valid,
  validated,
  keys
} from './core'

function inputs(uid: string, day: string, zone: string, omit?: string) {
  valid(typeof day === 'string', 'day', 'Provide YYYY-MM-DD')
  valid(typeof zone === 'string' && zone.length > 0, 'time_zone', 'Provide an IANA time zone')
  valid(omit == null || typeof omit === 'string', 'omit_plan')
  const history = training(uid, day, zone, omit)
  const { revision, profile } = profileFor(uid)
  const athlete = profile ?? blankProfile(day)
  const basis = {
    day,
    time_zone: zone,
    omit_plan: omit ?? null,
    profile_revision: revision,
    rules: digest(athlete.rules ?? standard),
    engine: 1,
    history: digest(history.completed),
    planner: digest(history.planned)
  }
  return { history, basis, athlete }
}
export function checkBasis(uid: string, prior: Fields, source: string, when?: number) {
  valid(object(prior), 'basis')
  const { basis } = inputs(uid, prior.day, prior.time_zone, prior.omit_plan)
  const current: Fields = { ...basis, yaml_hash: digest(source) }
  const changed = Object.keys(current).filter((field) => current[field] !== prior[field])
  if (when != null && calendar(prior.time_zone).dateFor(when) !== prior.day) changed.push('planned_for')
  if (changed.length)
    fail(409, 'stale_context', 'Review the changed inputs before saving', 'basis', { changed })
}

export function sessionInputs({ uid, body, query }: Context) {
  const day = body.day ?? query.get('day'),
    zone = body.time_zone ?? query.get('time_zone')
  const data = inputs(uid, day, zone, body.planned_id ?? body.omit_plan ?? body.basis?.omit_plan)
  if (body.basis) {
    const changed = Object.entries(data.basis)
      .filter(([k, v]) => body.basis[k] !== v)
      .map(([k]) => k)
    if (changed.length) fail(409, 'stale_context', 'The training context changed', 'basis', { changed })
  }
  const athlete =
    body.profile === undefined ? data.athlete : validated('profile', () => readProfile(body.profile))
  return { ...data, athlete, day }
}

export function workoutRequest(p: Athlete, day: string, values: Fields = {}): WodRequest {
  keys(values, [
    'day',
    'minutes',
    'goal',
    'scale',
    'readiness',
    'seed',
    'focus',
    'format',
    'exclude',
    'skipPatterns',
    'rack',
    'exploration',
    'warmupMinutes',
    'rangeMinutes',
    'mobilityArea'
  ])
  valid(values.day === undefined || values.day === day, 'request.day')
  const req = { ...requestFor(p, day), ...values }
  const rules = p.rules ?? standard
  for (const key of ['focus', 'format', 'goal', 'scale', 'readiness'] as const)
    valid(typeof req[key] === 'string', 'request.' + key)
  valid(req.goal === 'auto' || rules.goals.some((g) => g.id === req.goal), 'request.goal')
  valid(Number.isSafeInteger(req.seed), 'request.seed')
  valid(
    req.exploration === undefined ||
      (typeof req.exploration === 'number' && req.exploration >= 0 && req.exploration <= 1),
    'request.exploration'
  )
  const list = (a: unknown) =>
    Array.isArray(a) && a.length <= 400 && a.every((s) => typeof s === 'string' && s.length <= 100)
  valid(
    list(req.exclude) && req.exclude.every((id) => rules.movements.some((m) => m.id === id)),
    'request.exclude'
  )
  valid(req.skipPatterns === undefined || list(req.skipPatterns), 'request.skipPatterns')
  if (req.rack !== undefined) {
    keys(req.rack, ['singles', 'pairs', 'equipment'])
    const rack = req.rack
    for (const a of [rack.singles, rack.pairs])
      valid(
        Array.isArray(a) && a.length <= 200 && a.every((k) => typeof k === 'number' && k > 0 && k <= 500),
        'request.rack'
      )
    valid(list(rack.equipment), 'request.rack.equipment')
  }
  return req
}

export const catalog = endpoint(({ uid }) => {
  const athlete = profileFor(uid).profile ?? blankProfile()
  const rules = athlete.rules ?? standard
  const movements = rules.movements.map((m) => {
    const reasons: string[] = []
    for (const item of [
      m,
      ...(m.complex ?? []).map((step) => rules.movements.find((x) => x.id === step.id)!)
    ]) {
      if (athlete.excluded.includes(item.id)) reasons.push('excluded:' + item.id)
      for (const e of item.equipment) if (!athlete.equipment.includes(e)) reasons.push('missing:' + e)
    }
    if (m.bells && !bellsFor(athlete, m).some((k) => k <= weightLimit(athlete, m)))
      reasons.push(m.bells === 2 ? 'no_suitable_pair' : 'no_suitable_single')
    return { ...m, available: !reasons.length, reasons }
  })
  return result({
    movements,
    formats: rules.formats.map((f) => ({ ...f, available: !athlete.unavailableFormats.includes(f.id) })),
    goals: rules.goals,
    readiness: rules.readiness,
    scales: rules.scales,
    progressions: rules.progressions,
    equipment: Array.from(new Set(movements.flatMap((m) => m.equipment))),
    areas: rules.coaching?.areas,
    defaults: requestFor(athlete),
    policy: rules.policy
  })
})
export const getContext = endpoint((ctx) => {
  const { athlete, history, basis, day } = sessionInputs(ctx)
  const { analysis: a, dose } = context(athlete, requestFor(athlete, day), history)
  return result({
    basis,
    dose,
    stage: a.stage,
    successes: a.successes,
    latest: a.latest,
    recent: a.last,
    high_effort: a.recentHard,
    sessions: a.sessions,
    rated: a.rated,
    mix: a.mix,
    sport_focus: a.sportFocus,
    unknown: a.unknown,
    upcoming: a.next,
    calendar: history.planned.map((p) => ({ id: p.id, title: p.title, planned_for: p.planned_for })),
    history_limit: 1000,
    loaded: history.completed.length,
    needs_profile: !basis.profile_revision
  })
})
