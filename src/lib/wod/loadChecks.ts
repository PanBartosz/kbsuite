import { standard } from './profile'
import type { Task, WodPlan } from './plan'
import type { LoadGroup } from '../timer/lib/workoutLoads'

// Timer overrides have no profile or inventory. Reconstruct only the links
// needed to flag a trial that is no longer lighter than its working set.
export function trialLinks(plan: WodPlan) {
  const links = new Map<string,Set<string>>()
  if (plan.wod?.version!==1) return links
  const stock = new Map(standard.movements.map(m=>[m.id,m.rehearses]))
  for (const m of plan.wod.catalog?.movements ?? []) stock.set(m.id,m.rehearses)
  const main = plan.rounds.filter(r=>['sport','strength','conditioning'].includes(r.role))
    .flatMap(r=>r.sets.flatMap<Partial<Task> & {tasks?:Task[]}>(s=>s.movementId ? [s] : s.tasks ?? []))
  for (const r of plan.rounds) if (r.role==='prep') for (const s of r.sets) {
    if (!s.bells || !s.movementId) continue
    const ids = stock.get(s.movementId)
    if (!ids?.length) continue
    const targets = main.filter(t=>t.bells===s.bells && t.movementId && (ids.includes(t.movementId) ||
      t.tasks?.some(part=>ids.includes(part.movementId))))
    if (targets.length) links.set(s.movementId+'/'+s.bells,new Set(targets.map(t=>t.movementId+'/'+t.bells)))
  }
  return links
}

export function checkTrials(links:ReturnType<typeof trialLinks>, groups:LoadGroup[], values:Record<string,string>) {
  const current = new Map(groups.map(g=>[g.key,{...g,kg:values[g.key]===undefined ? g.kg : Number(values[g.key])}]))
  return [...links].flatMap(([key,targets])=>{
    const trial = current.get(key)
    if (!trial?.kg) return []
    const main = [...targets].map(id=>current.get(id))
      .filter(g=>g?.kg && g.kg<=trial.kg!).sort((a,b)=>a!.kg!-b!.kg!)[0]
    return main ? [{trial,main}] : []
  })
}
