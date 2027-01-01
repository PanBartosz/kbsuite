import type { Athlete, Catalog, Format, Goal, Movement, Rules, Sheet } from './model'
import { catalogSchema, validate } from './model'
import { readProfile, standard } from './profile'
import type { WodPlan } from './plan'

function definition({ aliases, ambiguous, loadFrom, ...movement }: Movement) {
  return movement
}
const headline = ({ id, name, intent }: Goal) => ({ id, name, intent })
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const stockMovements = new Map(standard.movements.map(m => [m.id,definition(m)]))
const stockFormats = new Map(standard.formats.map(f => [f.id,f]))
const stockGoals = new Map(standard.goals.map(g => [g.id,headline(g)]))

// Resolve only direct dependencies, including the individual steps of a complex.
// Stable encounter order makes saving and reopening a template lossless.
export function portableCatalog(sheet: Sheet, rules: Rules): Catalog | undefined {
  if (rules === standard) return
  const movementIds = new Set(sheet.blocks.flatMap(b => b.stations.map(s => s.id)))
  const formatIds = new Set(sheet.blocks.map(b=>b.format))
  const byId = new Map(rules.movements.map(m=>[m.id,m]))
  const movements: Catalog['movements'] = []
  for (const id of movementIds) {
    const m = byId.get(id)!
    m.complex?.forEach(part=>movementIds.add(part.id))
    const record = definition(m)
    if (!equal(stockMovements.get(id), record)) movements.push(record)
  }
  const formats = [...formatIds].map(id=>rules.formats.find(f=>f.id===id)!)
    .filter(f=>!equal(stockFormats.get(f.id),f))
  const goal = headline(rules.goals.find(g=>g.id===sheet.goal)!)
  const custom = !equal(stockGoals.get(sheet.goal),goal)
  if (movements.length || formats.length || custom) {
    return { movements, formats, ...(custom ? {goal} : {}) }
  }
}

function overlay<T extends { id: string }>(own: T[], shared: T[]) {
  const values = new Map(own.map(item=>[item.id,item]))
  for (const item of shared) values.set(item.id,item)
  return [...values.values()]
}

// An imported exercise is local to this draft. Never pass the result to the
// profile API. An ID collision with different equipment must not inherit kg.
export function sessionProfile(profile: Athlete, plan?: WodPlan): Athlete {
  if (!plan?.wod?.catalog) return profile
  const incoming = validate(catalogSchema, plan.wod.catalog)
  const rules = profile.rules ?? standard
  const movements: Movement[] = []
  const formats: Format[] = []
  const goals: Goal[] = []
  for (const m of incoming.movements) {
    const own = rules.movements.find(item=>item.id===m.id)
    if (own && equal(definition(own),m)) continue
    if (own && (own.bells !== m.bells || own.side !== m.side || own.name !== m.name)) {
      throw new Error('Different lifts use the same ID. Open this workout in Timer to choose weights independently.')
    }
    movements.push({ ...m, aliases: own?.aliases ?? [], ambiguous: true })
  }
  for (const f of incoming.formats) {
    if (!equal(rules.formats.find(item=>item.id===f.id),f)) formats.push(f)
  }
  if (incoming.goal) {
    const own = rules.goals.find(item=>item.id===incoming.goal!.id)
    if (!own || !equal(headline(own),incoming.goal)) {
      const roles = [...new Set(plan.rounds.map(r=>r.role))]
      goals.push({
        ...incoming.goal, priority: 0,
        slots: roles.map(role=>({
          role, share: 1/roles.length, optional:false, demand:3, patterns:[],formats:[],
          transition: plan.rounds.find(r=>r.role===role)!.transitionAfterSeconds
        }))
      })
    }
  }
  if (!movements.length && !formats.length && !goals.length) return profile
  return readProfile({ ...profile, rules: {
    ...rules, movements:overlay(rules.movements,movements),
    formats:overlay(rules.formats,formats), goals:overlay(rules.goals,goals)
  } })
}
