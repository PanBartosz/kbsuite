import type { CompletedSetLike } from './workoutSummary'

// Old hand-written logs can document a set by duration alone. Versioned WODs
// can also carry unconfirmed goals and an extra clock row for a whole circuit.
export function completedSets(set: CompletedSetLike) {
  if (!set || (set.type && set.type !== 'work')) return 0
  const p = set.prescription
  if (!p) return 1
  if (p.clock) return 0
  if (p.unitReps) return Math.ceil(Math.max(0,set.reps ?? 0) / p.unitReps)
  return p.performed || (set.reps ?? 0) > 0 ? 1 : 0
}

export function workoutTotals(sets: CompletedSetLike[] = []) {
  let totalReps = 0, totalSets = 0, totalWorkSeconds = 0
  let tonnage = 0, weightSum = 0, weightCount = 0
  for (const set of sets) {
    if (!set) continue
    const reps = Number(set.reps) || 0
    totalReps += reps
    if (set.type && set.type !== 'work') continue
    totalSets += completedSets(set)
    totalWorkSeconds += Number(set.duration_s) || 0
    const weight = Number(set.weight) || 0
    if (reps && weight) {
      tonnage += reps * weight
      weightSum += weight
      weightCount++
    }
  }
  return { totalReps, totalWorkSeconds, totalSets, tonnage, avgWeight: weightCount ? weightSum / weightCount : null }
}
