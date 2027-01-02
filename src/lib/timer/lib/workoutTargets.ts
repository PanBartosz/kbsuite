import type { Prescription } from '../../wod/model'
import type { Task } from '../../wod/plan'
import { kgLabel, perBell } from './workoutLoads'

const numeric = (value: unknown) =>
  value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value)
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined

function normalizeTask(raw: Record<string, unknown>, fallback?: unknown) {
  return {
    exercise: text(raw.exercise ?? fallback),
    movementId: text(raw.movementId),
    side: ['switch', 'left', 'right'].includes(String(raw.side)) ? raw.side : undefined,
    bells: raw.bells === 2 ? 2 : raw.bells === 1 ? 1 : raw.bells === 0 ? 0 : undefined,
    plannedReps: numeric(raw.plannedReps ?? raw.targetReps),
    weight: numeric(raw.weight ?? raw.load)
  }
}

export function normalizeTargets(set: Record<string, unknown>, fallback?: unknown) {
  const tasks = Array.isArray(set.tasks) ? set.tasks.filter(t => t && text(t.label) && numeric(t.plannedReps))
    .map(t => ({ label: text(t.label)!, ...normalizeTask(t) })) : []
  return {
    ...normalizeTask(set, fallback), tasks: tasks.length ? tasks : undefined,
    cue: text(set.cue), step: numeric(set.step), targetRounds: numeric(set.targetRounds)
  }
}

type Target = {
  weight?: number | null
  bells?: number
  side?: Task['side']
  plannedReps?: number | null
  targetRpm?: number | null
  tasks?: Task[]
  targetRounds?: number | null
}
export function repTarget(reps: number, side?: Task['side']) {
  if (side === 'switch') return reps + ' total' + (reps % 2 === 0 ? ' · ' + reps / 2 + '/side' : '')
  return reps + (reps === 1 ? ' rep' : ' reps')
}

export function targetLabel(set?: Target | null) {
  if (!set) return ''
  return [
    set.tasks?.length && set.targetRounds && set.bells ? set.targetRounds + (set.targetRounds===1 ? ' pass' : ' passes') :
      set.plannedReps ? repTarget(set.plannedReps, set.side) : '',
    set.weight ? kgLabel(set.weight, set.bells) : '',
    set.targetRpm ? `${set.targetRpm} rpm` : ''
  ].filter(Boolean).join(' · ')
}

export type WorkInfo = Target & {
  movementId?: string
  formatId?: string
  role?: Prescription['role']
  style?: Prescription['style']
  goal?: string
  effort?: number
}

type PacedPhase = {
  type?: string
  durationSeconds?: number
  metadata?: { style?: string, side?: string, firstSide?: string, plannedReps?: number | null }
}

// The switch is a guide, never a new counter phase. The total and metronome
// run continuously, including after a pause or restoring this tab.
export function handGuide(phase: PacedPhase | null | undefined, remaining: number) {
  const info = phase?.metadata
  const duration = phase?.durationSeconds
  const timedSides = info?.style === 'flow' || !info?.plannedReps && info?.style === 'sets'
  if (phase?.type !== 'work' || !duration || (!timedSides && info?.style !== 'pace') || info?.side !== 'switch' ||
    (info.firstSide !== 'left' && info.firstSide !== 'right')) return null
  const first = info.firstSide === 'left' ? 'Left' : 'Right'
  const second = info.firstSide === 'left' ? 'Right' : 'Left'
  const halfway = duration / 2
  return { side: remaining > halfway ? first : second, switchIn: Math.max(0, Math.ceil(remaining - halfway)), halfway }
}

export function prescription(info: WorkInfo, target: WorkInfo = info): Prescription | undefined {
  if (!info?.goal || !info.formatId || !target?.movementId || !info.style || !info.role || !info.effort) return
  const bells = target.bells ?? 0
  return {
    movement: target.movementId, ...(info !== target && info.movementId ? { partOf:info.movementId } : {}),
    format: info.formatId, role: info.role, style: info.style,
    goal: info.goal, bells, effort: info.effort,
    ...(target.side ? { side: target.side } : {}),
    ...(target.weight ? { kg: perBell(target.weight, bells) } : {}),
    ...(target.targetRpm ? { rpm:target.targetRpm } : {}),
    ...(target.plannedReps ? { target: target.plannedReps } : {})
  }
}
