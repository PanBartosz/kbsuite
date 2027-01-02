import type { Block, Format, Request, Sheet, Station } from './model'
import { checkSheet, compile, secondsIn, sheetSeconds, type WodPlan } from './plan'
import { bellsFor, matches, openClock, weightLimit } from './profile'
import { alternatives, clamp, frequency, minimumPace, prescribe, restFor, separateHold, stationSide, targetReps, type Context } from './prescribe'
import { generate, suggestBlock } from './generate'
import { guidedBlock, refreshTrials, sessionTimes, isMain, warmupSeconds } from './sequences'
import { doseIssue, respectsDose } from './coaching'

export const clone = <T>(item: T): T => JSON.parse(JSON.stringify(item))

export function swap(c: Context, block: Block, index: number, id: string): Block {
  const match = alternatives(c, block, index).find(m => m.id === id)
  if (!match) throw new Error('Choose a compatible movement for this station.')
  const format = c.formats.get(block.format)!
  const replacement = prescribe(c, match, format)
  if (format.sequence) {
    const old = block.stations[index]
    const source = c.movements.get(old.id)!
    if (format.sequence==='range' && separateHold(match) && stationSide(source,old)!=='switch') replacement.separate=true
    const ratio = (stationSide(match,replacement) === 'switch' ? 2 : 1) / (stationSide(source,old) === 'switch' ? 2 : 1)
    replacement.seconds = old.seconds
    if (format.sequence === 'range' && source.range?.mode === 'hold' && ratio !== 1) {
      // Preserve the time per side. The picker previews any change to the clock.
      replacement.seconds = Math.ceil(old.seconds! * ratio)
      if (replacement.seconds < 5 || replacement.seconds > 1800) throw new Error('Adjust the hold duration before this swap.')
    }
    if (old.passes) replacement.passes = old.passes
  }
  return { ...block, stations: block.stations.map((s, i) => index === i ? replacement : s) }
}

function flowBlock(c: Context, f: Format, current: Sheet, transition: number, seconds?: number, keep?: Block) {
  const cfg = c.rules.coaching
  if (!f.sequence || !cfg) return
  const minutes = f.sequence === 'warmup' ? c.request.warmupMinutes ?? cfg.warmupMinutes :
    c.request.rangeMinutes ?? cfg.rangeMinutes
  const previous = new Set(keep?.stations.map(s=>s.id))
  const focus = c.movements.get(c.request.focus)
  return guidedBlock({ c,format:f,main:current.blocks,transition,
    focus:focus?.roles.includes(f.roles[0]) && previous.has(focus.id) ? focus : undefined,
    seconds:seconds ?? minutes*60,rank:m=>frequency(c,m)*.42+Number(previous.has(m.id)) })
}

export function changeFormat(c: Context, block: Block, f: Format, current?: Sheet): Block {
  if (!f.roles.includes(block.role) || !c.available.some(x => x.id === f.id)) throw new Error('Unavailable format.')
  if (f.sequence) {
    const next = current && flowBlock(c,f,current,block.transition)
    if (!next) throw new Error('This guided flow needs compatible preparation or mobility exercises.')
    return { ...next,locked:block.locked }
  }
  const options = c.usable.filter(m => matches(m, block.role, f))
  const selected = block.stations.flatMap(s => options.filter(m => m.id === s.id))
  const pool = [...selected, ...options.filter(m => !selected.includes(m))]
  if (pool.length < f.stations) throw new Error('Too few compatible movements for that format.')
  const stations = pool.slice(0, f.stations).map(m => {
    const next = prescribe(c, m, f)
    const current = block.stations.find(s => s.id === m.id)
    return current ? { ...next, kg: current.kg } : next
  })
  const newBlock = { ...block, stations, format: f.id, repWave: f.repWave?.slice(), work: [...f.work], rest: restFor(c, f), cycles: f.min }
  const time = secondsIn(block, c)
  for (let n = f.min; n <= f.max; ++n) {
    const option = { ...newBlock, cycles: n }
    if (Math.abs(time - secondsIn(option, c)) < Math.abs(time - secondsIn(newBlock, c))) newBlock.cycles = n
  }
  return newBlock
}

// A shared clock stays intact even if the recipient has a different progression,
// readiness, working weights or inventory. Unavailable lifts need a manual swap.
export function ownLoads(c: Context, sheet: Sheet): Sheet {
  const copy = clone(sheet)
  for (const b of copy.blocks) {
    if (b.locked) continue
    const f = c.formats.get(b.format)!
    if (f.sequence) continue
    for (const station of b.stations) {
      const m = c.usable.find(m => m.id === station.id)
      const kg = m ? prescribe(c, m, f).kg : undefined
      if (kg) station.kg = kg
      else delete station.kg
    }
  }
  return checkSheet(refreshTrials(c,copy), c.rules)
}

function scaleTargets(c: Context, base: Context, block: Block) {
  const load = c.dose.load / base.dose.load
  const pace = c.dose.pace / base.dose.pace
  const f = c.formats.get(block.format)!
  for (const s of block.stations) {
    const m = c.movements.get(s.id)!
    const initial = prescribe(base,m,f)
    const scaled = prescribe(c,m,f)
    // Scale untouched targets from their reference once. An edited target
    // remains the user's starting point, including an intentionally open kg.
    if (load !== 1 && s.kg && s.kg === initial.kg) {
      if (scaled.kg) s.kg = scaled.kg
      else delete s.kg
    } else if (load !== 1 && s.kg) {
      const limit = weightLimit(c.athlete, m)
      const ceiling = Math.min(s.kg * load, limit ?? Infinity, c.analysis.evidence.get(m.id)?.loweredKg ?? Infinity)
      const value = bellsFor(c.athlete, m).filter(kg => kg <= ceiling + 1e-8).at(-1)
      if (value) s.kg = value
      else delete s.kg
    }
    if (s.reps && pace !== 1) s.reps = s.reps === initial.reps && scaled.reps ?
      scaled.reps : Math.min(200, targetReps(s.reps * pace, m.side === 'switch'))
    if (s.rpm && pace !== 1) {
      const rate = s.rpm === initial.rpm && scaled.rpm ? scaled.rpm : clamp(Math.round(s.rpm * pace), 1, 100)
      const floor = minimumPace(m,f,block.work)
      if (rate+1e-8 < floor && s.rpm+1e-8 < floor) throw new Error('Allow more time for balanced reps before scaling this set.')
      s.rpm = Math.max(rate,floor)
    }
  }
}

export class ExtraTimeNeeded extends Error {
  constructor(public readonly minutes: number) {
    super('Another complete cycle needs more time. The current session is unchanged.')
  }
}

// Start at the edited sheet, not a fresh prescription. Work can grow only by complete
// cycles (including both sides) within the time budget. Added rest is never stolen back.
export function scaleSheet(c: Context, sheet: Sheet, base: Context, keepClock = false): Sheet {
  const copy = clone(sheet)
  copy.effort = c.dose.effort
  const ratio = c.dose.volume / base.dose.volume
  const candidates = copy.blocks.filter(b => !b.locked)
  if (!candidates.length) throw new Error('Unlock a block before scaling.')
  const goal = c.rules.goals.find(g => g.id === sheet.goal)!
  const layout=sheet.customOrder ? sheet.blocks : undefined
  const limit = sessionTimes(c,goal,sheet,false,layout).budget
  const flexible: Block[] = []
  let extended: number | undefined
  for (const b of candidates) {
    const f = c.formats.get(b.format)!
    if (!c.available.some(x => x.id === f.id) || b.stations.some(s => !c.usable.some(m => m.id === s.id))) {
      throw new Error('A block exceeds this readiness or equipment setting. Swap it or rebuild the session.')
    }
    if (f.sequence) continue
    scaleTargets(c, base, b)
    if (keepClock) continue
    if (openClock(f)) {
      if (ratio < 1 && f.style === 'task') b.cycles = Math.max(1, Math.round(b.cycles * ratio))
      continue
    }
    if (c.dose.rest !== base.dose.rest && b.rest) {
      const step = c.rules.policy.transitionStep
      const rest = Math.round(b.rest * c.dose.rest / base.dose.rest / step) * step
      b.rest = clamp(rest, c.dose.rest > base.dose.rest ? b.rest : 1, 900)
    }
    if (ratio < 1) b.cycles = Math.max(1, Math.round(b.cycles * ratio))
    flexible.push(b)
  }
  if (!keepClock && ratio > 1) {
    const main = (b: Block) => !['prep','mobility'].includes(b.role)
    const hasWork = copy.blocks.some(main)
    const canAdd = (b: Block) => respectsDose(c,{ ...b, cycles:b.cycles + 1 },copy.blocks.filter(other=>other!==b))
    const options = flexible.filter(b => (!hasWork || main(b)) && canAdd(b)).map(b => {
      const cost = secondsIn({ ...b, cycles:b.cycles + 1 }, c) - secondsIn(b, c)
      return { b, cost, ideal: b.cycles * ratio, max: c.formats.get(b.format)!.max }
    })
    const minimumCost = Math.min(...options.filter(x => x.b.cycles < x.max).map(x => x.cost))
    let minutes = c.request.minutes
    while (Number.isFinite(minimumCost) && minutes <= c.rules.policy.maxMinutes &&
      sessionTimes({ ...c, request:{...c.request,minutes}, seconds:minutes*60, target:Math.round(minutes*60*c.dose.volume) },goal,sheet,false,layout).budget
        < sheetSeconds(copy,c) + minimumCost) minutes++
    if (minutes > c.request.minutes && minutes <= c.rules.policy.maxMinutes) extended = minutes
    let remaining = limit - sheetSeconds(copy,c)
    let added = 0
    // Prefer the largest fractional deficit. Avoid adding many cycles to a tiny block
    // just because another, longer one did not fit.
    while (remaining > 0) {
      const best = options.filter(x => x.cost <= remaining && x.b.cycles < x.max && canAdd(x.b)
        && x.ideal - x.b.cycles >= (added ? 0.5 : 0.0001))
        .sort((a,b) => (b.ideal - b.b.cycles) - (a.ideal - a.b.cycles))[0]
      if (!best) break
      remaining -= best.cost
      best.b.cycles++
      added++
    }
  }
  if (!keepClock && ratio <= 1) {
    while (sheetSeconds(copy, c) > limit) {
      const shrinkable = flexible.filter(b => b.cycles > 1)
      const longest = shrinkable.sort((a,b) => secondsIn(b, c) - secondsIn(a, c))[0]
      if (!longest) break
      longest.cycles--
    }
  }
  if (!keepClock && sheetSeconds(copy, c) > c.seconds) {
    // Manual edits may already exceed the limit before adding a cycle.
    if (extended) throw new ExtraTimeNeeded(extended)
    throw new Error('This scale exceeds the time limit. Unlock a block or allow more time.')
  }
  refreshTrials(c,copy,sheet)
  if (JSON.stringify(sheet.blocks) === JSON.stringify(copy.blocks)) {
    if (keepClock) throw new Error('These targets already match this scale. Uncheck Keep timer to change the number of cycles.')
    if (extended) throw new ExtraTimeNeeded(extended)
    if (ratio > 1) throw new Error('No extra cycle fits. Raise the time limit or unlock another block.')
    throw new Error('This scale cannot reduce the available loads or reps any further. Edit a target manually.')
  }
  return checkSheet(copy, c.rules)
}

// Insert relative to the selected goal without sorting existing manual edits.
// In particular, keep the final range work after a newly added training block.
export function insertionIndex(c:Context,role:Block['role'],sheet:Sheet) {
  const slots=c.rules.goals.find(g=>g.id===sheet.goal)?.slots ?? []
  const order:Block['role'][]=['prep','sport','strength','conditioning','support','mobility']
  const position=slots.findIndex(s=>s.role===role)
  const next=sheet.blocks.findIndex(b=>{
    const other=slots.findIndex(s=>s.role===b.role)
    if (position>=0 && other>=0) return position<other
    return order.indexOf(role)<order.indexOf(b.role)
  })
  return next<0 ? sheet.blocks.length : next
}

export function newBlock(c: Context, role: Block['role'], current: Sheet, index=insertionIndex(c,role,current)) {
  const others = new Set(current.blocks.flatMap(b => b.stations.map(s => s.id)))
  const formats = c.available.filter(f => f.roles.includes(role))
  const guided = formats.find(f=>f.sequence)
  const slots=c.rules.goals.find(g=>g.id===current.goal)?.slots.filter(s=>s.role===role) ?? []
  const count=current.blocks.filter(b=>b.role===role).length
  const slot=slots[count] ?? slots.at(-1)
  const gap = slot?.transition ?? c.rules.goals.flatMap(g=>g.slots).find(s=>s.role===role)?.transition ?? 0
  if (guided && c.rules.coaching) {
    const next = flowBlock(c,guided,current,gap)
    if (next) return next
    throw new Error('No matching exercises for this guided block. Review your filters.')
  }
  const suggested=suggestBlock(c,current,slot ?? {
    role,transition:gap,optional:false,share:1,demand:3,patterns:[],formats:[]
  },index)
  if (suggested) return suggested
  // An explicit edit is still possible when the only exercise is already
  // in use or the stage ceiling has been reached. The editor flags excess.
  for (const f of formats.filter(f=>!f.sequence)) {
    const compatible = c.usable.filter(m => matches(m, role, f))
      .sort((a,b) => Number(others.has(a.id)) - Number(others.has(b.id)))
    if (compatible.length >= f.stations) {
      const transition = gap
      return { role, format: f.id, repWave: f.repWave?.slice(), cycles: f.min, work: [...f.work], rest: restFor(c, f), transition,
        stations: compatible.slice(0,f.stations).map(m => prescribe(c, m, f)), locked: false }
    }
  }
  throw new Error('No matching format and equipment for that block.')
}

// If the main session used up today's time, offer an explicit extension
// or a second editable session. Neither proposal writes a calendar entry.
export function mobilityOptions(c:Context, sheet:Sheet) {
  const guide=c.rules.coaching
  if (!guide || sheet.blocks.some(b=>b.role==='mobility') || !sheet.blocks.some(b=>isMain(b.role))) return
  const goal=c.rules.goals.find(g=>g.id===sheet.goal)
  const slot=goal?.slots.at(-1)
  if (slot?.role!=='mobility' || !slot.optional) return
  const format=c.available.find(f=>f.sequence==='range' && (!slot.formats.length || slot.formats.includes(f.id)))
  if (!format) return
  const range=flowBlock(c,format,sheet,slot.transition)
  if (!range) return
  const target=range.stations.map(s=>c.movements.get(s.id)!.range).find(r=>r?.mode==='hold')
  const area=guide.areas.find(a=>a.id===target?.area)
  if (!area) return
  const extended={...sheet,blocks:[...sheet.blocks,range]}
  const total=sheetSeconds(extended,c)
  const minutes=Math.max(c.request.minutes,Math.ceil(total/60))
  const together=sheet.blocks.length<12 && minutes<=c.rules.policy.maxMinutes ?
    { sheet:extended, request:{...c.request,minutes} } : undefined
  const separate=c.rules.goals.find(g=>g.slots.length===2 && g.slots[0].role==='prep' && g.slots[1].role==='mobility')
  let practice:Request|undefined
  if (separate) {
    const prep=c.request.warmupMinutes??guide.easyWarmupMinutes
    const rangeMinutes=c.request.rangeMinutes??guide.rangeMinutes
    const breakTime=separate.slots[0].transition+c.rules.policy.countdown
    const length=Math.max(c.rules.policy.minMinutes,prep+rangeMinutes+Math.ceil(breakTime/60))
    if (length<=c.rules.policy.maxMinutes) practice={
      ...c.request,goal:separate.id,format:'',focus:'',minutes:length,rangeMinutes,mobilityArea:area.id
    }
  }
  return {area, total, together, practice}
}

// A change of mobility focus should not surprise the athlete with another
// main lift. Fit the requested flow around the existing work whenever possible.
export function refitFlow(c: Context, prior: Sheet, role:'prep'|'mobility') {
  const block = prior.blocks.find(b=>b.role===role)
  if (block?.locked) throw new Error('Unlock that block to change its settings.')
  const goal = c.rules.goals.find(g=>g.id===prior.goal)!
  const times = sessionTimes(c,goal,prior,false,prior.customOrder ? prior.blocks : undefined)
  let seconds = role==='prep' ? times.prep : times.mobility
  if (role==='mobility' && c.rules.coaching && !c.request.rangeMinutes && prior.blocks.some(b=>isMain(b.role))) {
    // Reuse the spare time allocated after generation when changing areas.
    const extra = block ? secondsIn(block,c) : -(prior.blocks.at(-1)?.transition ?? 0)
    const room = c.seconds-sheetSeconds(prior,c)+extra
    seconds = room>=270 ? Math.min(c.rules.coaching.rangeMinutes*60,room) : 0
  }
  if (!seconds) throw new Error('Allow more time for this block, or set its minutes explicitly.')
  const slot = goal.slots.find(s=>s.role===role)
  const format = c.available.find(f=>f.roles.includes(role) && f.sequence &&
    (!slot?.formats.length || slot.formats.includes(f.id)))
  if (!format || !slot) throw new Error('Choose a training goal with this guided block.')
  const updated = flowBlock(c,format,prior,block?.transition ?? slot.transition,seconds,block)
  if (!updated) throw new Error('Cannot fit these steps. Check your selected exercise, filters and time for this block.')
  const copy = { ...prior, blocks:[...prior.blocks] }
  if (block) copy.blocks[prior.blocks.indexOf(block)] = updated
  else if (role==='prep') copy.blocks.unshift(updated)
  else copy.blocks.push(updated)
  if (role==='mobility' && !prior.blocks.some(b=>isMain(b.role))) {
    // When mobility is the session's purpose, its warm-up follows the new
    // area. A loaded day keeps the preparation for its primary exercise.
    const prep = copy.blocks.find(b=>b.role==='prep' && !b.locked)
    const f = prep && c.formats.get(prep.format)
    if (prep && f?.sequence==='warmup') {
      const match = flowBlock(c,f,copy,prep.transition,secondsIn(prep,c),prep)
      if (match) copy.blocks[copy.blocks.indexOf(prep)] = match
    }
  }
  // An explicit edit spends idle time, without adding training work or
  // reshuffling the whole WOD to satisfy a smaller automatic volume budget.
  const excess = sheetSeconds(copy,c) - Math.max(c.seconds,sheetSeconds(prior,c))
  if (excess > 0) throw new Error(`This change needs ${Math.ceil(excess/60)} more min. Shorten a block or raise the time limit. Your session is unchanged.`)
  return checkSheet(copy,c.rules)
}

function updateOrder(c:Context,prior:Sheet,next:Sheet) {
  const relevant=(b:Block)=>isMain(b.role) || b.role==='support'
  const sequence=(s:Sheet)=>s.blocks.filter(relevant).map(b=>b.role)
  const actual=sequence(next)
  if (actual.join('/')===sequence(prior).join('/')) return next
  const goal=c.rules.goals.find(g=>g.id===next.goal)!
  let index=0
  const matches=goal.slots.filter(s=>isMain(s.role) || s.role==='support').every(slot=>{
    if (slot.role!==actual[index]) return slot.optional
    index++
    return true
  }) && index===actual.length
  const result={...next}
  if (matches) delete result.customOrder
  else result.customOrder=true
  return result
}

// Only dependent, unlocked flows follow a change of lift. Editing the name,
// reps, timing or an individual preparation step leaves the rest intact.
export function followMain(c: Context, prior: Sheet, next: Sheet, keepClock = false) {
  next=updateOrder(c,prior,next)
  const working = (s: Sheet) => s.blocks.filter(b=>isMain(b.role)).flatMap(b=>b.stations)
  const before = working(prior)
  const after = working(next)
  const moved = before.length !== after.length || before.some((s,i)=>s.id !== after[i]?.id)
  const reloaded = moved || before.some((s,i)=>s.kg !== after[i]?.kg)
  if (!reloaded) return next
  const copy = clone(next)
  const unchanged = before.length === after.length && before.every((s,i) => {
    const m = c.movements.get(s.id)!
    const n = c.movements.get(after[i].id)!
    return m.id === n.id || !!m.family && m.family === n.family
  })
  if (!moved || unchanged || keepClock) return refreshTrials(c,copy,prior)
  for (const [i,b] of copy.blocks.entries()) {
    const f = c.formats.get(b.format)!
    if (b.locked || !f.sequence || f.sequence === 'range' && c.request.mobilityArea) continue
    // A mobility-only timer may have a short introduction. On adding the
    // first main lift, bring an automatic warm-up up to the training dose.
    // A locked block, an explicit duration and a shared clock take priority.
    const time=secondsIn(b,c)
    const startWork=f.sequence==='warmup' && !before.length && after.length>0 && !c.request.warmupMinutes
    const duration=startWork ? Math.max(time,warmupSeconds(c,true)) : time
    let transition=b.transition
    if (startWork) {
      const source=c.rules.goals.find(g=>g.id===prior.goal)?.slots.find(slot=>slot.role==='prep')
      const training=c.rules.goals.find(g=>g.slots.some(slot=>isMain(slot.role)))?.slots.find(slot=>slot.role==='prep')
      if (source?.transition===transition && training) transition=Math.max(transition,training.transition)
    }
    const fresh = flowBlock(c,f,copy,transition,duration)
    if (fresh) {
      // Keep the advertised block duration when the same timer can accommodate it.
      const extra = duration - secondsIn(fresh,c)
      const release = fresh.stations.find(s=>!s.passes && c.movements.get(s.id)?.patterns.includes('aerobic'))
      if (release && extra > 0 && extra <= 60) release.seconds! += extra
      copy.blocks[i] = fresh
    }
  }
  return refreshTrials(c,copy,prior)
}

// The preview and the Add action use the same draft, including any change
// in the duration of preparation, transitions or a dependent mobility flow.
export function previewAddition(c:Context,original:Sheet,role:Block['role'],keepClock=false) {
  const index=insertionIndex(c,role,original)
  const copy=clone(original)
  copy.blocks.splice(index,0,newBlock(c,role,copy,index))
  const sheet=followMain(c,original,copy,keepClock)
  const seconds=sheetSeconds(sheet,c)
  const issue=doseIssue(c,sheet.blocks[index],sheet.blocks.slice(0,index))
  const prep=(s:Sheet)=>s.blocks.filter(b=>b.role==='prep').reduce((n,b)=>n+secondsIn(b,c),0)
  return {sheet,index,seconds,issue,added:seconds-sheetSeconds(original,c),warmup:prep(sheet)-prep(original)}
}

export function reroll(c: Context, sheet: Sheet, index: number, keepClock = false) {
  const fixed = sheet.blocks.map((b, i) => ({ ...b, locked: i !== index }))
  const current = sheet.blocks[index]
  // A temporary recipe preserves manually reordered and added blocks.
  const goal = c.rules.goals.find(g => g.id === sheet.goal)!
  const slots = fixed.map(b => ({
    role: b.role, transition: b.transition, optional: false, share: secondsIn(b, c),
    demand: 3, formats: [] as string[], patterns: [] as string[]
  }))
  const temp = { ...goal, slots }
  const sub = { ...c, target: Math.max(c.target, sheetSeconds(sheet, c)), rules: { ...c.rules, goals: [temp] },
    request: { ...c.request, goal: goal.id, focus: '', format: '' } }
  const option = generate(sub, { ...sheet, blocks: fixed })
  const next = { ...sheet, blocks:sheet.blocks.map((b,i) => i === index ?
    { ...option.blocks[i], transition: current.transition, locked: current.locked } : b) }
  return followMain(c,sheet,next,keepClock)
}

// Reopen the actual YAML, including any kg changed in the planner. Reject shapes that would
// silently discard hand-edited timing, sides or targets when represented as a single station.
export function reopen(plan: WodPlan, c: Context): Sheet {
  const incompatible = () => new Error('This plan has custom phases. Keep editing it in the planner YAML editor.')
  if (plan.wod?.version !== 1 || !Array.isArray(plan.rounds)) throw incompatible()
  const blocks = plan.rounds.map(round => {
    const f = c.formats.get(round.formatId)
    if (!f || !Array.isArray(round.sets) || !round.sets.length) throw incompatible()
    const first = round.sets[0]
    const open = openClock(f)
    const flat = open ? first.tasks : round.sets
    if (!flat?.length) throw incompatible()
    const work: number[] = open ? [first.workSeconds] : f.sequence ? [...f.work] : []
    const stations = new Map<string, Station>()
    const rest = round.restAfterSeconds ?? 0
    for (const [i, task] of flat.entries()) {
      const id = task.movementId
      const m = id && c.movements.get(id)
      if (!id || !m || task.bells !== m.bells) throw incompatible()
      const s: Station = { id, ...(task.weight && m.bells ? { kg: +(task.weight / m.bells).toFixed(3) } : {}) }
      const set = round.sets[i]
      if (!open) {
        if (set.repCounterMode !== m.counter || (set.restSeconds ?? 0) !== (i < flat.length - 1 ? rest : 0)) throw incompatible()
        if (!f.sequence && task.movementId === first.movementId && task.side === first.side) work.push(set.workSeconds)
      }
      const before = stations.get(id)
      if (before && before.kg !== s.kg) throw incompatible()
      if (f.sequence) {
        if (f.sequence==='range' && separateHold(m) && (task.side==='left' || task.side==='right')) s.separate=true
        s.seconds = set.workSeconds
        if (before && before.seconds !== s.seconds) throw incompatible()
        if (before) {
          const count = (before.passes ?? 1) + Number(stationSide(m,s) !== 'alternate' || task.side === plan.wod.firstSide)
          if (count > 1) s.passes = count
        }
      }
      if (f.style === 'pace') {
        if (!set.targetRpm) throw incompatible()
        s.rpm = set.requestedRpm ?? set.targetRpm
      } else if (m.complex && !open) {
        if (!set.targetRounds || before && before.reps !== set.targetRounds) throw incompatible()
        s.reps = set.targetRounds
      } else if (task.plannedReps) {
        if (!round.repWave && before && before.reps !== task.plannedReps) throw incompatible()
        s.reps = Math.max(before?.reps ?? 0, task.plannedReps)
      }
      stations.set(id, s)
    }
    return {
      ...(round.repWave ? {repWave:round.repWave} : {}),
      role: round.role, format: f.id, work, rest, transition: round.transitionAfterSeconds ?? 0,
      cycles: open ? first.targetRounds ?? 1 : round.repetitions ?? 1,
      stations: [...stations.values()], locked: false
    }
  })
  const goal=c.rules.goals.find(g=>g.id===plan.wod.goal)
  const sheet = checkSheet({ title: plan.title, countdown: plan.preStartSeconds ?? 0, firstSide: plan.wod.firstSide,
    goal: plan.wod.goal, effort: plan.wod.effort, blocks,
    ...(plan.description!==goal?.intent ? {customOrder:true} : {}) }, c.rules)
  const consistent = (a: unknown, b: unknown): boolean => {
    if (a === b) return true
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    return [...keys].every(k => consistent(Reflect.get(a,k), Reflect.get(b,k)))
  }
  if (!consistent(compile(sheet, c.rules), plan)) throw incompatible()
  return sheet
}
