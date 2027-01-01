import assert from 'node:assert/strict'
import { summaryForTimeline } from '../src/lib/timer/lib/workoutSummary'
import { completedEntries } from '../src/lib/stats/circuit'
import type { SummaryEntry } from '../src/lib/stats/summaryStore'
import type { Session } from '../src/lib/wod/model'

// Model a fully logged workout, including circuits and timed holds.
// No sensor inference, claims about real athletes or network activity.
export function completedSession(timeline:Parameters<typeof summaryForTimeline>[0],title:string,
  instant:number,rpe?:number):Session {
  const entries = summaryForTimeline(timeline).map((entry): SummaryEntry => {
    if (entry.type !== 'work') return entry
    assert.equal(entry.loggedReps,null)
    assert.equal(entry.weight,null)
    const p = entry.prescription
    return {
      ...entry, loggedReps:entry.plannedReps, weight:entry.plannedWeight,
      prescription:p && {...p,performed:!entry.plannedReps},
      circuit:entry.tasks && {rounds:entry.targetRounds ?? 2,
        weights:entry.tasks.map(t=>t.weight && t.bells ? t.weight/t.bells : null)}
    }
  })
  return {title,started_at:instant,rpe,
    sets:completedEntries(entries).map(e=>({type:e.type,set_label:e.setLabel,round_label:e.roundLabel,
      duration_s:e.durationSeconds,weight:e.weight,reps:e.loggedReps,auto_filled:e.autoFilled,prescription:e.prescription}))}
}
