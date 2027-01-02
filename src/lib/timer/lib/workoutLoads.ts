import YAML from 'yaml'

type LoadSet = {
  label?: string
  movementId?: string
  exercise?: string
  bells?: number
  tasks?: LoadSet[]
  weight?: number | null
  load?: number | null
}
type Source = { rounds?: { sets?: LoadSet[] }[] }
export type LoadGroup = { key: string, label: string, bells: number, kg: number | null, mixed: boolean }

export const perBell = (weight: number, bells = 1) => +(weight / Math.max(1, bells)).toFixed(3)
export const loadLabel = (weight: number, bells?: number) =>
  bells === 2 ? `2 × ${perBell(weight, bells)}` : String(weight)
export const kgLabel = (weight: number, bells?: number) => `${loadLabel(weight, bells)} kg`

const keyFor = (set: LoadSet) => {
  const name = String(set.movementId || set.exercise || String(set.label ?? '').replace(/\s*(?:·\s*)?\b(?:left|right)$/i, ''))
  return name.trim().toLowerCase() + '/' + (set.bells ?? 1)
}

export function allSets(plan: Source) {
  return (plan.rounds ?? []).flatMap(r => (r.sets ?? []).flatMap(s => [s, ...(s.tasks ?? [])]))
}

// In a complex every step shares its parent load. An ordinary circuit has
// no parent movement and exposes one independent control per station.
function adjustable(plan: Source) {
  return (plan.rounds ?? []).flatMap(r => (r.sets ?? []).flatMap(s =>
    s.tasks?.length && !s.movementId ? s.tasks : [s]))
}

export function loadGroups(plan: Source) {
  const groups = new Map<string, LoadGroup>()
  for (const set of adjustable(plan)) {
    if (!set.bells && set.weight == null && set.load == null) continue
    const key = keyFor(set)
    const raw = Number(set.weight ?? set.load)
    const kg = raw > 0 && Number.isFinite(raw) ? perBell(raw, set.bells) : null
    const prior = groups.get(key)
    if (!prior) groups.set(key, {
      key, label: set.exercise || set.label || 'Load', bells: set.bells ?? 1, kg, mixed: false
    })
    else if (kg !== prior.kg) { prior.mixed = true; prior.kg = null }
  }
  return [...groups.values()]
}

// Apply only groups the athlete touched. Keep different loads in ladders unless explicitly overridden.
export function setLoads(plan: Source, changes: Map<string, number | null>) {
  for (const set of adjustable(plan)) {
    const key = keyFor(set)
    if (!changes.has(key)) continue
    const kg = changes.get(key)
    if (kg != null && (!Number.isFinite(kg) || kg <= 0 || kg > 500)) throw new Error('Use a positive load per bell or clear the field.')
    if (!set.bells) set.bells = 1
    delete set.load
    if (kg == null) delete set.weight
    else set.weight = +(kg * set.bells).toFixed(3)
    if (set.movementId) for (const task of set.tasks ?? []) {
      delete task.load
      if (set.weight == null || !task.bells) delete task.weight
      else task.weight = set.weight
    }
  }
}

export function withoutLoads(source: string) {
  const plan = YAML.parse(source) as Source
  if (!Array.isArray(plan?.rounds)) throw new Error('A valid YAML plan is required to remove loads.')
  for (const set of allSets(plan)) {
    if (!set.bells && (set.load != null || set.weight != null)) set.bells = 1
    delete set.weight
    delete set.load
  }
  return { plan, source: YAML.stringify(plan, { lineWidth: 0 }) }
}
