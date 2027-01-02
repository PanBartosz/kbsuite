import type { SummaryEntry } from './summaryStore'
import type { Task } from '../wod/plan'
import type { Prescription } from '../wod/model'

export type CircuitTask = Task & { prescription?: Prescription }
export type CircuitScore = {
  rounds?: number
  extra?: number
  finish?: string
  weights?: (number | null)[]
}

export function circuitTotals(entry: SummaryEntry) {
  const score = entry.circuit
  const tasks = entry.tasks ?? []
  const round = tasks.reduce((sum, task) => sum + (task.plannedReps ?? 0), 0)
  const { rounds = 0, extra = 0 } = score ?? {}
  if (![rounds, extra].every(v => Number.isSafeInteger(v) && v >= 0) || extra >= round ||
      (entry.targetRounds && (rounds > entry.targetRounds || rounds === entry.targetRounds && extra))) {
    throw new Error(`Check the score for ${entry.setLabel}. One round contains ${round} reps.`)
  }
  let remaining = extra
  return tasks.map(task => {
    const target = task.plannedReps ?? 0
    const reps = rounds * target + Math.min(target, remaining)
    remaining = Math.max(0, remaining - target)
    return reps
  })
}

function withClock(entry: SummaryEntry) {
  const part = entry.tasks?.[0]?.prescription
  if (!part || entry.prescription || !['amrap','task'].includes(part.style)) return entry
  // The format identifies this time window. Its children's results hold all reps.
  const { format, role, style, goal, effort } = part
  return { ...entry, prescription: { movement:format, format, role, style, goal, effort, bells:0, clock:true } }
}

// Keep the clock on its own row. Station totals have no invented split times.
export function completedEntries(entries: SummaryEntry[], phaseSeconds?: number[]): SummaryEntry[] {
  const remaining = new Map<number, number>()
  return entries.flatMap((planned, i): SummaryEntry[] => {
    const seconds = phaseSeconds?.[planned.phaseIndex]
    if (planned.blockSeconds) {
      // Only a confirmed hold has a known duration. Leave the balance on the
      // block clock, including changes of position and work scored by reps.
      const { phaseIndex, prescription: p, blockSeconds, loggedSeconds, ...row } = planned
      const duration = p?.performed ? loggedSeconds ?? row.durationSeconds : undefined
      const available = remaining.get(phaseIndex) ?? seconds ?? blockSeconds
      if (duration != null && (!Number.isSafeInteger(duration) || duration <= 0 || duration > available)) {
        throw new Error(`Check the seconds for ${row.setLabel}. Up to ${available}s remain in ${row.roundLabel}.`)
      }
      const balance = available - (duration ?? 0)
      remaining.set(phaseIndex, balance)
      const result: SummaryEntry[] = [{ ...row, phaseIndex, prescription:p, durationSeconds:duration }]
      if (p && balance > 0 && entries[i+1]?.phaseIndex !== phaseIndex) {
        const { format, role, style, goal, effort } = p
        result.push({
          id:'flow-' + phaseIndex, phaseIndex, type:'work', roundLabel:row.roundLabel,
          setLabel:'Other block time', durationSeconds:balance,
          prescription:{ movement:format, format, role, style, goal, effort, bells:0, clock:true }
        })
      }
      return result
    }
    const entry = seconds == null ? planned : { ...planned, durationSeconds: seconds }
    if (!entry.tasks?.length || !entry.circuit) return [withClock(entry)]
    const score = entry.circuit
    if (score.rounds == null && !score.extra && !score.finish) return [withClock(entry)]
    const totals = circuitTotals(entry)
    let duration = entry.durationSeconds
    if (score.finish) {
      const match = /^(\d+):([0-5]\d)$/.exec(score.finish)
      if (!match || !entry.targetRounds || score.rounds !== entry.targetRounds) {
        throw new Error('Use m:ss for the finish time of a completed circuit.')
      }
      duration = +match[1] * 60 + +match[2]
      if (!duration || duration > (planned.durationSeconds ?? Infinity)) throw new Error('Check the finish time against the cap.')
    }
    const count = score.rounds ?? 0
    const unit = entry.prescription ? 'pass' + (count === 1 ? '' : 'es') : 'round' + (count === 1 ? '' : 's')
    const result = [`${count} ${unit}`, score.extra && `+${score.extra} reps`, score.finish].filter(Boolean).join(' ')
    const summary = { ...withClock(entry), setLabel: entry.setLabel + ' · ' + result, durationSeconds: duration,
      ...(entry.prescription ? { prescription:{ ...entry.prescription, clock:true, performed:count > 0 } } : {}) }
    return [summary, ...entry.tasks.map((t, i): SummaryEntry => {
      const load = score.weights?.[i]
      const weight = entry.prescription ? entry.weight ?? null : load ? +(load * t.bells).toFixed(3) : null
      if (weight != null && (!Number.isFinite(weight) || weight < 0)) throw new Error('Check the weight of each station.')
      const target = entry.targetRounds && t.plannedReps ? t.plannedReps * entry.targetRounds : undefined
      return {
        id: entry.id + '-' + i, roundLabel: entry.roundLabel, setLabel: t.label,
        phaseIndex: entry.phaseIndex, type: 'work', loggedReps: totals[i], weight,
        ...(t.prescription ? { prescription: { ...t.prescription, unitReps:t.plannedReps, target } } : {})
      }
    })]
  })
}
