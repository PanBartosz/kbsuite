import { repeatCount, roundTransition, toSeconds } from './timeline'

// Count intervals without expanding repeats into a full timeline with cues and labels.
// As in buildTimeline, the last set rest depends on the boundary that follows it.
export const computePlanTotals = (plan: any) => {
  if (!Array.isArray(plan?.rounds)) return { work: 0, rest: 0, total: 0 }

  let work = 0
  let rest = toSeconds(plan.preStartSeconds)
  for (const [roundIndex, round] of plan.rounds.entries()) {
    if (!Array.isArray(round?.sets)) continue
    const cycles = repeatCount(round.repetitions)
    const nextRound = roundIndex < plan.rounds.length - 1
    rest += (cycles - 1) * toSeconds(round.restAfterSeconds)
    if (nextRound) rest += roundTransition(round)

    for (const [index, set] of round.sets.entries()) {
      if (!set) continue
      const reps = repeatCount(set.repetitions)
      work += cycles * reps * toSeconds(set.workSeconds ?? set.work)
      let breaks = cycles * (reps - 1)
      if (index < round.sets.length - 1) {
        breaks += cycles
        rest += cycles * toSeconds(set.transitionSeconds ?? set.transition)
      } else {
        if (round.restAfterSeconds <= 0) breaks += cycles - 1
        if (nextRound) breaks++
      }
      rest += breaks * toSeconds(set.restSeconds ?? set.rest)
    }
  }
  return { work, rest, total: work + rest }
}
