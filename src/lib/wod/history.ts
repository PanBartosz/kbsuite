import { dateStamp, localDate, mainRoles, type Role, type Athlete, type RangeCheck, type History, type Movement, type Request, type Reference, type Rules, type Session, type SetLog, type Stage } from './model'
import { sizes, standard } from './profile'

const DAY = 86400000

const stamp = (s: Session) => s.started_at || s.finished_at || s.created_at || 0
const clean = (s: string) => (typeof s === 'string' ? s : '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/\b\d+:\d+\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const stripSide = (s: string) => s.replace(/ (?:left|right|l|r|prawa|lewa|prawy|lewy)$/, '')
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
// A camera can spend a whole interval out of frame. An explicit manual
// zero is feedback. A zero with no detected reps is inconclusive.
const hasScore = (set: SetLog) => set.reps != null && Number.isFinite(set.reps) && set.reps >= 0 &&
  (set.reps > 0 || !set.auto_filled)
const validRpe = (n: unknown): n is number => positive(n) && n <= 10
const median = (ns: number[]) => {
  if (!ns.length) return undefined
  const sorted = ns.toSorted((a, b) => a - b)
  return sorted[Math.floor((ns.length - 1) / 2)]
}

type Sample = { value: number, weight: number, age: number }
export function weightedMedian(data: Sample[]) {
  const valid = data.filter(x => positive(x.value) && positive(x.weight)).sort((a, b) => a.value - b.value)
  let halfway = valid.reduce((total, x) => total + x.weight, 0) / 2
  for (const x of valid) {
    halfway -= x.weight
    if (halfway <= 0) return x.value
  }
  return undefined
}

function labelsFor(rules: Rules, athlete: Athlete) {
  const ids = new Map(rules.movements.map(m => [m.id, m]))
  // Ambiguous aliases never get assigned by substring or by order of the library.
  const aliases = new Map<string, Movement[]>()
  for (const movement of rules.movements) for (const name of [movement.name, ...movement.aliases]) {
    const key = clean(name)
    const options = aliases.get(key) ?? []
    if (key && !options.includes(movement)) aliases.set(key, [...options, movement])
  }
  const explicit = athlete.aliases.map(a => ({ ...a, label: stripSide(clean(a.label)), title: a.title && clean(a.title) }))
  return (label: string, id?: string, title?: string, kg?: number | null) => {
    if (id && ids.has(id)) return { movement: ids.get(id), perBell: false, confirmed: true }
    const key = clean(label)
    const bare = stripSide(key)
    const match = explicit.find(rule => rule.label === bare && (!rule.title || clean(title ?? '').includes(rule.title))
      && (rule.kg === undefined || rule.kg === kg))
    if (match) return { movement: ids.get(match.movement), confirmed: true, perBell: match.perBell }
    const candidates = aliases.get(key) ?? aliases.get(bare) ?? []
    // A non-specific name can tell us about exposure without deciding between
    // a single and a double lift. Only use patterns common to every interpretation.
    if (candidates.length > 1) {
      const patterns = candidates[0].patterns.filter(t => candidates.every(m => m.patterns.includes(t)))
      const roles = candidates[0].roles.filter(r => candidates.every(m => m.roles.includes(r)))
      return { movement: undefined, shared: { patterns, roles }, confirmed: false, perBell: false }
    }
    return { movement: candidates[0], confirmed: false, perBell: false }
  }
}

// Match whole words in legacy set/round labels only. Titles such as
// “Test week” and private notes cannot classify every set in the workout.
function referenceFilter(rules:Rules) {
  const groups = rules.policy.referenceFilters?.map(g=>({
    ...g, phrases:g.phrases.map(clean).filter(Boolean).map(s=>' '+s+' ')
  }))
  const cache = new Map<string, NonNullable<typeof groups>[number] | undefined>()
  const classify = (label:string) => {
    if (!groups?.length || !label) return
    if (!cache.has(label)) {
      const normalized = ' '+clean(label)+' '
      cache.set(label,groups.find(g=>g.phrases.some(phrase=>normalized.includes(phrase))))
    }
    return cache.get(label)
  }
  return (set:SetLog) => {
    if (set.prescription) return
    const block=classify(set.round_label ?? '')
    if (block?.preparation) return block
    return classify(set.set_label ?? '') ?? block
  }
}

export type Evidence = {
  sessions: number
  loadSessions: number
  skipped: Map<string, number>
  loadRange?: [number, number]
  latest: number
  sets: number
  auto: number
  kg?: number
  trainedKg?: number
  loweredKg?: number
  paceCeiling?: number
  repCeiling?: number
  reps?: number
  rpm?: number
  recent: number
  scheduled: number
  missed: boolean
  recordedKg: number[]
  practice?: Practice
}
export type Practice = {
  age: number, days: number, successes: number, loadDays: number, status: 'met' | 'missed' | 'unverified',
  role: 'sport' | 'strength', style: string, format: string, seconds: number,
  quality?: 'controlled' | 'form' | 'breaks', rest?: number, period?: number,
  sets: number, longest: number, kg?: number, rpm?: number, reps?: number
}
export const interrupted = (last?:Practice) => last?.quality==='form' || last?.quality==='breaks'
export type Sides = { left: number, right: number }
export type MobilityLog = {
  left: number, right: number, days: Set<number>, last: number, first: number,
  primaryDays: Set<number>, primaryLast?: number, weeks: Sides[], previousPeriod: Sides
}
type Observation = { movement: Movement, kg?: number, set: SetLog, skip?: string }
type Exposure = { kg: Sample[], trainedKg: Sample[], reps: Sample[], rpm: Sample[], info: Evidence }
const empty = (): Exposure => ({
  kg: [], trainedKg: [], reps: [], rpm: [],
  info: { sessions: 0, loadSessions: 0, skipped:new Map(), latest: 0, sets: 0, auto: 0, recent: 0, scheduled: 0, missed: false, recordedKg: [] }
})

function performed(movement: Movement, set: SetLog) {
  // A timed prescription has no rep count. Its mere presence in a draft proves nothing.
  if ((!movement.reps || movement.complex) && set.prescription) return set.prescription.performed === true
  return positive(set.reps) || (!movement.reps && positive(set.duration_s) && !Object.is(set.reps, 0))
}

function prescribedPace(set: SetLog) {
  const w = set.prescription
  if (w?.style !== 'pace') return
  // The timer displays rounded rpm. Use the actual count and interval to
  // avoid rounding it again when the next session is generated.
  return w.target && w.workSeconds ? 60 * w.target / w.workSeconds : w.rpm
}

// Keep recent difficulties local to the lift and type of effort. A sequence
// performed inside a complex or open circuit never sets a straight-set target.
// Repeated manual results can lower the next target. They cannot raise it.
function reviewTargets(obs: Observation[], info: Evidence, rules: Rules) {
  const p = rules.policy
  for (const pace of [true,false]) {
    const attempts = obs.filter(({set}) => {
      const w = set.prescription
      return !!w?.target && !w.partOf && !['amrap','task'].includes(w.style) && (w.style === 'pace') === pace
    })
    const reliable = attempts.filter(({set}) => positive(set.reps) && !set.auto_filled)
    if (reliable.length < p.targetSets || reliable.length < attempts.length * p.repConfidence) continue
    const ratio = median(reliable.map(({set}) => set.reps! / set.prescription!.target!))!
    const field = pace ? 'paceCeiling' : 'repCeiling'
    if (ratio >= p.minimumCompletion) {
      delete info[field]
      continue
    }
    const peaks = reliable.map(({set}) => pace ? prescribedPace(set) : set.prescription!.target).filter(positive)
    if (peaks.length === reliable.length) info[field] = Math.max(1, Math.max(...peaks) * ratio)
  }
}

function describe(obs: Observation[], age: number, exposure: Exposure, rules: Rules) {
  const { info } = exposure
  const p = rules.policy
  const active = obs.filter(({ movement, set }) => performed(movement, set))
  if (age <= p.targetDays) reviewTargets(obs, info, rules)
  const scored = obs.filter(x => x.set.prescription?.target && hasScore(x.set))
  const met = scored.filter(x => x.set.reps! >= x.set.prescription!.target! * p.minimumCompletion).length
  if (age <= p.feedbackDays && scored.length && met < p.minimumCompletion * scored.length) info.missed = true
  if (!active.length) return
  const { movement: m } = active[0]
  info.sessions++
  info.sets += active.length
  info.auto += active.filter(x => x.set.auto_filled).length
  info.latest = info.sessions === 1 ? age : Math.min(age, info.latest)
  if (age <= p.recentDays) info.recent += Math.pow(0.5, age / p.halfLifeDays)
  // A test, a ramp-up or a grip variation is still part of the archive
  // and inventory. Only working sets contribute to a direct load or pace.
  const comparable = active.filter(({skip}) => {
    if (!skip) return true
    info.skipped.set(skip,(info.skipped.get(skip)??0)+1)
    return false
  })
  // One observation per movement per session. A ten-minute EMOM should not get ten votes.
  const values = (measure: (x: Observation) => number | undefined, target: Sample[]) => {
    const usable = comparable.filter(x => positive(measure(x)))
    const manual = usable.filter(x => !x.set.auto_filled)
    const value = median((manual.length ? manual : usable).map(x => measure(x)!))
    if (!value) return
    const weight = (manual.length ? 1 : p.autoWeight) * Math.pow(0.5, age / p.referenceDays)
    target.push({ value, age, weight })
  }
  if (m.bells) {
    // A scaled return set is evidence of today's working load, not a new unscaled anchor.
    values(x => x.set.prescription ? undefined : x.kg, exposure.kg)
    values(x => x.set.prescription && !x.set.prescription.partOf && !x.set.auto_filled &&
      age <= p.referenceDays ? x.kg : undefined, exposure.trainedKg)
    if (age <= p.referenceDays) {
      const confirmed = active.filter(x => positive(x.kg) && x.set.prescription?.kg && !x.set.prescription.partOf)
      const actual = median(confirmed.map(x => x.kg!))
      const target = median(confirmed.map(x => x.set.prescription!.kg!))
      if (actual && target) {
        if (actual < target) info.loweredKg = actual
        else if (info.loweredKg && actual > info.loweredKg) info.loweredKg = undefined
      }
    }
    for (const x of active) if (positive(x.kg) && !info.recordedKg.includes(x.kg)) info.recordedKg.push(x.kg)
  }
  if (m.reps) {
    // EMOM is an upper bound on the time available, not evidence of continuous pace.
    values(({ set }) => {
      if (set.prescription || (set.duration_s ?? 0) > 90) return
      if (m.rpm && !set.prescription && !/emom/i.test(set.round_label || '') && set.duration_s !== 60) return
      if (positive(set.reps) && set.reps <= 200) return set.reps
    }, exposure.reps)
    if (m.rpm) values(({ set }) => {
      if (set.prescription) return
      if (/\bemom\b/i.test([set.set_label, set.round_label].join(' '))) return
      if (!positive(set.reps) || !positive(set.duration_s)) return
      const rate = set.reps * 60 / set.duration_s
      if (rate <= 100) return rate
    }, exposure.rpm)
  }
}

// Evaluate each lift independently. A completed timer or a strong press cannot
// establish that the athlete met the previous snatch targets.
function reviewPractice(obs: Observation[], age: number, info: Evidence, rpe: number | undefined, hard: boolean) {
  const sets = obs.filter(({set}) => {
    const w = set.prescription
    return w && (w.role === 'sport' || w.role === 'strength') && w.target && !w.partOf
  })
  if (!sets.length) return
  const w = sets[0].set.prescription!
  if (w.role !== 'sport' && w.role !== 'strength') return
  const scored = sets.filter(({set}) => hasScore(set))
  const previous = info.practice
  const sameDay = previous?.age === age
  const checks = new Set(sets.map(o=>o.set.prescription?.quality))
  if (sameDay) checks.add(previous.quality)
  const quality = checks.has('form') ? 'form' : checks.has('breaks') ? 'breaks' : checks.has('controlled') ? 'controlled' : undefined
  const problem = quality==='form' || quality==='breaks'
  if (!scored.length && !problem) return
  const missed = problem || hard || scored.some(({set, kg}) => !set.auto_filled && set.reps! < set.prescription!.target! ||
    (kg && set.prescription!.kg && kg < set.prescription!.kg))
  const verified = !!rpe && rpe <= w.effort && sets.every(({set,kg}) =>
    hasScore(set) && !set.auto_filled && (!w.bells || !!kg) && set.prescription?.format === w.format &&
    (w.style !== 'pace' || !set.prescription.workSeconds || (set.duration_s ?? 0)+1 >= set.prescription.workSeconds))
  const attempts = scored.length ? scored : sets
  const intervals = attempts.map(o=>o.set.prescription!).filter(p=>p.restSeconds !== undefined)
  // A second visit on one date cannot turn an incomplete day into a successful exposure.
  const status = missed || sameDay && previous?.status === 'missed' ? 'missed' :
    verified && (!sameDay || previous?.status === 'met') ? 'met' : 'unverified'
  const kg = median(attempts.map(x => x.kg).filter(positive))
  // A ladder of different weights is not a verified day at its median load.
  // Never count two sessions on the same date as two opportunities to progress.
  const uniform = kg && attempts.every(x=>x.kg===kg)
  const sameLoad = previous?.kg === kg && previous?.role === w.role
  const loadDays = status !== 'met' || !uniform ? 0 :
    (sameLoad ? previous?.loadDays ?? 0 : 0) + Number(!sameDay)
  info.practice = {
    age, role:w.role, format:w.format, style:w.style, status, quality, loadDays,
    rest:median(intervals.map(i=>i.restSeconds!)),
    period:median(intervals.flatMap(i=>i.workSeconds ? [i.workSeconds+i.restSeconds!] : [])),
    days: (previous?.days ?? 0) + Number(!sameDay),
    successes: status === 'met' ? (previous?.successes ?? 0) + Number(!sameDay) : 0,
    sets: scored.length, longest: scored.reduce((max,o)=>Math.max(max,
      (o.set.duration_s||0)/(o.set.prescription?.side==='switch' ? 2 : 1)),0),
    seconds: scored.reduce((sum,o) => sum + (o.set.duration_s || 0),0),
    kg,
    // Compare the peaks of two ladders, not the new peak to the old median.
    rpm: Math.max(0,...attempts.map(x => prescribedPace(x.set)).filter(positive)) || undefined,
    reps: Math.max(0,...attempts.map(x => x.set.prescription?.target).filter(positive)) || undefined
  }
}

export function analyse(athlete: Athlete, request: Request, history: History) {
  const rules = athlete.rules ?? standard
  const p = rules.policy
  const lookup = labelsFor(rules, athlete)
  const filter = referenceFilter(rules)
  const dayOf = (time:number) => dateStamp((history.dateFor ?? localDate)(time)) / DAY
  const today = dateStamp(request.day) / DAY
  const start = dateStamp(athlete.since) / DAY
  const schedule = rules.progressions.find(pr => pr.id === athlete.progression)!
  const data = new Map(rules.movements.map(m => [m.id, empty()]))
  const patterns = new Map<string, number>()
  const formats = new Map<string, number>()
  const goals = new Map<string, number>()
  const planned = new Map<string, number>()
  const mobility = new Map<string, MobilityLog>()
  const rangeChecks = new Map<string,RangeCheck>()
  for (const check of athlete.rangeChecks ?? []) {
    if (check.day <= request.day && check.day > (rangeChecks.get(check.area)?.day ?? '')) rangeChecks.set(check.area,check)
  }
  const finishedPlans = new Set<string>()
  const unknown = new Map<string, number>()
  const next: string[] = []
  const last: { title: string, age: number, rpe?: number, movements: string[] }[] = []
  let sessions = 0, activeSessions = 0, patternOnly = 0, rated = 0, recentHard = false
  let latest: number | undefined
  let successes = 0
  let stage: Stage = schedule.stages[0]
  const add = (map: Map<string, number>, key: string, count: number) => map.set(key, (map.get(key) || 0) + count)
  const exposures: Set<Role>[] = []
  const feedback = new Map<number, { qualified: boolean, hard: boolean, hold: boolean }>()
  const sport = new Map<number, string[]>()
  const interval = rules.coaching?.focusDays ?? 28
  const rangeStart = today - ((today - start) % interval)
  const focusDays = rules.coaching?.sportFocusDays
  const cycleStart = focusDays ? today - ((today - start) % focusDays) : today+1
  for (const session of history.completed.toSorted((a,b) => stamp(a) - stamp(b))) {
    const date = stamp(session)
    if (!positive(date) || date > history.now) continue
    const day = dayOf(date)
    const age = today - day
    if (age < 0 || !Array.isArray(session.sets)) continue
    if (session.planned_workout_id) finishedPlans.add(session.planned_workout_id)
    if (age > p.historyDays && day < start) continue
    const byId = new Map<string, Observation[]>()
    const usedPatterns = new Map<string, number>(), usedFormats = new Set<string>(), usedGoals = new Set<string>()
    const usedRoles = new Set<Role>(), activeMovements = new Set<string>()
    let total = 0, scored = 0, delivered = 0, active = 0, mainWork = 0
    let mainArea: string | undefined
    let hold = false
    const efforts: number[] = []
    const setRpes: number[] = []
    for (const set of session.sets) {
      if (!set || (set.type && set.type !== 'work')) continue
      const label = set.set_label ?? ''
      const w = set.prescription
      if (w?.clock && (w.style === 'amrap' || w.style === 'task' || w.style === 'flow')) continue
      const { movement, confirmed, perBell, shared } = lookup(label, w?.movement, session.title, set.weight)
      const special = filter(set)
      if (!movement) {
        if (age <= p.historyDays && label && positive(set.reps)) {
          add(unknown, label, 1)
          if (!special?.preparation && shared?.patterns.length) {
            active++
            if (shared.roles.length === 1) usedRoles.add(shared.roles[0])
            if (age <= p.recentDays) for (const tag of shared.patterns) add(usedPatterns, tag, 1)
          }
        }
        continue
      }
      const obs = byId.get(movement.id) ?? []
      const kg = movement.bells && (!movement.ambiguous || confirmed) && positive(set.weight)
        && (!w || w.bells === movement.bells) && set.weight <= 500 * movement.bells
        ? set.weight / (perBell ? 1 : movement.bells) : undefined
      obs.push({ movement, kg, set, skip:special?.name })
      byId.set(movement.id, obs)
      const primary = w ? mainRoles.some(role=>role===w.role) : !special && movement.roles.some(r=>mainRoles.some(role=>role===r))
      if (w?.target && primary) {
        if ((w.role==='sport' || w.role==='strength') && !w.partOf &&
          (w.quality==='form' || w.quality==='breaks' || w.style==='pace' && w.workSeconds &&
            hasScore(set) && (set.duration_s ?? 0)+1 < w.workSeconds)) hold = true
        total++
        if (hasScore(set) && !set.auto_filled) {
          scored++
          if (set.reps! >= w.target * p.minimumCompletion) delivered++
        }
      }
      if (!performed(movement, set)) continue
      // Only a confirmed hold counts. Do not equate time in an active drill,
      // a warm-up, an unstarted timer or a future plan with static stretch time.
      if (movement.range?.mode === 'hold' && w?.role === 'mobility' && w.performed && positive(set.duration_s)
        && day >= start) {
        const area = movement.range.area
        const log: MobilityLog = mobility.get(area) ?? {
          left:0, right:0, days:new Set<number>(), first:age, last:age, primaryDays:new Set<number>(),
          weeks:Array.from({length:Math.ceil(interval/7)},()=>({left:0,right:0})), previousPeriod:{left:0,right:0}
        }
        // Only the first confirmed focus of a session earns continuity.
        // Extra holds still count toward the actual time on each side.
        mainArea ??= area
        if (mainArea === area && day >= rangeStart) {
          log.primaryDays.add(day)
          log.primaryLast = age
        }
        log.last = age
        const credit = (pair:Sides) => {
          const seconds = set.duration_s! / (w.side === 'switch' ? 2 : 1)
          if (w.side !== 'left') pair.right += seconds
          if (w.side !== 'right') pair.left += seconds
        }
        if (age < 7) { credit(log); log.days.add(day) }
        const week = log.weeks[Math.floor(age/7)]
        if (week) credit(week)
        if (day < rangeStart && day >= rangeStart-interval) credit(log.previousPeriod)
        mobility.set(area,log)
      }
      if (w?.effort) efforts.push(w.effort)
      active++
      if (primary && !set.auto_filled && !w?.partOf && (positive(set.reps) || w?.performed && positive(set.duration_s))) mainWork++
      if (validRpe(set.rpe)) setRpes.push(set.rpe)
      activeMovements.add(movement.id)
      const role = w?.role ?? (special?.preparation ? 'prep' : movement.roles[0])
      usedRoles.add(role)
      // A prep drill rotates like any other exercise, but it does not fatigue an entire
      // pattern as much as the main lift. Count equivalent sets, not EMOM clock seconds.
      if (role !== 'prep' && role !== 'mobility' && !movement.complex && age <= p.recentDays) {
        const amount = movement.reps && positive(set.reps) ? set.reps / movement.reps : 1
        for (const tag of movement.patterns) add(usedPatterns, tag, amount)
      }
      if (w) {
        usedFormats.add(w.format)
        usedGoals.add(w.goal)
      }
    }
    const rpe = validRpe(session.rpe) ? session.rpe : undefined
    const intended = median(efforts)
    const hard = (rpe ?? 0) >= p.hardRpe || (median(setRpes) ?? 0) >= p.hardRpe ||
      !!(intended && rpe && rpe > intended + p.effortTolerance)
    const missed = scored > 0 && delivered < scored * p.minimumCompletion
    if (day >= start && (mainWork || missed || hold || hard && active)) {
      const current = feedback.get(day)
      // No credit for untouched targets, time passing, a plan or an empty timer summary.
      const evidence = mainWork > 0 && !!rpe && (!total || (scored >= total * p.repConfidence && !missed))
      feedback.set(day, { qualified: !!current?.qualified || evidence, hard: !!current?.hard || hard || missed,
        hold: !!current?.hold || hold })
    }
    if (age > p.historyDays) continue
    sessions++
    if (rpe) rated++
    if ((hard || missed) && age <= p.feedbackDays) recentHard = true
    if (active) {
      activeSessions++
      if (!activeMovements.size) patternOnly++
      latest = date
      last.unshift({ title: session.title ?? 'Session', age, rpe, movements: [...activeMovements] })
      if (age <= p.balanceDays && mainRoles.some(role => usedRoles.has(role))) exposures.push(usedRoles)
      if (age <= p.recentDays) {
        const decay = Math.pow(0.5, age / p.halfLifeDays)
        // Smooth and bounded so one unusually high camera count cannot dominate other days.
        usedPatterns.forEach((sets, tag) => add(patterns, tag, decay * 2 * sets / (sets + p.patternSets)))
        usedFormats.forEach(f => add(formats, f, decay))
        usedGoals.forEach(g => add(goals, g, decay))
      }
    }
    for (const [id, obs] of byId) {
      const exposure = data.get(id)!
      describe(obs, age, exposure, rules)
      if (day >= start && age <= p.referenceDays) {
        reviewPractice(obs, age, exposure.info, rpe, hard)
        const result = exposure.info.practice
        if (day >= cycleStart && result?.age === age && result.role === 'sport') {
          const lifts = sport.get(day) ?? []
          if (result.status === 'met' && !lifts.includes(id)) lifts.push(id)
          if (result.status !== 'met' && lifts.includes(id)) lifts.splice(lifts.indexOf(id),1)
          sport.set(day,lifts)
        }
      }
    }
  }

  for (const { qualified, hard, hold } of feedback.values()) {
    if (hard) successes = Math.max(0, successes - 1)
    else if (qualified && !hold) successes++
  }
  for (const s of schedule.stages) if (s.after <= successes) stage = s

  for (const item of history.planned) {
    if (finishedPlans.has(item.id) || history.omitPlan === item.id || !positive(item.planned_for)) continue
    const distance = Math.abs(dayOf(item.planned_for) - today)
    if (distance > p.scheduledDays || !Array.isArray(item.plan_json?.rounds)) continue
    const found = new Set<Movement>()
    const tags = new Set<string>()
    for (const round of item.plan_json.rounds) if (Array.isArray(round?.sets)) {
      for (const s of round.sets) {
        for (const task of [s, ...(Array.isArray(s?.tasks) ? s.tasks : [])]) {
          const label = typeof task?.label === 'string' ? task.label : ''
          const { movement, shared } = lookup(label, task?.movementId, item.title)
          shared?.patterns.forEach(t => tags.add(t))
          if (movement) found.add(movement)
        }
      }
    }
    if (found.size || tags.size) {
      next.push(item.title)
      for (const m of found) {
        data.get(m.id)!.info.scheduled += 1 / (1 + distance)
        if (m.roles.some(role => !['prep','mobility'].includes(role))) m.patterns.forEach(t => tags.add(t))
      }
      for (const tag of tags) add(planned, tag, 1 / (1 + distance))
    }
  }

  const evidence = new Map<string, Evidence>()
  for (const [id, { kg, trainedKg, rpm, reps, info }] of data) {
    const weights = kg.map(x=>x.value)
    evidence.set(id, {
      ...info, loadSessions: kg.length, kg: weightedMedian(kg), trainedKg: weightedMedian(trainedKg), rpm: weightedMedian(rpm), reps: weightedMedian(reps),
      loadRange: weights.length ? [Math.min(...weights),Math.max(...weights)] : undefined,
      recordedKg: sizes(info.recordedKg)
    })
  }
  // Use the first confirmed primary lift of a practice block. A plan or an
  // imported old record cannot establish a current technical priority.
  const visited = [...sport.entries()].filter(([day,ids])=>ids.length && !feedback.get(day)?.hard)
  const primary = visited.map(([,ids])=>ids[0]).find(id=>(rules.movements.find(m=>m.id===id)?.specificity ?? .5) >= .75)
  const key = athlete.priorityLift ?? primary
  const dates = visited.filter(([,ids])=>ids.includes(key ?? '')).map(([day])=>day)
  const sportFocus = key ? { id:key, count:dates.length, age:dates.length ? today - dates.at(-1)! : undefined,
    chosen:!!athlete.priorityLift, daysLeft:focusDays ? cycleStart+focusDays-today : undefined } : undefined
  const recent = exposures.slice(-p.balanceWindow)
  const mix = {
    size: recent.length,
    roles: mainRoles.map(role => ({
      role, count: recent.filter(day => day.has(role)).length, target: (athlete.mix ?? p.mix)[role]
    }))
  }
  return {
    day:request.day, rangeChecks, mix, sportFocus, sessions, activeSessions, patternOnly, recentHard, latest, rated, stage, successes, schedule, evidence, mobility,
    last: last.slice(0, 5), next, patterns, goals, formats, planned,
    unknown: [...unknown].sort((a,b) => b[1] - a[1]).slice(0, 40)
  }
}

export type Analysis = ReturnType<typeof analyse>
// A portable estimate is a fallback for an incomplete local archive.
// It cannot reintroduce a max attempt excluded by this account's filters.
export function historicalLoads(info: Evidence, ref:Reference | undefined, min:number) {
  const logged = info.loadSessions >= min ? info.kg : undefined
  const imported = (ref?.sessions ?? 0) >= min &&
    (!info.skipped.size || (ref?.sessions ?? 0) > info.sessions) ? ref?.observedKg : undefined
  return { logged, imported }
}

// Portable hints for another installation. No titles, dates, logs, IDs of accounts or
// planned loads. A one-off observation can mark familiarity, but never sets working kg.
export function observedReferences(analysis: Analysis, minimumSessions = 2): Reference[] {
  return [...analysis.evidence].flatMap(([id,info]) => info.sessions ? [{
    id, sessions: info.sessions,
    ...(info.kg && info.loadSessions >= minimumSessions ? { observedKg:info.kg } : {})
  }] : [])
}

export function withEstimates(profile:Athlete, analysis:Analysis) {
  const min=(profile.rules ?? standard).policy.minLoadSessions
  const merged=new Map(profile.references.map(r=>[r.id,r]))
  for (const ref of observedReferences(analysis,min)) {
    const existing = merged.get(ref.id)
    const info = analysis.evidence.get(ref.id)!
    const { logged, imported } = historicalLoads(info,existing,min)
    const value = { ...existing, ...ref, sessions:Math.max(ref.sessions ?? 0,existing?.sessions ?? 0) }
    if (!logged && !imported) delete value.observedKg
    merged.set(ref.id,value)
  }
  return {...profile,references:[...merged.values()]}
}

export function observedEquipment(analysis: Analysis, rules: Rules) {
  const singles: number[] = [], pairs: number[] = [], equipment = new Set<string>()
  for (const m of rules.movements) {
    const info = analysis.evidence.get(m.id)
    if (!info?.sessions) continue
    if (m.bells) singles.push(...info.recordedKg)
    if (m.bells === 2) pairs.push(...info.recordedKg)
    m.equipment.forEach(e => equipment.add(e))
  }
  return { singles: sizes(singles), pairs: sizes(pairs), equipment: [...equipment] }
}
