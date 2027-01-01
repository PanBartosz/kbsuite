import YAML from 'yaml'
import { cleanAnnouncements, repeatCount, toSeconds } from './timeline'
import { normalizeTargets } from './workoutTargets'

const counterMode = (value: unknown) => {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return mode === 'swing' || mode === 'lockout' ? mode : 'disabled'
}
const optionalSeconds = (value: unknown) => value == null || value === '' ? undefined : toSeconds(value)
const asBool = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback

// Share one execution view across Timer, Big Picture, Planner and the dashboard.
// Never write it back as source: it contains computed IDs, defaults and cues.
export function normalizePlan(candidate: any) {
  if (!candidate || typeof candidate !== 'object') throw new Error('Plan must be a YAML mapping/object')
  if (!Array.isArray(candidate.rounds) || !candidate.rounds.length) throw new Error('Plan must include at least one round')
  const wod = candidate.wod?.version === 1 ? candidate.wod : undefined
  const defaultRepCounterMode = counterMode(candidate.defaultRepCounterMode)
  const enableModeChanging = asBool(candidate.enableModeChanging, true)
  const rounds = candidate.rounds.map((round: any, i: number) => {
    if (!round || typeof round !== 'object') throw new Error(`Round ${i+1} must be an object`)
    const label = String(round.label ?? `Round ${i+1}`)
    if (!Array.isArray(round.sets) || !round.sets.length) throw new Error(`Round "${label}" requires a sets array`)
    const id = round.id ?? `round-${i+1}`
    return {
      id, label, ...(wod ? {role: round.role, formatId: round.formatId, style: round.style, repWave: round.repWave} : {}),
      repetitions: repeatCount(round.repetitions),
      restAfterSeconds: toSeconds(round.restAfterSeconds),
      transitionAfterSeconds: optionalSeconds(round.transitionAfterSeconds),
      sets: round.sets.map((set: any, j: number) => {
        if (!set || typeof set !== 'object') throw new Error(`Set ${j+1} in round "${label}" must be an object`)
        return {
          id: set.id ?? `${id}-set-${j+1}`,
          label: String(set.label ?? `Set ${j+1}`),
          ...normalizeTargets(set, round.exercise),
          workSeconds: toSeconds(set.workSeconds ?? set.work),
          restSeconds: toSeconds(set.restSeconds ?? set.rest),
          repetitions: repeatCount(set.repetitions),
          transitionSeconds: toSeconds(set.transitionSeconds ?? set.transition),
          targetRpm: set.targetRpm == null ? null : toSeconds(set.targetRpm),
          announcements: cleanAnnouncements(set.announcements),
          restAnnouncements: cleanAnnouncements(set.restAnnouncements),
          repCounterMode: counterMode(set.repCounterMode ?? defaultRepCounterMode),
          enableModeChanging: asBool(set.enableModeChanging, enableModeChanging)
        }
      })
    }
  })
  return {
    title: String(candidate.title ?? 'Untitled session'),
    wod,
    description: typeof candidate.description === 'string' ? candidate.description.trim() : '',
    preStartSeconds: toSeconds(candidate.preStartSeconds),
    preStartLabel: (typeof candidate.preStartLabel === 'string' && candidate.preStartLabel.trim()) || 'Prepare',
    skipDelaySeconds: optionalSeconds(candidate.skipDelaySeconds),
    rounds, defaultRepCounterMode, enableModeChanging,
    enableRepCounter: candidate.enableRepCounter === 'all' ? 'all' : 'work'
  }
}

export function tryParsePlan(source?: string | null) {
  try {
    if (!source) throw new Error('Empty source')
    const raw = YAML.parse(source)
    return { plan: normalizePlan(raw), raw, error: null }
  } catch (error) {
    return { plan: null, raw: null, error: error as Error }
  }
}
