import type { Athlete, Block, Format, History, Movement, Request, Role, Rules, Station } from './model'
import { analyse, historicalLoads, interrupted, type Analysis } from './history'
import { allowed, bellsFor, matches, openClock, sizes, standard, weightLimit } from './profile'

export const roles: Record<Role, string> = {
  prep: 'Preparation', sport: 'Kettlebell sport', strength: 'Strength',
  support: 'Assistance', conditioning: 'Conditioning', mobility: 'Mobility'
}
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

// Scoped to one instance of the editor. Editing a target or shuffling a block
// does not change any of the inputs to historical analysis.
export function createContextBuilder() {
  let last: { athlete: Athlete, history: History, day: string, value: Analysis } | undefined
  return (athlete: Athlete, request: Request, history: History) => {
    if (!last || athlete !== last.athlete || history !== last.history || request.day !== last.day) {
      last = { athlete, history, day: request.day, value: analyse(athlete, request, history) }
    }
    return context(athlete, request, history, last.value)
  }
}

function equipmentFor(profile: Athlete, request: Request) {
  const rack = request.rack
  if (!rack) return profile
  const singles = sizes([...rack.singles, ...rack.pairs])
  if (singles.length > 200 || !singles.every(n => Number.isFinite(n) && n >= 0.1 && n <= 500)) {
    throw new Error('Review the weights available today.')
  }
  return { ...profile, singles, pairs: sizes(rack.pairs), equipment: [...rack.equipment] }
}

export function context(profile: Athlete, request: Request, history: History, analysis = analyse(profile, request, history)) {
  const athlete = equipmentFor(profile, request)
  const rules = athlete.rules ?? standard
  const p = rules.policy
  const scale = rules.scales.find(s => s.id === request.scale)
  const ready = rules.readiness.find(s => s.id === request.readiness)
  if (!ready || !scale) throw new Error('Choose a scale and a readiness level in this profile.')
  if (!Number.isInteger(request.minutes) || request.minutes < p.minMinutes || request.minutes > p.maxMinutes) {
    throw new Error(`Choose ${p.minMinutes}–${p.maxMinutes} minutes.`)
  }
  if (request.warmupMinutes !== undefined && (!Number.isInteger(request.warmupMinutes) ||
      request.warmupMinutes < 6 || request.warmupMinutes > 30)) throw new Error('Choose a warm-up of 6–30 minutes.')
  if (request.rangeMinutes !== undefined && (!Number.isInteger(request.rangeMinutes) ||
      request.rangeMinutes < 5 || request.rangeMinutes > 35)) throw new Error('Choose 5–35 minutes of mobility.')
  if (request.mobilityArea && !rules.coaching?.areas.some(a=>a.id===request.mobilityArea)) throw new Error('Choose a mobility focus from your profile.')
  const { stage, recentHard } = analysis
  const recovery = recentHard ? p.highEffort : 1
  const demand = Math.min(stage.maxDemand, scale.maxDemand, ready.maxDemand)
  const dayFactors = [
    { name: scale.name + ' scale', factor: scale.load },
    { name: ready.name + ' readiness', factor: ready.load },
    { name: 'Recent effort', factor: recovery }
  ].filter(item => item.factor !== 1)
  const dose = {
    volume: stage.volume * scale.volume * ready.volume * recovery,
    load: dayFactors.reduce((value, item) => value * item.factor, stage.load),
    pace: stage.pace * scale.pace * ready.pace * recovery,
    rest: stage.rest * scale.rest * ready.rest,
    effort: clamp(stage.effort + ready.effortOffset + scale.effortOffset - Number(recentHard), 1, 10),
    demand
  }
  const movements = new Map(rules.movements.map(m => [m.id, m]))
  const formats = new Map(rules.formats.map(f => [f.id, f]))
  const avoided = request.skipPatterns
  const excluded = avoided?.length ? [...request.exclude, ...rules.movements
    .filter(m => m.patterns.some(pattern => avoided.includes(pattern))).map(m => m.id)] : request.exclude
  const usable = rules.movements.filter(m => allowed(m, athlete, excluded) && m.demand <= demand)
  const available = rules.formats.filter(f => !athlete.unavailableFormats.includes(f.id) && f.demand <= demand)
  const seconds = request.minutes * 60
  const target = Math.round(seconds * Math.min(1, dose.volume))
  return { rules, profile, athlete, request, analysis, movements, formats, usable, available, dayFactors, dose, seconds, target }
}
export type Context = ReturnType<typeof context>

// Only reuse a direct, explicitly related baseline. A chain of suggestions or a
// previously scaled WOD must never become another movement's baseline.
function linkedLoad(athlete: Athlete, analysis: Analysis, m: Movement) {
  if (!athlete.variantLoads || !m.loadFrom) return
  const rules = athlete.rules ?? standard
  const source = rules.movements.find(item => item.id === m.loadFrom)
  if (!source || source.bells !== m.bells || athlete.excluded.includes(source.id)) return
  const hint = athlete.references.find(r => r.id === source.id)
  const records = analysis.evidence.get(source.id)!
  const minimum = rules.policy.minLoadSessions
  const { logged, imported } = historicalLoads(records,hint,minimum)
  const kg = hint?.kg ?? logged ?? imported
  if (!kg) return
  return { name: source.name, kg: Math.min(kg, records.loweredKg ?? Infinity, hint?.limit ?? Infinity) }
}

export function referenceFor(athlete: Athlete, analysis: Analysis, m: Movement) {
  const ref = athlete.references.find(r => r.id === m.id)
  const info = analysis.evidence.get(m.id)!
  const fallback = m.bells === 1 ? athlete.defaultKg : athlete.defaultPairKg
  const min = (athlete.rules ?? standard).policy.minLoadSessions
  const { logged, imported } = historicalLoads(info,ref,min)
  const known = ref?.kg ?? logged ?? imported
  const linked = known || info.trainedKg ? undefined : linkedLoad(athlete,analysis,m)
  const derived = linked && (fallback === undefined || fallback > linked.kg) ? linked : undefined
  return {
    kg: m.bells ? known ?? info.trainedKg ?? derived?.kg ?? fallback : undefined,
    alreadyScaled: !known && !!info.trainedKg, limit: weightLimit(athlete,m),
    hasWorkingLoad: !!(m.bells && (known || info.trainedKg || fallback)),
    from: ref?.kg ? 'profile' : logged ? 'history' : imported ? 'import' :
      derived ? 'based on ' + derived.name : info.trainedKg ? 'recent WOD' : fallback ? 'default' : 'open',
    relatedMovement: derived?.name,
    familiar: !derived && !!(known || ref?.sessions || info.sessions),
    sessions: Math.max(ref?.sessions ?? 0, info.sessions),
    reps: ref?.reps ?? info.reps, rpm: ref?.rpm ?? info.rpm, info
  }
}

export function targetReps(amount: number, switchSides: boolean) {
  return switchSides ? Math.max(2, 2 * Math.floor((amount + 1e-8) / 2)) : Math.max(1, Math.floor(amount + 1e-8))
}

// A single hand change and two separate intervals are different prescriptions.
export const stationSide = (m: Movement, s?: Station) => s?.separate ? 'alternate' : m.side
export const sidePlan = (m: Movement, f: Format, s?: Station) => f.perArm ? 'alternate' : stationSide(m,s)
export const stationCue = (m: Movement, s: Station, side?: string) =>
  s.separate && m.range?.sideCue ? m.range.sideCue.replaceAll('{side}',side ?? 'working') : m.cue
export const separateHold = (m: Movement) => m.side==='switch' && m.range?.mode==='hold' && !!m.range.sideCue
export const setTarget = (s: Station, m: Movement, seconds: number, f?: Format) => s.rpm
  ? targetReps(s.rpm * seconds / 60, !f?.perArm && m.side === 'switch') : s.reps

// The same requested cadence can yield different effective rates for
// different interval lengths. Allow half of a displayed 0.01 rpm for old logs.
export function exceedsPace(s: Station, m: Movement, f: Format, times: number[], ceiling?: number) {
  return !!s.rpm && ceiling !== undefined && times.some(t => setTarget(s,m,t,f)! * 60 / t > ceiling + .00500001)
}

// Smallest cadence that can include one rep per side in every rung.
export function minimumPace(m: Movement, f: Format, times: number[]) {
  return (sidePlan(m,f)==='switch' ? 120 : 60)/Math.min(...times)
}

// A return stage is a ceiling. Build up the particular lift through completed
// exposures, not just the number of sessions completed in other disciplines.
export function liftStage(c: Context, m: Movement) {
  const { schedule, stage, evidence } = c.analysis
  const result = evidence.get(m.id)?.practice
  if (schedule.stages.length < 2 || !m.roles.some(role => role === 'strength' || role === 'sport')) return stage
  const position = schedule.stages.indexOf(stage)
  const earned = result?.status === 'met' ? result.successes : 0
  return schedule.stages[Math.min(position,earned)]
}

// Compare the longest continuous bout on one arm. A minute per arm is
// twice the uninterrupted work of a minute with a switch halfway through.
export function longerInterval(m: Movement, f: Format, times: number[], longest?: number) {
  return !!longest && Math.max(...times)/(sidePlan(m,f)==='switch' ? 2 : 1) > longest
}

// One calculation serves both the generator and its explanation. All values here
// are per bell. A station can still hold a different weight (edits, locks, imports).
export function loadPrescription(c: Context, m: Movement, f: Format, ref = referenceFor(c.athlete, c.analysis, m)) {
  const familiarity = ref.familiar ? 1 : Math.min(1, c.rules.policy.unfamiliar)
  const stage = liftStage(c,m)
  const stageUsed = stage.load <= c.analysis.stage.load ? stage : c.analysis.stage
  const loadFactors = ref.alreadyScaled ? (c.dose.load < c.analysis.stage.load ? c.dayFactors : [])
    : [...(stageUsed.load === 1 ? [] : [{name:stageUsed.name, factor:stageUsed.load}]),...c.dayFactors]
  const sessionFactor = loadFactors.reduce((product,item)=>product*item.factor,1)
  const formatFactor = ref.alreadyScaled ? 1 : f.load
  const movementFactor = ref.alreadyScaled ? 1 : familiarity
  const proposed = ref.kg && ref.kg * sessionFactor * formatFactor * movementFactor
  const last = ref.info.practice
  const returning = c.analysis.schedule.stages.length > 1 || interrupted(last)
  const longer = returning && last?.role==='sport' && f.roles.includes('sport') && longerInterval(m,f,f.work,last.longest)
  const policy = c.rules.policy
  const maxIncrease = c.athlete.maxIncreasePercent ?? policy.maxIncreasePercent
  // One rack step can mean 2 kg or 20 kg. Verify the last load on separate
  // dates and check both the relative gap and the next available size.
  const nextSize = last?.kg && bellsFor(c.athlete,m).find(k => k > last.kg!)
  const limitReason = !returning || !last?.kg ? undefined :
    last.quality==='form' ? 'form' : !f.roles.includes(last.role) ? 'role' :
    last.status!=='met' ? 'feedback' : longer ? 'duration' :
    last.loadDays < policy.repeatLoadDays ? 'repeat' :
    !nextSize ? 'rack' : nextSize > last.kg * (1+maxIncrease/100) + 1e-8 ? 'gap' : 'step'
  const progressionCap = !limitReason ? undefined : limitReason==='form' ?
    last!.kg! * Math.min(1,policy.highEffort) :
    limitReason==='step' ? nextSize : last!.kg
  const ceiling = proposed && Math.min(proposed, ref.info.loweredKg ?? Infinity, progressionCap ?? Infinity, ref.limit)
  // Never round up, including when a pair is unavailable.
  const kg = ceiling ? bellsFor(c.athlete, m).findLast(value => value <= ceiling + 1e-8) : undefined
  return { ref, familiarity, stage, longer, loadFactors, sessionFactor, formatFactor, movementFactor, proposed, progressionCap, limitReason, nextSize, maxIncrease, ceiling, kg }
}

export function prescribe(c: Context, m: Movement, f: Format): Station {
  const { athlete, dose } = c
  if (f.sequence) return { id:m.id, seconds:f.work[0], ...(m.reps ? {reps:m.reps} : {}) }
  const { ref, familiarity, kg, stage, longer } = loadPrescription(c, m, f)
  const station: Station = { id: m.id }
  if (m.bells && ref.kg) station.kg = kg
  const desired = f.style === 'pace' ? ref.rpm : ref.reps
  const nominal = f.style === 'pace' ? m.rpm : m.reps
  // A past max-effort interval can lower a conservative target but cannot silently raise it.
  const explicit = athlete.references.find(r => r.id === m.id)
  const chosen = f.style === 'pace' ? explicit?.rpm : explicit?.reps
  // Supplying a bell for a new variation must not also accelerate its pace.
  const rhythm = dose.pace * Math.min(1,stage.pace / c.analysis.stage.pace) * f.pace *
    (chosen || ref.hasWorkingLoad ? 1 : familiarity)
  if (nominal) {
    const base = chosen ?? Math.min(nominal, desired || nominal)
    const last = ref.info.practice
    const holdRhythm = (c.analysis.schedule.stages.length > 1 || interrupted(last)) && last && f.roles.includes(last.role) &&
      (last.status !== 'met' || longer || !!kg && !!last.kg && kg > last.kg)
    if (f.style === 'pace') {
      const ceiling = Math.min(ref.info.paceCeiling ?? Infinity, holdRhythm ? last.rpm ?? Infinity : Infinity)
      let rate = clamp(Math.round(base * rhythm), 1, 100)
      while (rate > 1 && exceedsPace({id:m.id,rpm:rate},m,f,f.work,ceiling)) rate--
      // Use the effective rate for straight sets. A ladder retains its requested
      // rate and shows the rounded count for each rung, as do manual edits.
      const duration = f.work[0]
      const actual = setTarget({id:m.id,rpm:rate},m,duration,f)! * 60 / duration
      station.rpm = f.work.length === 1 && Number.isInteger(actual) ? Math.min(actual,rate) : rate
    } else {
      const limit = openClock(f) ? Infinity : Math.min(ref.info.repCeiling ?? Infinity,
        holdRhythm && last.style !== 'pace' ? last.reps ?? Infinity : Infinity)
      station.reps = Math.min(200, targetReps(Math.min(base * rhythm, limit), m.side === 'switch'))
    }
  }
  return station
}

export function restFor(c: Context, format: Format) {
  const step = c.rules.policy.transitionStep
  if (format.rest === 0 || c.dose.rest === 1) return format.rest
  return clamp(Math.round(format.rest * c.dose.rest / step) * step, c.dose.rest > 1 ? format.rest : 1, 900)
}

export function alternatives(c: Context, block: Block, index: number) {
  const f = c.formats.get(block.format)
  if (!f) return []
  const source = c.movements.get(block.stations[index]?.id)
  return c.usable.filter(m => {
    if (!matches(m,block.role,f) || block.stations.some((s,i) => s.id === m.id && i !== index)) return false
    if (!source || m === source || !f.sequence) return true
    if (f.sequence === 'warmup') {
      if ((source.prepare ?? 'move') !== (m.prepare ?? 'move')) return false
      if (!!source.approach !== !!m.approach) return false
      if (source.rehearses) return !!m.rehearses?.some(id => source.rehearses!.includes(id)) && (!m.bells || !source.bells || m.bells === source.bells)
      return m.patterns.some(t => source.patterns.includes(t))
    }
    if (source.range) return m.range?.mode === source.range.mode && m.range?.area === source.range.area
    return !m.range && m.patterns.some(t => source.patterns.includes(t))
  })
}

export function movementOptions(rules: Rules, role: Role) {
  return rules.movements.filter(m => m.roles.includes(role))
}

export function frequency(c: Context, m: Movement) {
  const ref = referenceFor(c.athlete, c.analysis, m)
  const { recent, scheduled, missed } = ref.info
  const p = c.rules.policy
  const preference = c.athlete.preferred.includes(m.id) ? p.preference : 0
  const exploration = c.request.exploration ?? c.athlete.exploration ?? p.exploration
  const familiar = Math.log1p(ref.sessions) / Math.log1p(Math.max(1, c.analysis.sessions, ref.sessions))
  const discovery = !ref.sessions ? (exploration - 0.5) * 2 * p.novelty : 0
  const fatigue = m.patterns.reduce((sum, tag) => sum + (c.analysis.patterns.get(tag) ?? 0)
    + (c.analysis.planned.get(tag) ?? 0) * p.planning, 0) / m.patterns.length
  return preference + discovery + (1 - exploration) * p.familiarity * familiar - p.recurrence * (recent + Number(missed))
    - p.planning * scheduled - p.overlap * fatigue
}

export function patternsIn(c: Context, blocks: Block[]) {
  return new Set(blocks.flatMap(b => b.stations.flatMap(s => c.movements.get(s.id)?.patterns ?? [])))
}
