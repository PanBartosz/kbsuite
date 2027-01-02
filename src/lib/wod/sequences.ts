import type { Block, Format, Goal, Movement, Role, Sheet, Station } from './model'
import { mainRoles } from './model'
import { rangeStatus } from './mobility'
import { bellsFor, matches, weightLimit } from './profile'
import { secondsIn, stationSeconds } from './plan'
import { clamp, referenceFor, separateHold, type Context } from './prescribe'

export type Area = NonNullable<Context['rules']['coaching']>['areas'][number]
export const isMain = (role: Role) => mainRoles.some(r => r === role)
const round5 = (n: number) => 5 * Math.round(n / 5)

export function relevantSkills(c: Context, blocks: Block[]) {
  const movements = blocks.filter(b => isMain(b.role)).flatMap(b => b.stations.flatMap(s => {
    const m = c.movements.get(s.id)!
    if (!m.complex || m.family) return [m]
    const parts = new Set(m.complex.map(step=>step.id))
    return [...parts].map(id=>c.movements.get(id)!)
  }))
  return movements.map(m => c.rules.coaching?.skills.find(skill => skill.id === m.family)
    ?? { id:m.family ?? m.id, name:m.name, priority:m.patterns, assistance:[], primers:[], cue:m.cue })
}

export function areasFor(c: Context, blocks: Block[], focus?: Movement) {
  const config = c.rules.coaching
  if (!config) return []
  const weekly = c.athlete.weeklyHoldSeconds ?? config.weeklyHoldSeconds
  const primary = focus?.range?.area ?? c.request.mobilityArea
  const skills = relevantSkills(c,blocks)
  const continuityDays = (area: Area) => {
    const log = c.analysis.mobility.get(area.id)
    return log?.primaryLast === undefined ? 0 : log.primaryDays.size / (1 + log.primaryLast / 7)
  }
  const last = config.areas.toSorted((a,b) => continuityDays(b)-continuityDays(a))[0]
  const score = (a: Area) => {
    const {log,emphasis} = rangeStatus(c.analysis,a.id,config.focusDays)
    // Keep an established focus until review. A full seven-day dose frees the
    // slot for a complementary area, unless the athlete explicitly chose it.
    const dose = log ? Math.min(log.left,log.right) : 0
    const continuity = a === last && !!log?.primaryDays.size && dose < weekly ? 5 : 0
    const relevance = skills.reduce((sum,skill,i) =>
      sum + a.patterns.filter(t => skill.priority.includes(t)).length / (1 + i), 0)
    const review = emphasis === 'focus' && dose < weekly ? 9 : emphasis === 'maintain' ? -9 : 0
    const previous = log ? Math.min(log.previousPeriod.left,log.previousPeriod.right) : 0
    const priorPractice = Math.min(1,previous/(weekly*config.focusDays/7))
    return Number(primary === a.id) * 100 + review + continuity + relevance
      - Math.min(2,dose / weekly)*3 - priorPractice*3
  }
  return config.areas.map(area=>({area,value:score(area)})).sort((a,b)=>b.value-a.value).map(x=>x.area)
}

export function warmupSeconds(c:Context,hasWork:boolean) {
  const g=c.rules.coaching
  if (!g) return 0
  const { minutes,warmupMinutes }=c.request
  return 60*(warmupMinutes ?? (!hasWork ? Math.min(g.easyWarmupMinutes,Math.max(3,Math.floor(minutes*.4)))
    : minutes<35 ? g.shortWarmupMinutes : g.warmupMinutes))
}

export function sessionTimes(c: Context, goal: Goal, previous?: Sheet, omitRange = false, layout?: Block[]) {
  const g = c.rules.coaching
  const legacy = { prep:0, mobility:0, budget:Math.min(c.seconds, Math.max(c.target,c.rules.policy.minMinutes*60)) }
  if (!g) return legacy
  const parts=layout ?? goal.slots
  const hasWork = parts.some(s => isMain(s.role))
  const onlyRange = !parts.some(s => isMain(s.role) || s.role === 'support')
  const pinned = (role: Role) => previous?.blocks.find(b => b.locked && b.role === role)
  const sequence = (role: Role) => {
    const slot = goal.slots.find(s => s.role === role)
    const explicit = c.formats.get(c.request.format)
    return slot && c.available.find(f => f.sequence && f.roles.includes(role) &&
      (!slot.formats.length || slot.formats.includes(f.id)) &&
      (!explicit?.roles.includes(role) || f.id === explicit.id))
  }
  const prep = pinned('prep')
  const mobility = pinned('mobility')
  const minutes = c.request.minutes
  const start = prep ? secondsIn(prep,c) : sequence('prep') ? warmupSeconds(c,hasWork) : 0
  // Only training work contracts on re-entry. Give preparation and a meaningful
  // mobility dose their own time before assigning optional assistance.
  const remaining = c.seconds - start
  const request = c.request.rangeMinutes ?? g.rangeMinutes
  const range = c.request.rangeMinutes ? request * 60 : onlyRange ? Math.min(35 * 60, remaining - 30)
    : !hasWork ? Math.min(30 * 60, Math.max(remaining - 1200, Math.floor(remaining * .6),Math.min(300,remaining-40)))
    : Math.min(request * 60, Math.max(0, remaining - (minutes < 30 ? 600 : 840)))
  const finish = mobility ? secondsIn(mobility,c) : !omitRange && sequence('mobility') && range >= 270 ? range : 0
  const protectedTime = start + finish
  const budget = hasWork ? Math.min(c.seconds, protectedTime + Math.round((c.seconds-protectedTime)*Math.min(1,c.dose.volume))) : c.seconds
  return { prep:start, mobility:finish, budget:Math.max(budget,legacy.budget) }
}

// For an existing timer, compare the dose of its training blocks separately
// from a longer closing flow. Adding holds in spare time cannot make an
// already acceptable working set too long.
export function clockBudget(c:Context,goal:Goal,sheet:Sheet) {
  const layout=sheet.customOrder ? sheet.blocks : undefined
  const nominal = sessionTimes(c,goal,sheet,false,layout).budget
  const last = sheet.blocks.at(-1)
  if (!last || !c.rules.coaching || c.formats.get(last.format)?.sequence!=='range') return nominal
  const training = sessionTimes(c,goal,undefined,true,layout).budget
  const cooldown = secondsIn(last,c)+(sheet.blocks.at(-2)?.transition??0)
  return Math.min(c.seconds,Math.max(nominal,training+cooldown))
}

// Resolve the bell of an actual working station, including the component
// movements of a complex. One trial can prepare several variants in one session.
function workingStations(c: Context, blocks: Block[]) {
  const main = blocks.filter(b=>isMain(b.role))
  const groups = main.map(block => block.stations.flatMap(s => {
    const parts = c.movements.get(s.id)?.complex
    return parts ? [s, ...parts.map(part=>({ id:part.id, kg:s.kg }))] : [s]
  }))
  return [...groups.map(group=>group[0]), ...groups.flatMap(group=>group.slice(1))].filter(Boolean)
}

export function rehearsalFor(c: Context, drill: Movement, blocks: Block[]) {
  const linked = workingStations(c,blocks).filter(s=>drill.rehearses?.includes(s.id))
    .sort((a,b)=>(a.kg??Infinity)-(b.kg??Infinity))[0]
  const main = linked && c.movements.get(linked.id)
  if (!main || !linked?.kg || !drill.bells || main.bells !== drill.bells) return { linked }
  const config = c.rules.coaching
  const factor = (drill.approach ? config?.approachLoad : undefined) ?? config?.rehearsalLoad ?? .7
  const limit = weightLimit(c.athlete,drill)
  const choices = bellsFor(c.athlete,drill).filter(kg => kg <= limit && kg < linked.kg!)
  const kg = choices.findLast(k => k <= linked.kg! * factor + 1e-8)
  return { linked, kg, factor }
}

type Trial = { move: Movement, kg?: number }

function trialsFor(c: Context, main: Block[], pool: Movement[], focus?: Movement) {
  const trials: Trial[] = []
  for (const target of workingStations(c,main)) {
    if (trials.some(d => d.move.rehearses?.includes(target.id))) continue
    const candidates = pool.filter(m => !m.approach && m.rehearses?.includes(target.id))
    const loaded = candidates.find(m => m.bells && rehearsalFor(c,m,main).kg)
    const preferred = candidates.find(m => m.id === focus?.id && (!m.bells || rehearsalFor(c,m,main).kg))
    const move = preferred ?? loaded ?? candidates.find(m => !m.bells)
    if (move) trials.unshift({ move, kg:rehearsalFor(c,move,main).kg })
    if (trials.length >= 2) break
  }
  return trials
}

// A second, smaller set can test a familiar opening lift. It only earns a
// place when there are two distinct sub-working weights of the right kind.
function approachFor(c: Context, blocks: Block[], pool: Movement[], trials: Trial[]): Trial | undefined {
  const opening = blocks.find(b=>isMain(b.role))
  const g = c.rules.coaching
  if (!opening || !g?.approachLoad || opening.role === 'conditioning' || c.dose.effort < (g.approachEffort ?? 6)) return
  const first = opening.stations[0]
  if (!first.kg || !referenceFor(c.athlete,c.analysis,c.movements.get(first.id)!).familiar) return
  const light = trials.find(t=>t.move.rehearses?.includes(first.id))
  if (!light?.kg) return
  for (const move of pool) {
    if (!move.approach || !move.bells || !move.rehearses?.includes(first.id)) continue
    const { kg } = rehearsalFor(c,move,blocks)
    if (kg && kg > light.kg) return { move, kg }
  }
}

// Realign trials after a different bell, substitution or partner adjustment.
// Preserve the shared phase clock, respect locks and never treat an unavailable
// lighter bell as an invitation to use the working load in preparation.
export function alignedTrial(c: Context, blocks: Block[], b: Block, index: number, preferLoaded: boolean): Station | undefined {
  const current = b.stations[index]
  const drill = c.movements.get(current.id)!
  const f = c.formats.get(b.format)!
  const group = b.stations.filter(s => {
    const move = c.movements.get(s.id)!
    return move.rehearses && !move.approach
  })
  const usable = c.usable.filter(m => m.rehearses && matches(m,b.role,f) &&
    (m.side === 'alternate') === (drill.side === 'alternate'))
  if (drill.approach) {
    const pool = usable.filter(m=>m.approach && !b.stations.some(s=>s!==current && s.id === m.id))
    const trials = group.map(s=>({move:c.movements.get(s.id)!,kg:s.kg}))
    const next = drill.bells || preferLoaded ? approachFor(c,blocks,pool,trials) : undefined
    const move = next?.move ?? pool.find(m=>!m.bells && rehearsalFor(c,m,blocks).linked)
    if (!move) return
    return { id:move.id, seconds:current.seconds, ...(current.passes ? {passes:current.passes} : {}),
      ...(next?.kg ? {kg:next.kg} : {}), ...(move.reps ? {reps:Math.min(move.reps,current.reps ?? Infinity)} : {}) }
  }
  // A general unloaded drill and a specific loaded drill may cover some of
  // the same movements. Sharing a possible target cannot invalidate both
  // when today's session uses two different exercises from that family.
  const pool = usable.filter(m => !m.approach && !group.some(s=>s !== current && s.id===m.id))
  const existing = rehearsalFor(c,drill,blocks)
  const available = pool.includes(drill)
  if (existing.linked && available && (!drill.bells || existing.kg) && (!preferLoaded || drill.bells)) {
    return drill.bells ? { ...current, kg:existing.kg } : current
  }
  const candidates = trialsFor(c,blocks,pool)
  const selected = candidates.find(({move}) => move.rehearses?.some(id=>drill.rehearses?.includes(id))) ??
    candidates.at(group.indexOf(current)-group.length) ?? candidates[0]
  if (!selected) return
  const { move, kg } = selected
  return { id:move.id, seconds:current.seconds, ...(current.passes ? {passes:current.passes} : {}),
    ...(kg ? {kg} : {}), ...(move.reps ? {reps:Math.min(move.reps,current.reps ?? Infinity)} : {}) }
}

export function refreshTrials(c: Context, sheet: Sheet, before?: Sheet) {
  for (const b of sheet.blocks) {
    if (b.locked || c.formats.get(b.format)?.sequence !== 'warmup') continue
    for (const [j,s] of b.stations.entries()) {
      const m = c.movements.get(s.id)!
      if (!m.rehearses) continue
      const prior = before && rehearsalFor(c,m,before.blocks)
      const next = alignedTrial(c,sheet.blocks,b,j,!!prior && !prior.linked?.kg)
      if (!next) continue
      // Preserve a deliberate reduction where it is still compatible.
      if (s.kg && next.kg && next.id===s.id && prior && prior.kg !== s.kg) next.kg = Math.min(next.kg,s.kg)
      b.stations[j] = next
    }
  }
  return sheet
}

type Flow = { c: Context, format: Format, seconds: number, transition: number, main: Block[], focus?: Movement,
  rank: (m: Movement) => number }
const best = (pool: Movement[], score: (m: Movement) => number) => {
  let selected: Movement | undefined
  let top = -Infinity
  for (const m of pool) {
    const n = score(m)
    if (n > top) { top = n; selected = m }
  }
  return selected
}

function createFlow(flow: Flow, rest: number) {
  const { c, format, transition, seconds } = flow
  const role = format.roles[0]
  const block: Block = { role, format:format.id, cycles:1, work:[...format.work], rest, transition, locked:false, stations:[] }
  const pool = c.usable.filter(m => matches(m,role,format))
  const used = new Set<string>()
  const time = () => block.stations.length ? secondsIn(block,c) : 0
  function include(m: Movement, duration: number, passes = 1, kg?: number) {
    if (used.has(m.id) || block.stations.length >= 18) return false
    const station: Station = { id:m.id, seconds:duration, ...(passes > 1 ? {passes} : {}),
      ...(format.sequence==='range' && separateHold(m) ? {separate:true} : {}),
      ...(kg ? {kg} : {}), ...(m.reps ? {reps:m.reps} : {}) }
    if (time() + stationSeconds(station,block,c) - (block.stations.length ? 0 : rest) > seconds) return false
    used.add(m.id)
    block.stations.push(station)
    return true
  }
  return { pool, used, time, include, block }
}

function warmup(flow: Flow): Block | undefined {
  const { c, main, seconds, rank, focus } = flow
  const g = c.rules.coaching!
  const rest = g.prepRest
  const { block, pool, used, time, include } = createFlow(flow,rest)
  const skills = relevantSkills(c,main)
  const targets = main.filter(b => isMain(b.role)).flatMap(b => b.stations)
  const range = skills.length ? undefined : areasFor(c,main,c.movements.get(c.request.focus))[0]
  const patterns = range?.patterns ?? skills.flatMap(s=>s.priority)
  const primers = skills.filter(skill => skill.primers.length).map(s => s.primers)
  const relevant = new Set(primers.flat())
  const needs = new Set(patterns)
  const measure = (m: Movement) => rank(m) + (focus?.id === m.id ? 100 : 0)
  const available = (kind: Movement['prepare']) => pool.filter(m => (m.prepare ?? 'move') === kind &&
    !used.has(m.id) && !targets.some(s=>s.id===m.id))
  const score = (m: Movement) => measure(m) + m.patterns.reduce((value,t) => value +
    (needs.has(t) ? 5 : 0) + (patterns.includes(t) ? 2 : 0), 0) / Math.sqrt(m.patterns.length)
  const choose = (m: Movement) => m.patterns.forEach(t => needs.delete(t))
  // A custom exercise can use separate timed sides. Budget the extra gap
  // within the step, rather than doubling it and losing the closing trial.
  const step = (m:Movement, span:number, passes=1, kg?:number) => {
    const seconds = m.side==='alternate' ? Math.floor((span-rest)/2) : span
    return seconds>=5 && include(m,seconds,passes,kg)
  }
  const easy = !targets.length
  const pulse = 10*Math.round(Math.min(Math.max(g.pulseSeconds,seconds/3),seconds*(easy ? .48 : .45))/10)
  const pulseCount = Math.min(available('pulse').length,pulse>=420?3:pulse>=180?2:1)
  if (!pulseCount) return
  for (let i=0; i<pulseCount; i++) {
    const m = best(available('pulse'), measure)!
    const part = Math.floor(pulse / pulseCount / 5)*5
    if (!step(m, i ? part : pulse - part*(pulseCount-1))) return
  }

  // Rehearse the secondary pattern first and finish with the opening lift.
  // Never borrow a two-bell weight from a single or treat a heavy minimum as light.
  const drills = trialsFor(c,main,pool,focus)
  const trial = seconds < 480 ? 40 : seconds < 600 ? 50 : 60
  const trials = seconds >= 18*60 ? 2 : 1
  const last = seconds >= (g.approachMinutes ?? g.warmupMinutes)*60 ? approachFor(c,main,pool,drills) : undefined
  const finalSeconds = 40
  const reserve = drills.length * (trial + rest) * trials + (last ? finalSeconds+rest : 0)
  const room = seconds - time() - reserve
  const count = clamp(Math.floor(room / (45 + rest)), easy ? 2 : 3, easy ? 5 : 7)
  const moves: Movement[] = [], specific: Movement[] = []
  const primeCount = Math.min(count-1,Math.max(Math.floor(count*.45),Math.min(3,primers.length)))
  // Reserve the rehearsed patterns first, then choose range work for what
  // is still missing. A second hinge cannot displace overhead preparation.
  const select = (kind:'prime'|'move', picked:Movement[], amount:number) => {
    for (let i=0; i<amount; ++i) {
      const choices = available(kind).filter(m=>!picked.includes(m))
      const direct = focus && choices.includes(focus) ? focus : undefined
      const wanted = primers.find(ids=>!specific.some(m=>ids.includes(m.id)) && choices.some(m=>ids.includes(m.id)))
      const explicit = kind === 'prime' && relevant.size
        ? choices.filter(m => wanted ? wanted.includes(m.id) : relevant.has(m.id)) : []
      const dedicated = choices.filter(m => range?.warmup?.includes(m.id))
      const aligned = choices.filter(m => m.patterns.some(t => patterns.includes(t)))
      // Give one relevant favourite per stage a place without displacing the
      // opening skill's primer or the reserved practice sets.
      const priority = kind === 'prime' && i === 0 && explicit.length ? explicit : aligned
      const preferred = (m: Movement) => c.athlete.preferred.includes(m.id)
      const favourites = picked.some(preferred) ? [] : priority.filter(preferred)
      const pool = [favourites, explicit, dedicated, aligned].find(group => group.length) ?? choices
      const m = direct ?? best(pool,candidate=>{
        const same = picked.some(other=>candidate.patterns.every(t=>other.patterns.includes(t)) ||
          other.patterns.every(t=>candidate.patterns.includes(t)))
        return score(candidate) - (same ? 7 : 0)
      })
      if (m) { picked.push(m); choose(m) }
    }
  }
  select('prime',specific,primeCount)
  select('move',moves,count-specific.length)
  // Keep the same equipment in hand across the two stages. Group floor
  // drills together when the change of stage is free.
  const shared = new Set(moves.flatMap(m => m.equipment).filter(item =>
    specific.some(m => m.equipment.includes(item))))
  const order = (m: Movement) => m.equipment.some(item=>shared.has(item)) ? 2 : Number(!!m.floor)
  const selection = [
    ...moves.sort((a,b)=>order(a)-order(b)),
    ...specific.sort((a,b)=>order(b)-order(a))
  ]
  if (selection.length < 2) return
  // For a longer session repeat controlled movements before extending any
  // single drill. Keep work windows on a readable ten-second grid.
  const intervals = clamp(Math.floor(room / (60+rest)),selection.length,selection.length*3)
  const interval = Math.max(15,Math.min(80,10*Math.floor((room/intervals-rest)/10)))
  let remaining = room - (interval+rest)*intervals
  for (const [i,m] of selection.entries()) {
    const passes = Math.floor(intervals/selection.length) + Number(i < intervals%selection.length)
    const extra = remaining >= 10*passes ? 10 : 0
    if (!step(m,interval+extra,passes)) return
    remaining -= extra*passes
  }
  for (const {move,kg} of drills) if (!step(move,trial,trials,kg)) return
  if (last && !step(last.move,finalSeconds,1,last.kg)) return
  // Fill the small discretisation gap with easy movement, never extra reps.
  const spare = seconds - time()
  const extra = block.stations.find(s=>!s.passes && c.movements.get(s.id)!.side!=='alternate') ?? block.stations[0]
  const factor = (c.movements.get(extra.id)!.side==='alternate' ? 2 : 1) * (extra.passes ?? 1)
  if (spare > 0) extra.seconds! += Math.min(Math.floor(spare/factor),600)
  return block
}

export function mobilityTarget(c: Context) {
  const g = c.rules.coaching!
  const visits = c.athlete.sessionsPerWeek ?? g.sessionsPerWeek
  const weekly = c.athlete.weeklyHoldSeconds ?? g.weeklyHoldSeconds
  const dose = clamp(weekly / visits, 60, 180)
  const passes = clamp(Math.ceil(dose / g.holdSeconds), 2, 3)
  return { visits, perSide: Math.max(30,round5(dose/passes)), passes, weekly }
}

function rangeWork(flow: Flow): Block | undefined {
  const { c, main, seconds, rank, focus } = flow
  const g = c.rules.coaching!
  const { pool, used, time, include, block } = createFlow(flow,g.rangeRest)
  const areas = areasFor(c,main,focus)
  const dose = mobilityTarget(c)
  const scored = (m: Movement) => rank(m) + (focus?.id === m.id ? 100 : 0)
  const canUse = (m: Movement) => !used.has(m.id) && !m.bells && !m.reps
  const prepare = best(pool.filter(m => canUse(m) && m.patterns.includes('aerobic')), scored)
  if (prepare && main.some(b => isMain(b.role)) && seconds >= 390) {
    // At two visits a unilateral hold can take six full minutes. Allow a
    // shorter walk before dropping part of the planned dose from both sides.
    const options = pool.filter(m=>canUse(m) && m.range?.area===areas[0].id)
    const hold = best(options.filter(m=>m.range?.mode==='hold'),scored)
    const control = best(options.filter(m=>m.range?.mode==='control'),scored)
    const cost = (m:Movement, perSide:number) =>
      perSide*(m.side==='both'?1:2)+g.rangeRest*(m.side==='alternate'||separateHold(m)?2:1)
    const required = hold && control ? cost(hold,dose.perSide)*dose.passes+
      cost(control,control.side==='switch'?25:45) : 0
    const walk = Math.min(150,round5(seconds*.22),Math.max(60,seconds-required))
    include(prepare,walk)
  }
  if (focus && !focus.range && !used.has(focus.id) && !include(focus,60)) return
  const topics: Area[] = []
  for (const area of areas) {
    const choices = pool.filter(m => canUse(m) && m.range?.area === area.id)
    const hold = best(choices.filter(m => m.range?.mode === 'hold'),scored)
    const control = best(choices.filter(m => m.range?.mode === 'control'),scored)
    if (!hold || !control) {
      if (!topics.length && (focus?.range?.area === area.id || c.request.mobilityArea === area.id)) return
      continue
    }
    const log = c.analysis.mobility.get(area.id)
    const remaining = dose.weekly - Math.min(log?.left ?? 0, log?.right ?? 0)
    if (remaining <= 0 && topics.length) continue
    const count = remaining > 0 && remaining < dose.passes*dose.perSide ? 2 : dose.passes
    let passes = count
    const sides = hold.side === 'both' ? 1 : 2
    const gap = g.rangeRest * (hold.side === 'alternate' || separateHold(hold) ? 2 : 1)
    const controlTime = control.side === 'switch' ? 50 : 45
    const controlCost = (control.side === 'alternate' ? 2 : 1)*(controlTime+g.rangeRest)
    const available = seconds - time() - controlCost
    const maxHold = () => Math.floor((available/passes-gap)/sides/5)*5
    if (maxHold() < 30) passes = 2
    const perSide = Math.min(dose.perSide,maxHold())
    if (perSide < 30) continue
    // Each pass finishes both sides. A switch within one interval needs twice
    // the requested hold, while two timed side windows each get the full dose.
    if (!include(hold,perSide*(hold.side === 'switch' && !separateHold(hold) ? 2 : 1),passes)) continue
    if (!include(control,controlTime)) return
    topics.push(area)
    if (seconds - time() < 210) break
  }
  if (!topics.length) return
  // Spend extra time on active control of the same ranges. Never inflate hold
  // times just to fill the clock or credit those drills as passive stretching.
  for (const area of topics) {
    const extra = best(pool.filter(m => canUse(m) && m.range?.area === area.id && m.range.mode === 'control'),scored)
    if (extra && seconds-time() >= 45+g.rangeRest) include(extra, Math.min(60,seconds-time()-g.rangeRest))
  }
  const active = block.stations.filter(s => c.movements.get(s.id)?.range?.mode === 'control')
  for (let n=0; n<3; n++) for (const station of active) {
    const len = (station.seconds! + block.rest) * (c.movements.get(station.id)!.side === 'alternate' ? 2 : 1)
    if (time() + len <= seconds) station.passes = (station.passes ?? 1) + 1
  }
  return block
}

export function guidedBlock(flow: Flow) {
  if (!flow.c.rules.coaching || !flow.format.sequence) return
  const result = flow.format.sequence === 'warmup' ? warmup(flow) : rangeWork(flow)
  if (flow.focus && !result?.stations.some(s => s.id === flow.focus?.id)) return
  return result
}

export function flowGroup(m: Movement, role: Role) {
  if (role === 'prep') {
    if (m.prepare === 'pulse') return 'Raise heart rate'
    if (m.prepare === 'prime') return 'Practise the pattern'
    if (m.approach) return 'Final check'
    if (m.prepare === 'practise') return 'Rehearse the lift'
    return 'Move through range'
  }
  if (m.range?.mode === 'hold') return 'Hold'
  if (m.range?.mode === 'control') return 'Active control'
  return 'Wind down'
}
