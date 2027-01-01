import assert from 'node:assert/strict'
import { completedSession } from './wod-session'
import { localDate, type History } from '../src/lib/wod/model'
import { blankProfile, readProfile, requestFor, standard } from '../src/lib/wod/profile'
import { context, loadPrescription } from '../src/lib/wod/prescribe'
import { generate } from '../src/lib/wod/generate'
import { respectsDose } from '../src/lib/wod/coaching'
import { compile } from '../src/lib/wod/plan'
import { normalizePlan } from '../src/lib/timer/lib/workoutPlan'
import { buildTimeline } from '../src/lib/timer/lib/timeline'

// Paired calendars, identical inventories and initial preferences. Each policy
// makes its own decisions and then sees only the simulated results of those
// decisions. Historical weight choices do not establish training efficacy.
const trials = [
  { cohort:'adaptive', weights:[24,28,30,32,34,36,38,40], priorityLift:undefined,
    starts:['2026-03-20','2026-10-12','2026-12-29','2026-06-08'] },
  { cohort:'priority', weights:[20,22,24,28,30,32,34,36,38,40,42,46], priorityLift:'oalc',
    starts:['2026-03-20','2026-10-12'] }
]
const singles=Array.from({length:22},(_,i)=>(i+2)*2)
const totals=()=>({runs:0,sessions:0,gs:0,strength:0,comparisons:0,sameFormat:0,drops:0,blockedReturn:0,unique:0})

function assess(group:typeof trials[number], rackGapPenalty:number) {
  const counts=totals()
  const rules={...standard,policy:{...standard.policy,rackGapPenalty}}
  for (const kg of group.weights) for (const start of group.starts) {
    counts.runs++
    const person=readProfile({
      ...blankProfile(start),rules,minutes:45,goal:'auto',exploration:.6,preferred:['press'],
      priorityLift:group.priorityLift,singles,pairs:[12,16,24],defaultKg:18,defaultPairKg:12,
      references:['press','oalc','jerk','snatch'].map(id=>({id,kg,sessions:25}))
    })
    const log:History={completed:[],planned:[],now:0}
    const highest=new Map<string,number>(), combinations=new Set<string>()
    const maximum=1+rules.policy.maxIncreasePercent/100
    for (let i=0;i<24;i++) {
      const today=new Date(start+'T12:00:00')
      today.setDate(today.getDate()+Math.floor(i/3)*7+i%3*2)
      log.now=today.getTime()
      const c=context(person,requestFor(person,localDate(log.now)),log)
      const session=generate(c)
      counts.sessions++
      const main=session.blocks.filter(b=>!['prep','support','mobility'].includes(b.role))
      if (main.length) combinations.add(main.flatMap(b=>b.stations.map(s=>s.id)).sort().join('/'))
      for (const [j,b] of session.blocks.entries()) {
        assert.ok(respectsDose(c,b,session.blocks.slice(0,j)))
        if (b.role!=='sport' && b.role!=='strength') continue
        if (b.role==='sport') counts.gs++
        else counts.strength++
        for (const s of b.stations) {
          if (!s.kg || !['press','oalc'].includes(s.id)) continue
          const proposal=loadPrescription(c,c.movements.get(s.id)!,c.formats.get(b.format)!)
          const last=proposal.ref.info.practice
          const previous=highest.get(s.id)??0
          if (last?.status==='met' && last.kg) {
            counts.comparisons++
            if (last.format===b.format) counts.sameFormat++
            if (s.kg>last.kg) {
              assert.ok(last.loadDays>=rules.policy.repeatLoadDays)
              assert.ok(s.kg<=last.kg*maximum+1e-8)
            }
            if (last.kg>s.kg*maximum+1e-8) counts.drops++
            if (proposal.limitReason==='gap' && proposal.nextSize && proposal.proposed!>=proposal.nextSize &&
              previous>=proposal.nextSize) counts.blockedReturn++
          }
          highest.set(s.id,Math.max(s.kg,previous))
        }
      }
      const timeline=buildTimeline(normalizePlan(compile(session,c.rules)))
      log.completed.push(completedSession(timeline,session.title,log.now,session.effort))
    }
    counts.unique+=combinations.size
  }
  return counts
}

for (const group of trials) {
  const report={without:assess(group,0),with:assess(group,standard.policy.rackGapPenalty)}
  console.log(group.cohort)
  console.table(report)
}
