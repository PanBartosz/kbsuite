import type { Prescription } from '../wod/model'
import type { CircuitTask, CircuitScore } from './circuit'
import { get, writable } from 'svelte/store'

export type SummaryEntry = {
  id: string
  roundLabel: string
  setLabel: string
  reviewLabel?: string
  phaseIndex: number
  type?: string
  durationSeconds?: number
  blockSeconds?: number
  loggedSeconds?: number
  plannedReps?: number | null
  loggedReps?: number | null
  autoFilled?: boolean
  weight?: number | null
  plannedWeight?: number | null
  bells?: number
  prescription?: Prescription
  tasks?: CircuitTask[]
  circuit?: CircuitScore
  targetRounds?: number | null
}

export const summaryRpe = writable<number | null>(null)
const summaryModalOpen = writable(false)
const summaryEntries = writable<SummaryEntry[]>([])
const summaryLatestRepCount = writable<number | null>(null)
const summaryPlanKey = writable<string | null>(null)
type SummaryMetadata = {
  userId?: string
  phaseSeconds?: number[]
  title?: string
  wodSource?: string
  workoutId?: string | null
  plannedWorkoutId?: string | null
  startedAt?: number | null
  finishedAt?: number | null
  durationSeconds?: number | null
}
const summaryMetadata = writable<SummaryMetadata>({})

export const openSummaryModal = () => summaryModalOpen.set(true)
export const closeSummaryModal = () => summaryModalOpen.set(false)

export const setLatestRepCount = (value: number | null | undefined) => {
  if (value === null || value === undefined) {
    summaryLatestRepCount.set(null)
    return
  }
  const numeric = Number(value)
  summaryLatestRepCount.set(Number.isFinite(numeric) ? numeric : null)
}

export const setSummaryEntries = (entries: SummaryEntry[], planKey?: string | null) => {
  if (planKey !== undefined && get(summaryPlanKey) !== planKey) summaryRpe.set(null)
  summaryEntries.set(entries ?? [])
  if (planKey !== undefined) {
    summaryPlanKey.set(planKey ?? null)
  }
}

export const seedSummaryEntries = (entries: SummaryEntry[], planKey?: string | null) => {
  const currentKey = get(summaryPlanKey)
  const normalizedKey = planKey ?? null
  if (currentKey === normalizedKey) return
  summaryEntries.set(entries ?? [])
  summaryRpe.set(null)
  summaryPlanKey.set(normalizedKey)
}

export const applyRepCountToPhase = (
  phaseIndex: number,
  repCount: number | null | undefined,
  planKey?: string | null
) => {
  if (repCount === null || repCount === undefined) return
  const numeric = Number(repCount)
  if (!Number.isFinite(numeric)) return
  const currentKey = get(summaryPlanKey)
  if (planKey !== undefined && planKey !== null && currentKey !== planKey) {
    return
  }
  summaryEntries.update((list) =>
    list.map((entry) => {
      if (entry.phaseIndex !== phaseIndex || entry.blockSeconds) return entry
      if (entry.type && entry.type !== 'work') return entry
      return { ...entry, loggedReps: numeric, autoFilled: true }
    })
  )
}

export const setSummaryMetadata = (meta: SummaryMetadata) => summaryMetadata.set(meta ?? {})

export const clearSummaryDraft = () => {
  summaryEntries.set([])
  summaryLatestRepCount.set(null)
  summaryPlanKey.set(null)
  summaryMetadata.set({})
  summaryRpe.set(null)
}

export { summaryEntries, summaryLatestRepCount, summaryModalOpen, summaryPlanKey, summaryMetadata }
