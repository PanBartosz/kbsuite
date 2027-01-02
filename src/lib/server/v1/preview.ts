import { parseDocument, blankProfile } from '$lib/wod/profile'
import { previewImport } from '$lib/wod/import'
import { buildTimeline, continuousTimeline } from '$lib/timer/lib/timeline'
import { normalizePlan } from '$lib/timer/lib/workoutPlan'
import { computePlanTotals } from '$lib/timer/lib/planTotals'
import { handGuide } from '$lib/timer/lib/workoutTargets'
import { profileFor } from './profile'
import { endpoint, result, validated, valid, fail } from './core'

export function timerPlan(source: unknown) {
  valid(typeof source === 'string', 'yaml_source', 'Supply timer YAML')
  if (source.length > 256000) fail(413, 'too_large', 'Keep workout YAML under 256000 characters')
  return validated('yaml_source', () => {
    const raw = parseDocument(source)
    const plan = normalizePlan(raw)
    const totals = computePlanTotals(plan)
    const count = plan.rounds.reduce(
      (sum: number, r: any) =>
        sum + r.repetitions * r.sets.reduce((n: number, s: any) => n + s.repetitions, 0),
      0
    )
    valid(
      totals.work > 0 && Number.isFinite(totals.total) && count <= 20000,
      'yaml_source',
      'Check work time and repeat counts'
    )
    return { raw, plan, totals }
  })
}
export function phases(plan: ReturnType<typeof normalizePlan>, guided = false) {
  const timeline = buildTimeline(plan)
  return (guided ? timeline : continuousTimeline(timeline)).map((p: any) => {
    const guide = handGuide(p, p.durationSeconds)
    const m = p.metadata ?? {}
    return {
      type: p.type,
      label: p.label,
      duration_s: p.durationSeconds,
      block: p.roundIndex,
      movement: m.movementId,
      side: guide?.side ?? m.side,
      switch_in_s: guide?.switchIn,
      counter: m.repCounterEnabled ? m.repCounterMode : 'disabled',
      target_reps: m.plannedReps,
      bells: m.bells,
      total_kg: m.weight,
      rpm: m.targetRpm,
      drills: m.drills?.map((d: any) => d.label)
    }
  })
}
export const previewWorkout = endpoint(({ body, uid }) => {
  const { plan, totals } = timerPlan(body.yaml_source)
  const p = profileFor(uid).profile ?? blankProfile()
  const info = validated('yaml_source', () => previewImport(body.yaml_source, p))
  return result({
    title: info.title,
    timer_ready: true,
    builder_editable: !info.reason,
    reason: info.reason,
    blocks: info.blocks,
    weighted: info.weighted,
    duration_s: totals.total,
    work_s: totals.work,
    rest_s: totals.rest,
    ...(body.include_phases ? { phases: phases(plan, body.guided === true) } : {})
  })
})
