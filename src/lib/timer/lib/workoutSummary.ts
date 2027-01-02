import type { SummaryEntry } from '../../stats/summaryStore'
import { prescription, type WorkInfo } from './workoutTargets'

type Phase = {
  id?: string
  type: string
  label?: string
  setId?: string
  setIndex?: number
  roundId?: string
  roundIndex?: number
  duration?: number
  durationSeconds?: number
  metadata?: WorkInfo & { roundLabel?: string, setLabel?: string, drills?: Phase[] }
}

// Allocate the same phase indices the worker and camera use. Countdown phases
// keep their place on the timeline but do not produce a log entry.
export function summaryForTimeline(timeline: Phase[]): SummaryEntry[] {
  return timeline.flatMap((phase, idx): SummaryEntry[] => {
    if (phase.type === 'prep') return []
    if (phase.metadata?.drills?.length) {
      // A single worker phase with independently reviewable suggestions.
      // Retain original IDs so load overrides and review edits stay attached.
      return summaryForTimeline(phase.metadata.drills).map(row => ({
        ...row, phaseIndex: idx, blockSeconds: phase.durationSeconds ?? phase.duration
      }))
    }
    const roundLabel =
      phase.metadata?.roundLabel ??
      phase.roundId ??
      (Number.isInteger(phase.roundIndex) ? `Round ${Number(phase.roundIndex) + 1}` : 'Round')
    let setLabel =
      phase.metadata?.setLabel ??
      phase.setId ??
      phase.label ??
      (phase.type === 'work' ? `Set ${Number(phase.setIndex) + 1 || ''}`.trim() : phase.type)

    if (phase.type === 'roundRest') {
      setLabel = 'Rest between repeats'
    } else if (phase.type === 'roundTransition') {
      setLabel = 'Next round prep'
    } else if (phase.type === 'transition') {
      setLabel = phase.label ?? 'Transition'
    } else if (phase.type === 'rest' && !phase.label) {
      setLabel = 'Rest between sets'
    }

    const target = phase.type === 'work' ? prescription(phase.metadata ?? {}) : undefined
    // Keep scheduled intervals separate from elapsed seconds. Only a rest
    // inside this block is relevant when comparing two training densities.
    if (target && (target.role === 'sport' || target.role === 'strength')) {
      const after = timeline[idx+1]
      const length = phase.durationSeconds ?? phase.duration
      if (length && Number.isInteger(length)) target.workSeconds = length
      if (after?.type === 'rest' || after?.type === 'roundRest') target.restSeconds = after.durationSeconds ?? after.duration
      else if (after?.type === 'work' && after.metadata?.roundLabel === roundLabel) target.restSeconds = 0
    }
    return [{
      id: phase.id ?? `phase-${idx}`,
      roundLabel,
      setLabel,
      ...(phase.type === 'work' && phase.metadata?.style === 'flow' && phase.label !== setLabel
        ? { reviewLabel:phase.label } : {}),
      phaseIndex: idx,
      type: phase.type,
      durationSeconds: phase.durationSeconds ?? phase.duration ?? 0,
      plannedReps: phase.type === 'work' ? (phase.metadata?.plannedReps ?? null) : null,
      loggedReps: null,
      autoFilled: false,
      weight: null,
      ...(phase.type === 'work' ? {
        plannedWeight: phase.metadata?.weight ?? null,
        bells: phase.metadata?.bells,
        prescription: target,
        ...(phase.metadata?.tasks?.length ? {
          tasks: phase.metadata.tasks.map(task => ({
            ...task, prescription: prescription(phase.metadata ?? {}, task)
          })),
          targetRounds: phase.metadata.targetRounds
        } : {})
      } : {})
    }]
  })
}
