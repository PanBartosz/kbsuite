import type { ClockSnapshot } from './workoutClock'
import type { SummaryEntry } from '$lib/stats/summaryStore'

export type ActiveWorkout = {
  version: 1
  continuousFlows?: boolean
  userId?: string
  source: string
  name: string
  workoutId: string | null
  plannedId: string | null
  startedAt: number
  clock: ClockSnapshot
  phaseIndex: number
  reps: number | null
  entries: SummaryEntry[]
  lastFinalizedPhaseIndex: number
}

const key = 'kb-active-workout-v1'
// Keep a memory fallback when the browser refuses storage writes.
let current: ActiveWorkout | null = null

export function readActiveWorkout(userId?: string): ActiveWorkout | null {
  if (typeof window === 'undefined') return null
  const owned = () => current?.userId && current.userId !== userId ? null : current
  let raw: string | null
  try { raw = window.sessionStorage.getItem(key) } catch { return owned() }
  if (!raw) return owned()
  try {
    const value = JSON.parse(raw)
    if (!value || (value.userId && userId !== value.userId) || value.version !== 1 || typeof value.source !== 'string' || !value.source.trim() ||
      typeof value.name !== 'string' ||
      (value.workoutId !== null && typeof value.workoutId !== 'string') ||
      (value.plannedId !== null && typeof value.plannedId !== 'string') ||
      !Number.isFinite(value.startedAt) || !Number.isInteger(value.phaseIndex) || value.phaseIndex < -1 ||
      !Number.isInteger(value.lastFinalizedPhaseIndex) ||
      !Number.isFinite(value.clock?.elapsedMs) || value.clock.elapsedMs < 0 ||
      (value.clock.skippedMs != null && (typeof value.clock.skippedMs !== 'object' ||
        !Object.values(value.clock.skippedMs).every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0))) ||
      !Number.isFinite(value.clock?.sampledAt) || typeof value.clock.paused !== 'boolean' ||
      (value.clock.resumeAt != null && !Number.isFinite(value.clock.resumeAt)) ||
      (value.reps !== null && (!Number.isFinite(value.reps) || value.reps < 0)) ||
      !Array.isArray(value.entries) || !value.entries.every((entry: SummaryEntry) =>
        entry && typeof entry.id === 'string' && Number.isInteger(entry.phaseIndex))) return null
    current = value
  } catch { return null }
  return current
}

export function saveActiveWorkout(value: ActiveWorkout | null) {
  if (typeof window === 'undefined') return
  current = value
  try {
    if (value) window.sessionStorage.setItem(key, JSON.stringify(value))
    else window.sessionStorage.removeItem(key)
  } catch { /* Keep the session in memory if storage is unavailable. */ }
}
