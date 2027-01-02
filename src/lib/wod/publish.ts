import { validateWorkout } from '../timer/lib/validateWorkout'
import { checkSheet, compile } from './plan'
import type { Rules } from './model'

// Both the editor and API publish exactly what the timer can execute.
export function publishSheet(input: unknown, rules: Rules) {
  const sheet = checkSheet(input, rules)
  const plan = compile(sheet, rules)
  if (!validateWorkout(plan)) throw new Error('Review the timer plan before continuing.')
  return { sheet, plan }
}
