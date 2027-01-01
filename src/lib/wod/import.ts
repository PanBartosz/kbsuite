import { normalizePlan } from '../timer/lib/workoutPlan'
import { allSets, withoutLoads } from '../timer/lib/workoutLoads'
import { computePlanTotals } from '../timer/lib/planTotals'
import { validateWorkout } from '../timer/lib/validateWorkout'
import { parseDocument, requestFor } from './profile'
import { context } from './prescribe'
import { sessionProfile } from './portable'
import { reopen } from './edit'
import type { WodPlan } from './plan'
import type { Athlete } from './model'

// A preview uses no account writes and needs no history. Verify that every
// interval and target can make the round trip before offering the block editor.
export function previewImport(text: string, athlete: Athlete) {
  const raw = parseDocument(text)
  if (raw?.since && raw?.singles && !raw?.rounds) {
    throw new Error('This is a training profile. Use Import profile to review the settings.')
  }
  const normalized = normalizePlan(raw)
  const { work, total } = computePlanTotals(normalized)
  const count = normalized.rounds.reduce((sum: number, r: { repetitions:number, sets:{repetitions:number}[] }) =>
    sum + r.repetitions * r.sets.reduce((n, s) => n + s.repetitions,0),0)
  if (!(work > 0) || !Number.isFinite(total) || count > 20000) throw new Error('Check the work times and number of repeats.')
  const title = normalized.title
  const weighted = allSets(normalized).some(s => s.weight != null)
  let reason = ''
  if (raw.wod?.version === 1 && validateWorkout(raw)) {
    const plan = raw as WodPlan
    try {
      const session = sessionProfile(athlete, plan)
      const c = context(session,requestFor(session),{completed:[],planned:[],now:Date.now()})
      reopen(plan,c)
    } catch (e) {
      reason = e instanceof Error ? e.message : 'These custom phases need the timer editor.'
    }
  } else {
    reason = 'This workout uses timer YAML. You can run it and edit the original YAML in Timer.'
  }
  return { title, seconds:Math.round(total), blocks:normalized.rounds.length, weighted, reason }
}

// Imported copies and timer launches have independent tab-local slots. A
// launch must not break the browser's Back action or replace the personal draft.
const slot = 'kb-wod-import-v1'
export function stageImport(text: string, userId: string, omitLoads: boolean) {
  const id = crypto.randomUUID()
  const source = omitLoads ? withoutLoads(text).source : text
  parseDocument(source)
  sessionStorage.setItem(slot, JSON.stringify({ id, userId, source }))
  return id
}

export function importedPlan(id: string, userId: string): WodPlan {
  const entry = JSON.parse(sessionStorage.getItem(slot) ?? 'null')
  if (!id || !userId || entry?.id !== id || entry.userId !== userId || typeof entry.source !== 'string') {
    throw new Error('This file is no longer available in this tab. Choose Open WOD and select it again.')
  }
  return parseDocument(entry.source) as WodPlan
}
