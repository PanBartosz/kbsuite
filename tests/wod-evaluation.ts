import assert from 'node:assert/strict'
import { completedSession } from './wod-session'
import { type Athlete, type Session, localDate, mainRoles } from '../src/lib/wod/model'
import { allowed, blankProfile, readProfile, requestFor } from '../src/lib/wod/profile'
import { compile, secondsIn, sheetSeconds } from '../src/lib/wod/plan'
import { generate } from '../src/lib/wod/generate'
import { context } from '../src/lib/wod/prescribe'
import { holdTotals } from '../src/lib/wod/explain'
import { matchClock } from '../src/lib/wod/adapt'
import { reopen } from '../src/lib/wod/edit'
import { respectsDose } from '../src/lib/wod/coaching'
import { normalizePlan } from '../src/lib/timer/lib/workoutPlan'
import { validateWorkout } from '../src/lib/timer/lib/validateWorkout'
import { buildTimeline, computeTimelineDuration } from '../src/lib/timer/lib/timeline'

// Counterfactuals change one input at a time in the first five rows. Compare
// identical calendars and initial logs, then let each run build its own log.
const base:Athlete = {
  ...blankProfile('2026-03-20'), minutes:45, exploration:.6, preferred:['press'],
  singles:[4,8,12,16,20,24,28,32], pairs:[8,12,16], defaultKg:20, defaultPairKg:12,
  references:[{id:'press',sessions:60,observedKg:20}]
}
const scenarios: Record<string,{profile:Partial<Athlete>, rating?:'none'|'hard', days?:number[]}> = {
  return: {profile:{}},
  familiar: {profile:{exploration:0}},
  explore: {profile:{exploration:1}},
  unrated: {profile:{},rating:'none'},
  hard: {profile:{},rating:'hard'},
  short: {profile:{minutes:20}},
  double: {profile:{minutes:60,progression:'regular',priorityLift:'long-cycle',mobilityArea:'ankle'}},
  bodyweight: {profile:{minutes:30,singles:[],pairs:[],sessionsPerWeek:2},days:[0,3]}
}
const starts=['2026-03-20','2026-06-08','2026-10-12','2026-12-29']
const calendar = (start:string,offset:number)=>{
  const d=new Date(start+'T12:00:00')
  d.setDate(d.getDate()+offset)
  return d.getTime()
}
function run(scenario:string,start:string) {
  const {profile,rating,days=[0,2,4]}=scenarios[scenario]
  const person=readProfile({...base,...profile,since:start})
  const completed:Session[]=Array.from({length:60},(_,i)=>({
    title:'Test', started_at:calendar(start,-90-i*2), sets:[{
      type:'work',set_label:'Strict press · Right',reps:4,weight:16,duration_s:60
    }]
  }))
  const metrics={sessions:0, gs:0, press:0, conditioning:0, main:0, unique:0, same:0,
    newLifts:0, priority:0, withRange:0, weeksAtTarget:0, finalStage:0, open:0}
  const keys=new Set<string>(), lifts=new Set<string>()
  let previous=''
  for(let week=0;week<8;week++) {
    for(const offset of days) {
      const now=calendar(start,week*7+offset)
      const request=requestFor(person,localDate(now))
      const c=context(person,request,{now,completed,planned:[]})
      const sheet=generate(c)
      const plan=compile(sheet,c.rules)
      const timeline=buildTimeline(normalizePlan(plan))
      const label=scenario+' '+request.day
      assert.ok(validateWorkout(plan),label)
      assert.equal(computeTimelineDuration(timeline),sheetSeconds(sheet,c),label)
      assert.ok(sheetSeconds(sheet,c)<=person.minutes*60,label)
      assert.deepEqual(compile(reopen(plan,c),c.rules),plan,label)
      const fitting=matchClock(c,sheet)
      assert.deepEqual(fitting.changes,[],label)
      assert.deepEqual(fitting.issues,[],label)
      const main=sheet.blocks.filter(b=>mainRoles.some(role=>role===b.role))
      const ids=main.flatMap(b=>b.stations.map(s=>s.id)).sort()
      if (main.length) {
        const prep=sheet.blocks.find(b=>b.role==='prep')
        assert.ok(prep && secondsIn(prep,c)>=600,label)
        const key=ids.join('/')
        metrics.main++
        keys.add(key)
        if (previous===key) metrics.same++
        previous=key
        for(const id of ids) if (id!=='press') lifts.add(id)
      }
      for(const [i,b] of sheet.blocks.entries()){
        assert.ok(respectsDose(c,b,sheet.blocks.slice(0,i)),label)
        for(const station of b.stations){
          const m=c.movements.get(station.id)!
          assert.ok(allowed(m,person),label)
          if (station.kg) assert.ok((m.bells===1?person.singles:person.pairs).includes(station.kg),label)
          if (m.bells && !station.kg && main.includes(b)) metrics.open++
        }
      }
      const totals=holdTotals(c,sheet)
      if(totals.length){
        assert.ok(totals.every(t=>t.seconds>=60),label)
        metrics.withRange++
      }
      if (person.priorityLift && ids.includes(person.priorityLift)) metrics.priority++
      metrics.gs+=Number(main.some(b=>b.role==='sport'))
      metrics.press+=Number(main.some(b=>b.role==='strength'))
      metrics.conditioning+=Number(main.some(b=>b.role==='conditioning'))
      const rpe=rating==='none'?undefined:rating==='hard' && metrics.sessions%6===4?9:sheet.effort
      completed.push(completedSession(timeline,sheet.title,now,rpe))
      metrics.sessions++
    }
    const now=calendar(start,week*7+6)
    const end=context(person,requestFor(person,localDate(now)),{now,completed,planned:[]})
    const review=end.analysis
    const target=person.weeklyHoldSeconds??end.rules.coaching!.weeklyHoldSeconds
    const area=person.mobilityArea
    if ([...review.mobility].some(([id,log])=>(!area||id===area) && Math.min(log.left,log.right)>=target)) metrics.weeksAtTarget++
    metrics.finalStage=review.schedule.stages.indexOf(review.stage)+1
    if (rating==='none') assert.equal(metrics.finalStage,1)
  }
  metrics.unique=keys.size
  metrics.newLifts=lifts.size
  return metrics
}

const report=Object.fromEntries(Object.keys(scenarios).map(name=>{
  const results=starts.map(d=>run(name,d))
  return [name,Object.fromEntries((Object.keys(results[0]) as (keyof typeof results[0])[]).map(key=>{
    const values=results.map(r=>r[key])
    const min=Math.min(...values),max=Math.max(...values)
    return [key,min===max?min:min+'–'+max]
  }))]
}))
console.table(report)
console.log('Ranges over '+starts.length+' independent calendars. Counts refer to one eight-week run. Roles overlap.')
