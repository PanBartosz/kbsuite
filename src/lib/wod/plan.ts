import type { Block, Format, Movement, Role, Rules, Sheet, Station } from './model'
import { sheetSchema, validate } from './model'
import { matches, openClock } from './profile'
import { roles, setTarget, sidePlan, stationSide, stationCue, separateHold, targetReps } from './prescribe'
import { portableCatalog } from './portable'
import { computePlanTotals } from '../timer/lib/planTotals'

type Index = { formats: Map<string, Format>, movements: Map<string, Movement> }

export function library(rules: Rules): Index {
  return {
    formats: new Map(rules.formats.map(f => [f.id, f])),
    movements: new Map(rules.movements.map(m => [m.id, m]))
  }
}

export function titleFor(goalId: string, blocks: Block[], c: Index & { rules: Rules }) {
  const goal = c.rules.goals.find(g => g.id === goalId)!
  const main = blocks.filter(b => ['sport','strength','conditioning'].includes(b.role))
  if (!main.length) {
    if (goal.slots.some(s=>!s.optional && ['sport','strength','conditioning'].includes(s.role))) {
      return [...new Set(blocks.map(b=>roles[b.role]))].join(' + ')
    }
    return goal.name
  }
  const lead = main[0]
  const first = c.movements.get(lead.stations[0].id)!.name
  const second = (main[1] ?? lead).stations[main[1] ? 0 : 1]
  const pair = second && [first, c.movements.get(second.id)!.name]
  if (pair && pair[0] !== pair[1] && pair.join(' + ').length <= 45) return pair.join(' + ')
  const format = c.formats.get(lead.format)!
  return (first + ' · ' + format.name).slice(0,120)
}

// Keep the selected recipe as the source for regeneration. Once an athlete
// rearranges its main work, describe the order they will actually train.
export function sessionIntent(sheet:Sheet,rules:Rules) {
  const goal=rules.goals.find(g=>g.id===sheet.goal)!
  if (!sheet.customOrder) return goal.intent
  const main=sheet.blocks.filter(b=>['sport','strength','conditioning'].includes(b.role))
  const sequence=main.length ? main : sheet.blocks
  const first=main[0] ?? sequence.find(b=>b.role!=='prep') ?? sequence[0]
  const cue=rules.formats.find(f=>f.id===first.format)!.instruction
  const order=sequence.map(b=>roles[b.role]).join(' → ')
  return order+' · '+cue
}

export function secondsIn(b: Block, index: Index) {
  const format = index.formats.get(b.format)!
  if (openClock(format)) return b.work[0]
  if (format.sequence) return b.stations.reduce((sum, s) => sum + stationSeconds(s, b, index), 0) - b.rest
  const count = b.stations.reduce((sum, s) => sum + (sidePlan(index.movements.get(s.id)!,format) === 'alternate' ? 2 : 1), 0)
  const working = b.work.reduce((sum, seconds) => sum + seconds, 0)
  return (working + b.rest * b.work.length) * count * b.cycles - b.rest
}

// Time includes the exit gap. The final station hands off to the block transition.
export function stationSeconds(s: Station, b: Block, index: Index) {
  const sides = stationSide(index.movements.get(s.id)!,s) === 'alternate' ? 2 : 1
  return ((s.seconds ?? b.work[0]) + b.rest) * (s.passes ?? 1) * sides
}

export function secondsPerSide(s: Station, m: Movement, seconds: number) {
  return (s.seconds ?? seconds) * (s.passes ?? 1) / (stationSide(m,s) === 'switch' ? 2 : 1)
}

export function sheetSeconds(s: Sheet, index: Index) {
  return s.blocks.reduce((sum, b, i) => sum + secondsIn(b, index) +
    (i < s.blocks.length - 1 ? b.transition : 0), s.countdown)
}

export function checkSheet(input: unknown, rules: Rules): Sheet {
  const sheet = validate(sheetSchema, input)
  const index = library(rules)
  if (!rules.goals.some(g => g.id === sheet.goal)) throw new Error('This training goal is missing in the active profile.')
  for (const b of sheet.blocks) {
    const f = index.formats.get(b.format)
    if (!f || !f.roles.includes(b.role)) throw new Error(`The format “${b.format}” is unavailable for ${b.role}.`)
    if (f.sequence && (b.cycles !== 1 || b.work.length !== 1 || b.work[0] !== f.work[0] || b.stations.some(s => !s.seconds))) {
      throw new Error('Guided flows need a duration for each step.')
    }
    if (!f.sequence && (b.stations.length > 6 || b.stations.some(s => s.seconds || s.passes))) {
      throw new Error('Choose a guided flow to time exercises individually.')
    }
    if (Boolean(f.repWave) !== Boolean(b.repWave) || b.repWave && (b.work.length !== b.repWave.length || new Set(b.repWave).size < 2)) {
      throw new Error('Rep ladders need different steps, one for each work interval.')
    }
    if (new Set(b.stations.map(s => s.id)).size !== b.stations.length) throw new Error('Use different movements in a block.')
    if (openClock(f) && (b.work.length !== 1 || b.rest || f.style === 'amrap' && b.cycles !== 1)) {
      throw new Error('Open circuits need a single time limit without built-in rests.')
    }
    for (const s of b.stations) {
      const m = index.movements.get(s.id)
      if (!m || !matches(m, b.role, f)) throw new Error(`Check the movement “${s.id}” in ${f.name}.`)
      if (s.separate && (f.sequence!=='range' || !separateHold(m))) {
        throw new Error('Separate hold intervals need a guided unilateral stretch with a cue for each side.')
      }
      if (s.kg && !m.bells) throw new Error(`${m.name} has no kettlebell load.`)
      if (Boolean(s.rpm) !== (f.style === 'pace') || Boolean(s.reps) !== (!!m.reps && !s.rpm)) {
        throw new Error(`Check the rep or pace target for ${m.name}.`)
      }
      if (m.side === 'switch' && s.reps && s.reps % 2 !== 0) throw new Error('Use an even total for equal work on each side.')
    }
  }
  if (sheetSeconds(sheet, index) > 24 * 3600) throw new Error('A session cannot exceed one day.')
  return sheet
}

export type Task = {
  label: string
  movementId: string
  exercise: string
  bells: number
  weight?: number
  plannedReps?: number
  side?: 'switch' | 'left' | 'right'
}

type WorkSet = Partial<Task> & {
  label: string
  workSeconds: number
  restSeconds?: number
  repCounterMode: Movement['counter']
  targetRpm?: number
  requestedRpm?: number
  step?: number
  cue?: string
  tasks?: Task[]
  targetRounds?: number
}
export type WodRound = {
  label: string
  role: Role
  formatId: string
  style: Format['style']
  repetitions: number
  restAfterSeconds: number
  transitionAfterSeconds: number
  sets: WorkSet[]
  repWave?: number[]
}
function task(s: Station, m: Movement, seconds: number, side?: Task['side'], format?: Format): Task {
  const label = m.name + (side === 'left' ? ' · Left' : side === 'right' ? ' · Right' : '')
  const planned = setTarget(s, m, seconds,format)
  return {
    label, movementId: m.id, exercise: m.name, bells: m.bells,
    ...(side ? { side } : {}),
    ...(s.kg ? { weight: +(s.kg * m.bells).toFixed(3) } : {}),
    ...(planned ? { plannedReps: planned } : {})
  }
}

export function sequenceTasks(s: Station, m: Movement, first: Sheet['firstSide'], index: Index, arm?: Task['side']) {
  if (!m.complex) return []
  const second = first === 'right' ? 'left' : 'right'
  return m.complex.map(step => {
    const part = index.movements.get(step.id)!
    const side = step.side === 'first' ? first : step.side === 'second' ? second : part.side !== 'both' ? arm : undefined
    return task({ id:step.id, reps:step.reps, kg:s.kg }, part, 0, side)
  })
}

// A station's rep target is the peak of its rep ladder. Round down
// to whole reps on each side so the peak never exceeds the edited target.
export function stepReps(b: Block, station: Station, m: Movement, index: number) {
  if (!b.repWave || !station.reps) return station.reps
  return targetReps(station.reps * b.repWave[index] / Math.max(...b.repWave), m.side === 'switch')
}

// Report the targets that will actually reach the timer. A unilateral station
// may represent two full intervals, and each ladder rung rounds independently.
export function blockVolume(b: Block, index: Index) {
  const format = index.formats.get(b.format)!
  const includesSides = b.stations.length === 1 && index.movements.get(b.stations[0].id)!.side !== 'both'
  let total = 0
  for (const station of b.stations) {
    const m = index.movements.get(station.id)!
    if (!station.reps && !station.rpm) return null
    const unit = m.complex ? m.complex.reduce((sum, step) => sum + step.reps, 0) : 1
    for (const [j, seconds] of b.work.entries()) {
      const reps = stepReps(b,station,m,j) ?? setTarget(station,m,seconds,format)!
      total += reps * b.cycles * (station.passes ?? 1) * (sidePlan(m,format) === 'alternate' ? 2 : 1) * unit
    }
  }
  return { total, perRound: format.style === 'amrap', perSide: includesSides ? total / 2 : undefined }
}

function round(b: Block, sheet: Sheet, i: number, index: Index): WodRound {
  const f = index.formats.get(b.format)!
  const sets: WorkSet[] = []
  if (openClock(f)) {
    const tasks = b.stations.map(s => {
      const m = index.movements.get(s.id)!
      return task(s, m, b.work[0], m.side === 'switch' ? 'switch' : undefined)
    })
    sets.push({
      label: f.style === 'task' ? `${b.cycles} rounds for time` : 'AMRAP',
      tasks, ...(f.style === 'task' ? { targetRounds: b.cycles } : {}),
      workSeconds: b.work[0], cue: f.instruction, repCounterMode: 'disabled'
    })
  } else {
    for (const [step, duration] of b.work.entries()) {
      for (const station of b.stations) {
        const seconds = station.seconds ?? duration
        const m = index.movements.get(station.id)!
        const sideOrder: Task['side'][] = sidePlan(m,f,station) === 'alternate'
          ? [sheet.firstSide, sheet.firstSide === 'left' ? 'right' : 'left']
          : [m.side === 'switch' ? 'switch' : undefined]
        for (let pass = 0; pass < (station.passes ?? 1); ++pass) for (const side of sideOrder) {
          const reps = stepReps(b, station, m, step)
          const info = task(reps !== station.reps ? { ...station, reps } : station, m, seconds, side,f)
          if (m.complex) {
            const { plannedReps, ...group } = info
            sets.push({
              ...group, workSeconds:seconds, ...(b.rest ? {restSeconds:b.rest}:{}),
              targetRounds:plannedReps, tasks:sequenceTasks(station,m,sheet.firstSide,index,side),
              cue:m.cue, repCounterMode:'disabled'
            })
            continue
          }
          const targetRpm = station.rpm && info.plannedReps ? +(info.plannedReps * 60 / seconds).toFixed(2) : undefined
          sets.push({
            ...info, workSeconds: seconds, ...(b.repWave ? { step:step + 1 } : {}),
            ...(b.rest ? { restSeconds: b.rest } : {}),
            ...(targetRpm ? { targetRpm, requestedRpm: station.rpm } : {}),
            repCounterMode: m.counter, cue: stationCue(m,station,side)
          })
        }
      }
    }
    // A round rest separates cycles. A transition replaces that rest after the final cycle.
    delete sets[sets.length - 1].restSeconds
  }
  return {
    label: `${String.fromCharCode(65 + i)} · ${roles[b.role]} · ${f.name}`,
    role: b.role, formatId: f.id, style: f.style,
    ...(b.repWave ? { repWave: [...b.repWave] } : {}),
    repetitions: openClock(f) ? 1 : b.cycles, restAfterSeconds: b.rest,
    transitionAfterSeconds: i === sheet.blocks.length - 1 ? 0 : b.transition,
    sets
  }
}

// Only prescriptions enter a plan. History, feedback, preferences and inventory never travel with it.
export function compile(sheet: Sheet, rules: Rules) {
  const checked = checkSheet(sheet, rules)
  const index = library(rules)
  const catalog = portableCatalog(checked, rules)
  const plan = {
    title: checked.title, description: sessionIntent(checked,rules),
    wod: { version: 1, goal: checked.goal, effort: checked.effort, firstSide: checked.firstSide,
      ...(catalog ? { catalog } : {}) },
    preStartSeconds: checked.countdown,
    defaultRepCounterMode: 'disabled' as const, enableRepCounter: 'work' as const, enableModeChanging: false,
    rounds: checked.blocks.map((b, i) => round(b, checked, i, index))
  }
  if (computePlanTotals(plan).total !== sheetSeconds(checked, index)) {
    throw new Error('The timer duration differs from the training sheet. Check the interval settings.')
  }
  return plan
}
export type WodPlan = ReturnType<typeof compile>
