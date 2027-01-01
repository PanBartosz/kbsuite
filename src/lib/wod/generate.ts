import type { Block, Format, Goal, Movement, Role, Sheet, Slot } from './model'
import { bellsFor, matches, weightLimit } from './profile'
import { checkSheet, secondsIn, sheetSeconds, titleFor, sessionIntent } from './plan'
import { clamp, frequency, patternsIn, prescribe, referenceFor, restFor, roles, type Context } from './prescribe'
import { guidedBlock, isMain, sessionTimes } from './sequences'
import { formatValue, practicePenalty, recoveryMinimum, respectsDose, selectionValue } from './coaching'

// Reproducible tie-breaking for one date and variation. No stateful RNG during the search.
function noise(seed: string) {
  let n = 2166136261
  for (let i = 0; i < seed.length; ++i) n = Math.imul(n ^ seed.charCodeAt(i), 16777619)
  n ^= n >>> 16
  n = Math.imul(n, 0x7feb352d)
  n ^= n >>> 15
  n = Math.imul(n, 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

type Part = { index: number, block: Block }
type Path = { parts: Part[], score: number, seconds: number, share: number }
type Solution = { sheet: Sheet, score: number }
type Choice = { format: Format, selected: Movement[], score: number }
type Series = { blocks: Block[], score: number }
const leading = (slot: Slot) => !['prep','mobility'].includes(slot.role)
export const acceptsFormat = (slot: Slot, f: Format) => f.roles.includes(slot.role)
  && (!slot.formats.length || slot.formats.includes(f.id)) && f.demand <= slot.demand
export const acceptsPattern = (slot: Slot, m: Movement) => !slot.patterns.length || m.patterns.some(p => slot.patterns.includes(p))
const affinity = (m: Movement, patterns: Set<string>) => m.patterns.filter(t => patterns.has(t)).length / m.patterns.length

// A popular lift with no feasible dose must not hide another viable lift
// in the same format. Check the shortest candidate once per search, before
// ranking alternatives. Session-wide caps are still checked on the full path.
function candidateCosts(c:Context) {
  const costs = new Map<string,number>()
  return (slot:Slot, format:Format, m:Movement) => {
    const key = slot.role+'/'+format.id+'/'+m.id
    const cached = costs.get(key)
    if (cached!==undefined) return cached
    const prior = c.analysis.evidence.get(m.id)?.practice
    let cost = 0
    if (m.bells || prior || slot.role==='sport') {
      const minimum = blocksFor(c,slot,{format,selected:[m],score:0},true)[0]
      if (!minimum || !respectsDose(c,minimum,[])) cost = Infinity
      // An unknown starting load stays open. A known ceiling below the
      // smallest bell is a stronger reason to prefer a different exercise.
      else if (m.bells && !minimum.stations[0].kg && referenceFor(c.athlete,c.analysis,m).kg) {
        cost = Math.max(1,c.rules.policy.coverage*4)
      }
    }
    costs.set(key,cost)
    return cost
  }
}

function options(c: Context, slot: Slot, seed: string, previous: Block[], prior: Block | undefined,
  focus: string, format: string, strengthDay: boolean, baseScore: Map<string, number>, cost:ReturnType<typeof candidateCosts>) {
  const p = c.rules.policy
  const used = new Set(previous.flatMap(b => b.stations.map(s => s.id)))
  const patterns = patternsIn(c, previous.filter(b => b.role !== 'prep' && b.role !== 'mobility'))
  const recentlyUsed = new Set(prior?.stations.map(s => s.id))
  const candidates = c.usable.filter(m => m.roles.includes(slot.role) && m.demand <= slot.demand &&
    acceptsPattern(slot, m) && !used.has(m.id))
  const movementRank = new Map(candidates.map(m => {
    const fit = affinity(m, patterns)
    const accessory = slot.role === 'support' || slot.role === 'conditioning'
    const roleFit = leading(slot) ? -p.overlap * fit
      - (accessory ? p.accessoryOverlap * fit : 0) : p.specificity * fit
    const focused = m.id === focus
    const specific = slot.role === 'sport' ? p.sportSpecificity * (m.specificity ?? 0.5) : 0
    const score = baseScore.get(m.id)! * (leading(slot) ? 1 : 0.55) + roleFit + specific + (focused ? 100 : 0)
      + selectionValue(c,m,slot.role,previous)
      - (strengthDay && slot.role==='sport' && m.patterns.includes('press') ? 6 : 0)
      - (recentlyUsed.has(m.id) ? p.novelty : 0)
    return [m.id, score]
  }))
  const choices: Choice[] = []
  for (const f of c.available) {
    if (f.sequence || (format && f.id !== format) || !acceptsFormat(slot, f)) continue
    const feasible = candidates.filter(m => matches(m,slot.role,f) && Number.isFinite(cost(slot,f,m)))
    if (feasible.length < f.stations || (focus && !feasible.some(m => m.id === focus))) continue
    // A profile preference cannot outweigh a known load ceiling. Leave a
    // weight open only for a deliberate focus or if no complete set fits.
    const compatible = feasible.filter(m => m.id===focus || !cost(slot,f,m))
    const pool = compatible.length>=f.stations ? compatible : feasible
    const shortlist = pool.slice()
    const value = (m:Movement)=>movementRank.get(m.id)! - cost(slot,f,m)
    const selected: Movement[] = []
    const group = new Set<string>()
    let sum = 0
    while (selected.length < f.stations) {
      let best = -Infinity, pick = -1
      for (let i = 0; i < pool.length; i++) {
        const m = pool[i]
        const duplicate = selected.some(s => s.family && m.family === s.family ||
          m.patterns.every(tag => s.patterns.includes(tag)) && s.patterns.length === m.patterns.length)
        const rank = value(m) + p.novelty * noise(seed + f.id + '/' + m.id)
          - 2 * p.overlap * affinity(m, group) - Number(duplicate) * 8
        if (rank > best) { best = rank; pick = i }
      }
      const m = pool.splice(pick, 1)[0]
      sum += best - (m.id === focus ? 100 : 0)
      m.patterns.forEach(t => group.add(t))
      selected.push(m)
    }
    const repeats = (c.analysis.formats.get(f.id) ?? 0) + Number(prior?.format === f.id)
      + Number(previous.some(b => b.format === f.id))
    const score = sum / selected.length + p.novelty * noise(seed + '/' + f.id) + formatValue(c,f,slot.role,selected)
      - repeats * p.repeatFormat
    choices.push({ format: f, selected, score })
    // An alternating station costs two intervals. Retain one shorter option,
    // otherwise a desirable exercise can make an entire feasible goal disappear.
    if (!f.perArm && selected.some(m => m.side === 'alternate' && m.id !== focus)) {
      const ranked = shortlist.filter(m => m.side !== 'alternate' || m.id === focus).sort((a,b) => value(b)-value(a))
      if (ranked.length >= f.stations) choices.push({ format:f, selected:ranked.slice(0,f.stations), score:score-1.6 })
    }
  }
  return choices
}

function blocksFor(c: Context, slot: Slot, pick: Choice, minimumOnly=false) {
  const { format, selected } = pick
  const block: Block = {
    ...(format.repWave ? {repWave: [...format.repWave]} : {}),
    role: slot.role, format: format.id, cycles: format.min, work: [...format.work],
    rest: restFor(c, format), transition: slot.transition,
    stations: selected.map(m => prescribe(c, m, format)), locked: false
  }
  const blocks: Block[] = []
  const recovery = recoveryMinimum(c,block)
  if (recovery > block.rest) {
    if (!format.rest || recovery>900) return blocks
    block.rest = recovery
  }
  if (slot.role === 'conditioning' && format.style === 'clock' && !format.complex &&
    format.stations === 1 && !c.request.format && !c.request.focus) {
    // At low targets an isolated short set gives almost the whole window
    // back as rest. Prefer a timed movement or a couplet for conditioning.
    const reps = block.stations[0].reps
    if (reps && reps*60 < 6*Math.max(...block.work)) return blocks
  }
  if (minimumOnly) return [block]
  for (let cycles = format.min; cycles <= format.max; cycles++) blocks.push({ ...block, cycles })
  return blocks
}

// A slightly lighter automatic format can land on the wrong side of a
// large rack gap. Prefer a comparable clock for the same lift when one
// exists. A lighter day, a deliberate format or any missed work takes priority.
function compareFormats(c:Context, choices:Series[], before:Block[]) {
  const p=c.rules.policy
  if (!p.rackGapPenalty || c.analysis.schedule.stages.length<2 || c.dayFactors.length || choices.length<2) return
  const limit=1+(c.athlete.maxIncreasePercent ?? p.maxIncreasePercent)/100
  for (const choice of choices) {
    const b=choice.blocks[0]
    if (!b) continue
    // Include each member of an alternating pair, but apply the preference
    // at most once to a format. Do not penalise a prescribed lighter day.
    const avoidableDrop=b.stations.some(s=>{
      const last=c.analysis.evidence.get(s.id)?.practice
      if (!s.kg || !last?.kg || last.role!==b.role || last.status!=='met' || last.kg<=s.kg*limit+1e-8) return false
      return choices.some(({blocks:[alt]}) => alt?.stations.some(station=>station.id===s.id && station.kg===last.kg)
        && respectsDose(c,alt,before))
    })
    if (avoidableDrop) choice.score-=p.rackGapPenalty
  }
}

// Fill one requested slot without rerolling the rest of the session. A
// deliberate addition can spend spare minutes but should never trim a rest,
// displace a lift or silently spend the same stage allowance twice.
export function suggestBlock(c:Context, sheet:Sheet, slot:Slot, index:number) {
  const { blocks }=sheet
  const p=c.rules.policy
  const gap=index===blocks.length ? blocks.at(-1)?.transition ?? 0 : slot.transition
  const room=c.seconds-sheetSeconds(sheet,c)-gap
  const seed=[c.request.day,c.request.seed,sheet.goal,'add',index,slot.role,''].join('/')
  const scores=new Map(c.usable.map(m=>[m.id,frequency(c,m)]))
  const strengthDay=blocks.some(b=>b.role==='strength')
  const choices=options(c,slot,seed,blocks,undefined,'','',strengthDay,scores,candidateCosts(c))
    .map(pick=>({blocks:blocksFor(c,slot,pick),score:pick.score}))
  if (slot.role==='sport' || slot.role==='strength') compareFormats(c,choices,blocks)
  const proposed=choices.flatMap(choice=>choice.blocks.flatMap(b=>{
    if (!respectsDose(c,b,blocks)) return []
    const seconds=secondsIn(b,c)
    const brief=slot.role==='support' && b.cycles*b.work.length<2
    // Prefer a small useful dose. Only the athlete can decide to fill all
    // free time with more work or increase the requested time limit.
    const score=choice.score-practicePenalty(c,b)-Number(brief)*p.coverage*2-
      p.timeFit*seconds/Math.max(1,c.seconds)
    return [{b,score,over:Math.max(0,seconds-room)}]
  }))
  return proposed.sort((a,b)=>a.over-b.over || b.score-a.score)[0]?.b
}

function mapLocks(c: Context, goal: Goal, previous?: Sheet) {
  const result = new Map<number, Block>()
  for (const [i, block] of previous?.blocks.entries() ?? []) {
    if (!block.locked) continue
    const f = c.formats.get(block.format)
    const valid = (slot: Slot, j: number) => !!f && !result.has(j) && slot.role === block.role
      && c.available.some(f => f.id === block.format && acceptsFormat(slot, f))
      && block.stations.every(s => c.usable.some(m => m.id === s.id && acceptsPattern(slot, m) &&
        matches(m, block.role, f) && m.demand <= slot.demand && (!s.kg || bellsFor(c.athlete, m).includes(s.kg)
          && s.kg <= weightLimit(c.athlete,m))))
    const index = goal.slots[i] && valid(goal.slots[i], i) ? i : goal.slots.findIndex(valid)
    if (index < 0) return null
    result.set(index, block)
  }
  return result
}

function build(c: Context, goal: Goal, previous: Sheet | undefined, baseScore: Map<string, number>,
  cost: ReturnType<typeof candidateCosts>, omitRange = false): Solution | undefined {
  const { request: req, rules } = c
  const p = rules.policy
  const locked = mapLocks(c, goal, previous)
  if (!locked) return
  const wanted = req.focus && c.usable.find(m => m.id === req.focus)
  const wantedFormat = req.format && c.available.find(f => f.id === req.format)
  const slotFor = (movement?: Movement | '', format?: Format | '') => {
    const pinned = [...locked].find(([,b]) => (!movement || b.stations.some(s => s.id === movement.id)) &&
      (!format || b.format === format.id))
    if (pinned) return pinned[0]
    return goal.slots.findIndex((slot, i) => {
      if (locked.has(i)) return false
      if (movement && (movement.demand > slot.demand || !acceptsPattern(slot, movement))) return false
      if (format && !acceptsFormat(slot, format)) return false
      return !movement || c.available.some(f => acceptsFormat(slot, f) && (!format || format === f)
        && matches(movement, slot.role, f))
    })
  }
  const combined = wanted && wantedFormat ? slotFor(wanted, wantedFormat) : -1
  const focusIndex = combined >= 0 ? combined : wanted ? slotFor(wanted) : -1
  const formatIndex = combined >= 0 ? combined : wantedFormat ? slotFor('', wantedFormat) : -1
  if (wanted && focusIndex < 0 || wantedFormat && formatIndex < 0) return

  const times = sessionTimes(c,goal,previous,omitRange)
  const flowFor = (slot: Slot, i: number) => !locked.has(i) && rules.coaching &&
    (slot.role === 'prep' || slot.role === 'mobility') ?
    c.available.find(f => f.sequence && acceptsFormat(slot,f) && (i !== formatIndex || f.id === req.format)) : undefined
  // Solve the main lifts first. The clock already reserves their warm-up and
  // mobility. Assistance is the last component that can spend remaining time.
  const order = goal.slots.map((slot, i) => ({
    slot, i, flow:flowFor(slot,i), required: !slot.optional || locked.has(i) || i === focusIndex || i === formatIndex
  })).sort((a,b) => Number(locked.has(b.i)) - Number(locked.has(a.i)) ||
    Number(isMain(b.slot.role)) - Number(isMain(a.slot.role)) ||
    Number(b.required) - Number(a.required) || Number(!!b.flow) - Number(!!a.flow) || a.i - b.i)
  const strengthDay = order.some(s => s.required && s.slot.role==='strength')
  const reserved = wanted ? { ...c, usable: c.usable.filter(m => m.id !== wanted.id) } : c
  const seed = req.day + '/' + req.seed + '/' + goal.id + '/'
  const budget = times.budget
  const countdown = previous?.countdown ?? p.countdown
  const fixed = (role: Role) => role === 'prep' ? times.prep : role === 'mobility' ? times.mobility : 0
  const share = (s:Slot) => fixed(s.role) || s.role === 'mobility' && omitRange ? 0 : s.role === 'support' && s.optional &&
    goal.slots.some(v => isMain(v.role)) ? s.share * .65 : s.share
  const totalShare = goal.slots.reduce((sum,s) => sum + share(s),0)
  const working = budget - countdown - times.prep - times.mobility
  let paths: Path[] = [{ parts: [], seconds: countdown, share: 0, score: 0 }]
  for (const { slot, i, required, flow } of order) {
    const target = Math.max(1, fixed(slot.role) || working * share(slot) / (totalShare || 1))
    if (flow && !fixed(slot.role)) {
      if (required) return
      continue
    }
    const lock = locked.get(i)
    const pool: Path[] = []
    const prior = previous?.blocks.find((b, idx) => b.role === slot.role && (idx === i || !previous.blocks[i]))
    // Many surviving paths differ only in cycle counts. Within this slot
    // they have identical candidates. Timing and cumulative limits remain
    // specific to each path and are checked by extend().
    const flowCache = new Map<string,Block | undefined>()
    const series = new Map<string,Series[]>()
    for (const path of paths) {
      const assistance = slot.role === 'support' && goal.slots.some(s => isMain(s.role))
      if (!required && !flow) pool.push({ ...path, share: path.share + target, score: path.score - (assistance ? 0 : p.coverage) })
      const before = path.parts.map(part => part.block)
      const extend = (block: Block, quality: number) => {
        const seconds = secondsIn(block, c)
        const last = path.parts.at(-1)
        const transition = !last ? 0 : last.index > i ? block.transition : last.block.transition
        const elapsed = path.seconds + seconds + transition
        if (elapsed > budget || !lock && !respectsDose(c,block,before)) return
        const parts = [...path.parts, { index: i, block }].sort((a,b) => a.index - b.index)
        const deviation = Math.abs(seconds + transition - target) / target
        if (!required && assistance && block.cycles * block.work.length < 2) return
        const qualityScore = clamp(quality, -6, 9) * (assistance ? .26 : .56)
        const benefit = !required && !assistance ? p.coverage : 0
        const score = path.score + qualityScore - p.timeFit * Math.min(deviation, 2) + benefit - practicePenalty(c,block)
        pool.push({ parts, score, seconds: elapsed, share: path.share + target })
      }
      if (lock) extend(lock, 0)
      else if (flow) {
        const key = before.map(b=>b.role+':'+b.stations.map(s=>s.id+'@'+s.kg).join(',')).join('/')
        if (!flowCache.has(key)) {
          const preferred = i === focusIndex && wanted ? wanted : undefined
          const last = new Set(prior?.stations.map(s=>s.id))
          flowCache.set(key, guidedBlock({
            c: i === focusIndex ? c : reserved, format:flow, main:before, focus:preferred,
            transition:slot.transition, seconds:target,
            rank:m => baseScore.get(m.id)! * .42 + p.novelty * (noise(seed+i+'/'+m.id) - Number(last.has(m.id)))
          }))
        }
        const b = flowCache.get(key)
        if (b) extend(b, 0)
      } else {
        const key = before.map(b=>b.role+':'+b.format+':'+b.stations.map(s=>s.id).join(',')).join('/')
        let choices = series.get(key)
        if (!choices) {
          choices = options(i===focusIndex ? c : reserved,slot,seed+i+'/',before,prior,
            i===focusIndex ? req.focus : '',i===formatIndex ? req.format : '',strengthDay,baseScore,cost)
            .map(pick=>({blocks:blocksFor(c,slot,pick),score:pick.score}))
          if (slot.role==='sport' || slot.role==='strength') compareFormats(c,choices,before)
          series.set(key,choices)
        }
        for (const pick of choices) for (const b of pick.blocks) extend(b,pick.score)
      }
    }
    if (!pool.length) return
    // Keep near-target candidates and the shortest feasible paths. Different durations must survive
    // pruning so a short deadline doesn't erase a valid combination of later mandatory blocks.
    const rank = (v: Path) => v.score - Math.abs(v.seconds - countdown - v.share) / budget * p.timeFit
    pool.sort((a,b) => rank(b) - rank(a))
    const seen = new Set<string>()
    paths = []
    for (const path of pool) {
      const key = path.seconds + '/' + path.parts.map(b => b.block.format).join('/')
      if (seen.has(key)) continue
      seen.add(key)
      paths.push(path)
      if (paths.length >= 16) break
    }
    const shortest = pool.reduce((a,b) => a.seconds < b.seconds ? a : b)
    if (!paths.includes(shortest)) paths.push(shortest)
  }
  const finalScore = (v: Path) => v.score / goal.slots.length - 2 * p.timeFit * (budget - v.seconds) / budget
  const winner = paths.sort((a,b) => finalScore(b) - finalScore(a))[0]
  if (!winner?.parts.length) return
  const blocks = winner.parts.map(part => part.block)
  const title = titleFor(goal.id, blocks, c)
  return {
    score: finalScore(winner),
    sheet: { title: title.slice(0,120), blocks, goal: goal.id, countdown,
      effort: c.dose.effort, firstSide: previous?.firstSide ?? c.athlete.firstSide }
  }
}

export function generate(c: Context, previous?: Sheet): Sheet {
  const { request: req, analysis, rules, usable, available } = c
  if (req.focus && !usable.some(m => m.id === req.focus)) throw new Error('That movement is unavailable with this equipment, readiness or profile.')
  if (req.format && !available.some(f => f.id === req.format)) throw new Error('That format is unavailable at this effort level.')
  const baseScore = new Map(usable.map(m => [m.id, frequency(c, m)]))
  const cost = candidateCosts(c)
  const p = rules.policy
  const goals = rules.goals.filter(g => req.goal === 'auto' ? g.priority > 0 : g.id === req.goal)
  const choices: Solution[] = []
  for (const goal of goals) {
    let option = build(c, goal, previous, baseScore,cost)
    // An optional range block may be omitted on a tight clock. Never let it
    // displace the requested lift or trim its preparation, work or rest.
    if (!option && !req.rangeMinutes && rules.coaching && goal.slots.some(s => s.role === 'mobility' && s.optional)
      && !previous?.blocks.some(b => b.locked && b.role === 'mobility') &&
      sessionTimes(c,goal,previous).mobility > 0) {
      option = build(c, goal, previous, baseScore,cost,true)
    }
    if (!option) continue
    const n = noise(req.day + '/' + req.seed + '/goal/' + goal.id)
    const repeated = (analysis.goals.get(goal.id) ?? 0) + (previous?.goal === goal.id ? 0.5 : 0)
    const hasHardWork = goal.slots.some(s => leading(s) && !s.optional)
    const high = analysis.recentHard || c.dose.demand === 1
    // Soft targets are independent frequencies. A hybrid counts for both disciplines.
    // The correction is bounded even when the last sessions were all the same workout.
    const mix = analysis.mix
    const balance = mix.roles.reduce((sum, {role, target, count}) => {
      const included = option.sheet.blocks.some(b => b.role === role)
      const gap = mix.size * target - count + target - p.mix[role]
      return sum + (included ? 0.5 : -0.5) * clamp(gap, -1, 1)
    }, 0)
    option.score += goal.priority + n * p.novelty - p.recurrence * repeated + p.balance * balance
      + (high && !hasHardWork ? p.coverage : 0)
    choices.push(option)
  }
  const selected = choices.sort((a,b) => b.score - a.score)[0]?.sheet
  if (!selected) {
    const hint = previous?.blocks.some(b => b.locked) ? 'Unlock a block or allow more time.'
      : req.focus || req.format ? 'Change the focus or format, or try a longer session.'
      : 'Check available equipment, try another goal or allow more time.'
    throw new Error('No matching session fits these limits. ' + hint)
  }
  return checkSheet(useSpareTime(c,selected,baseScore), rules)
}

// Solving for a short training dose can leave several minutes unused. They
// may fit a full mobility pairing without adding a single rep or reducing
// rest. Preserve every existing working station, transition and lock.
function useSpareTime(c:Context, sheet:Sheet, scores:Map<string,number>) {
  const settings = c.rules.coaching
  if (!settings || c.request.rangeMinutes || !sheet.blocks.some(b=>isMain(b.role))) return sheet
  const goal = c.rules.goals.find(g=>g.id===sheet.goal)!
  const slot = goal.slots.at(-1)!
  if (slot.role!=='mobility' || !slot.optional) return sheet
  const last = sheet.blocks.at(-1)!
  const prior = last.role==='mobility' ? last : undefined
  if (prior?.locked || prior && c.formats.get(prior.format)?.sequence!=='range') return sheet
  const format = c.available.find(f=>f.sequence==='range' && acceptsFormat(slot,f))
  if (!format) return sheet
  const target = settings.rangeMinutes*60
  const reserved = sessionTimes(c,goal).mobility
  if (prior && reserved>=target) return sheet
  const current = prior ? secondsIn(prior,c) : 0
  const room = c.seconds-sheetSeconds(sheet,c)+current-(prior?0:last.transition)
  const seconds = Math.min(target,room)
  if (seconds<300 || seconds<=current || prior && seconds<=reserved) return sheet
  const main = prior ? sheet.blocks.slice(0,-1) : sheet.blocks
  const focus = c.movements.get(c.request.focus)
  const seed = c.request.day+'/'+c.request.seed+'/'+goal.id+'/'+(goal.slots.length-1)+'/'
  const range = guidedBlock({ c,format,main,seconds,transition:slot.transition,
    focus:focus?.roles.includes('mobility') && prior?.stations.some(s=>s.id===focus.id) ? focus : undefined,
    rank:m=>scores.get(m.id)!*.42+c.rules.policy.novelty*noise(seed+m.id) })
  if (!range || secondsIn(range,c)<=current) return sheet
  return { ...sheet,blocks:[...main,range] }
}

export function notesFor(c: Context, sheet: Sheet) {
  const { analysis: a, dose, rules, request } = c
  const goal = rules.goals.find(g => g.id === sheet.goal)!
  const notes = [sessionIntent(sheet,rules)]
  const next = a.schedule.stages.find(s => s.after > a.successes)
  if (a.schedule.stages.length > 1) {
    notes.push(`${a.stage.name} · ${a.successes} qualifying day${a.successes === 1 ? '' : 's'} since ${c.athlete.since}.` +
      (next ? ` Next review at ${next.after}. Log session RPE and actual reps to progress.` : ' Review your working loads before changing progression.'))
  }
  if (a.recentHard) notes.push('High effort or missed targets recently. The suggested work, pace and load are reduced.')
  if (a.latest && a.last[0].age > rules.policy.referenceDays) notes.push(`Last matched log was ${a.last[0].age} days ago. Check the suggested loads during warm-up.`)
  if (a.next.length) notes.push(`${a.next.length} nearby plan${a.next.length > 1 ? 's' : ''} considered for overlap. Plans never earn progression credit.`)
  const open = sheet.blocks.some(b => b.stations.some(s => c.movements.get(s.id)?.bells && !s.kg))
  if (open) notes.push('Some weights are open. Pick a comfortable bell after warming up, or set a working load in your profile.')
  const omitted = goal.slots.filter(s => s.optional && !sheet.blocks.some(b => b.role === s.role))
  if (omitted.length) notes.push('Optional blocks left out given your time and settings · ' + omitted.map(s => roles[s.role]).join(', ') + '.')
  if (omitted.some(s=>s.role==='mobility') && rules.coaching) notes.push('For a separate range session, choose Mobility only or reserve time in Warm-up & mobility.')
  if (dose.volume < 1 && sheetSeconds(sheet, c) < request.minutes * 60) notes.push('The limit includes breaks. This stage reduces training time while keeping preparation and rest.')
  return notes
}
