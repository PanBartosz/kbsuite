import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../src/lib/wod/generate'
import { context, alternatives, liftStage, loadPrescription, prescribe, setTarget } from '../src/lib/wod/prescribe'
import { blockVolume, compile, secondsIn, sheetSeconds, checkSheet } from '../src/lib/wod/plan'
import { followMain, insertionIndex, newBlock, ownLoads, previewAddition, refitFlow, mobilityOptions, reopen, scaleSheet, swap } from '../src/lib/wod/edit'
import { matchClock, sameClockSwaps } from '../src/lib/wod/adapt'
import { explainWeight, holdTotals } from '../src/lib/wod/explain'
import { withEstimates } from '../src/lib/wod/history'
import { respectsDose, sportTime, withinProgression, doseIssue, progressNote } from '../src/lib/wod/coaching'
import { rangeStatus, sideTime } from '../src/lib/wod/mobility'
import { areasFor, mobilityTarget, rehearsalFor, sessionTimes } from '../src/lib/wod/sequences'
import { blankProfile, checkRules, readProfile, requestFor, standard, writeDocument } from '../src/lib/wod/profile'
import { type Athlete, type Block, type Request, type Sheet, type Session, type Prescription } from '../src/lib/wod/model'
import { loadGroups, withoutLoads } from '../src/lib/timer/lib/workoutLoads'
import { trialLinks, checkTrials } from '../src/lib/wod/loadChecks'
import { buildTimeline, computeTimelineDuration } from '../src/lib/timer/lib/timeline'
import { validateWorkout } from '../src/lib/timer/lib/validateWorkout'
import { summaryForTimeline } from '../src/lib/timer/lib/workoutSummary'
import { liftReviews, reviewedEntry } from '../src/lib/stats/liftFeedback'

const day = '2026-04-20'
const now = new Date(day+'T13:00:00').getTime()
const days = (n:number) => now - n*86400000
const base = readProfile({
  ...blankProfile('2026-03-20'),minutes:45,goal:'mixed',singles:[4,8,12,16,20,24,28,32],pairs:[8,12,16],
  defaultKg:20,defaultPairKg:12,preferred:['press'],priorityLift:'oalc',
  references:[{id:'oalc',kg:32},{id:'press',kg:28}]
})
function setup(patch:Partial<Request>={},person:Athlete=base,completed:Session[]=[]) {
  return context(person,{...requestFor(person,day),...patch},{now,planned:[],completed})
}
const block = (sheet:Sheet,role:Block['role']) => sheet.blocks.find(b=>b.role===role)!
const planClock = (s:Sheet) => buildTimeline(compile(s,standard)).map(t=>[t.type,t.duration])

test('warm-up reserves time for pulse, positions, specific patterns and the actual lifts in reverse order',()=>{
  const c=setup({focus:'oalc',format:'minutes'})
  const session=generate(c)
  const prep=block(session,'prep')
  const steps=prep.stations.map(s=>c.movements.get(s.id)!)
  assert.equal(secondsIn(prep,c),c.rules.coaching!.warmupMinutes*60)
  assert.deepEqual([...new Set(steps.map(m=>m.prepare))],['pulse','move','prime','practise'])
  assert.ok(prep.stations.filter((s,i)=>steps[i].prepare==='pulse').reduce((n,s)=>n+s.seconds!,0)>=300)
  assert.ok(steps.at(-1)?.rehearses?.includes('oalc'))
  assert.ok(steps.at(-2)?.rehearses?.includes(block(session,'strength').stations[0].id))
  for (const [i,m] of steps.entries()) {
    if (!m.rehearses) continue
    const trial=rehearsalFor(c,m,session.blocks)
    assert.ok(trial.linked)
    if (m.bells) {
      assert.equal(m.bells,c.movements.get(trial.linked.id)?.bells)
      assert.ok(trial.kg! < trial.linked.kg!)
      assert.equal(trial.kg,prep.stations[i].kg)
    }
  }
  const short=setup({minutes:25,focus:'oalc'})
  const shortened=generate(short)
  assert.ok(secondsIn(block(shortened,'prep'),short)>=600)
  assert.ok(!block(shortened,'mobility'))
  assert.ok(sheetSeconds(shortened,short)<=short.seconds)
  assert.throws(()=>generate(setup({minutes:12,focus:'oalc'})),/longer|time/i)
})

test('all supported warm-up lengths produce complete flows, even if a pair is too heavy for a trial',()=>{
  const athlete={...base,progression:'regular',priorityLift:'double-jerk',pairs:[16],defaultPairKg:20}
  for (let warmupMinutes=6;warmupMinutes<=30;warmupMinutes++) {
    const c=setup({minutes:65,warmupMinutes,goal:'pace',focus:'double-jerk',format:'minutes'},athlete)
    const s=generate(c)
    const prep=block(s,'prep')
    assert.equal(secondsIn(prep,c),warmupMinutes*60)
    assert.ok(prep.stations.every(st=>!st.kg && st.seconds!<=300))
    assert.ok(c.movements.get(prep.stations.at(-1)!.id)!.rehearses?.includes('double-jerk'))
    const saved=compile(s,c.rules)
    assert.deepEqual(compile(reopen(saved,c),c.rules),saved)
  }
  const c=setup({minutes:55,goal:'pace',focus:'double-jerk',format:'minutes'},{...athlete,pairs:[8,16]})
  const s=generate(c)
  const drill=block(s,'prep').stations.at(-1)!
  assert.equal(c.movements.get(drill.id)?.bells,2)
  assert.equal(drill.kg,8)
})

test('a familiar opening lift earns a distinct final trial without adding weight to a shared clock',()=>{
  const person={...base,progression:'regular',singles:[4,8,12,16,20,24,28,32]}
  const request={goal:'pace',focus:'oalc',format:'minutes'}
  const c=setup(request,person)
  const session=generate(c)
  const prep=block(session,'prep')
  const [light,last]=prep.stations.slice(-2)
  assert.equal(secondsIn(prep,c),720)
  assert.equal(c.movements.get(last.id)?.approach,true)
  assert.deepEqual([light.kg,last.kg,block(session,'sport').stations[0].kg],[20,24,32])
  assert.ok(last.seconds! < light.seconds! && last.reps! < light.reps!)
  assert.equal(explainWeight(c,session,prep,last).different,false)
  assert.ok(!alternatives(c,prep,prep.stations.length-2).some(m=>m.approach))
  assert.deepEqual(compile(reopen(compile(session,c.rules),c),c.rules),compile(session,c.rules))
  assert.deepEqual(matchClock(c,session).changes,[])
  const shared=withoutLoads(writeDocument(compile(session,c.rules))).plan as ReturnType<typeof compile>
  for(const singles of [[16,32],[32]]){
    const partner=setup(request,{...person,singles,pairs:[]})
    const proposal=matchClock(partner,reopen(shared,partner))
    assert.deepEqual(proposal.issues,[])
    const copy=proposal.result
    assert.deepEqual(planClock(copy),planClock(session))
    const trials=block(copy,'prep').stations.slice(-2)
    assert.equal(trials[0].kg,singles.length===2?16:undefined)
    assert.equal(trials[1].kg,undefined)
    assert.equal(partner.movements.get(trials[1].id)?.bells,0)
    assert.notEqual(trials[0].id,trials[1].id)
  }
  for(const ctx of [setup(request),setup({...request,warmupMinutes:10},person),setup(request,{...person,references:[]})]){
    const s=generate(ctx)
    assert.ok(!block(s,'prep').stations.some(a=>ctx.movements.get(a.id)?.approach))
  }
  assert.throws(()=>checkRules({...standard,coaching:{...standard.coaching!,approachLoad:.5}}),/final trial/)
})

test('a set per arm is two complete intervals, never a hidden mid-set switch',()=>{
  const c=setup({goal:'pace',focus:'oalc',format:'arm-minutes'},{...base,firstSide:'left',references:[{id:'oalc',kg:32,rpm:10}]})
  const session=generate(c)
  const b=block(session,'sport')
  const r=compile(session,c.rules).rounds.find(r=>r.role==='sport')!
  assert.deepEqual(r.sets.map(s=>s.side),['left','right'])
  assert.deepEqual(r.sets.map(s=>s.plannedReps),[7,7])
  assert.equal(r.sets[0].restSeconds,b.rest)
  assert.equal(r.sets[1].restSeconds,undefined)
  assert.equal(sportTime(b,c),120*b.cycles)
  assert.equal(blockVolume(b,c)?.perSide,7*b.cycles)
  assert.equal(setTarget(b.stations[0],c.movements.get('oalc')!,60,c.formats.get(b.format)),7)
  const plan=compile(session,c.rules)
  assert.deepEqual(compile(reopen(plan,c),c.rules),plan)
})

test('unilateral and simultaneous holds preserve per-side time through timer, swap, reopen and refocus',()=>{
  const c=setup({goal:'mobility',focus:'wall-lat',rangeMinutes:10,mobilityArea:'overhead'})
  const s=generate(c)
  const range=block(s,'mobility')
  const j=range.stations.findIndex(s=>s.id==='wall-lat')
  assert.ok(j>=0)
  assert.equal(holdTotals(c,s)[0].seconds,120)
  const next=swap(c,range,j,'lat-side')
  const copy={...s,blocks:s.blocks.map(b=>b===range?next:b)}
  assert.equal(holdTotals(c,copy)[0].seconds,120)
  assert.ok(!sameClockSwaps(c,range,j).some(m=>m.id==='lat-side'))
  assert.ok(alternatives(c,range,j).every(m=>m.range?.mode==='hold'&&m.range.area==='overhead'))
  assert.throws(()=>swap(c,range,j,'hip-flexor'),/compatible/)
  const plan=compile(copy,c.rules)
  const intervals=plan.rounds.flatMap(b=>b.sets.filter(s=>s.movementId==='lat-side'))
  assert.deepEqual(intervals.map(s=>[s.side,s.workSeconds]),Array(3).fill([['right',40],['left',40]]).flat())
  assert.ok(intervals.every(t=>t.cue?.includes(t.side!) && !t.cue.includes('halfway')))
  assert.ok(intervals.filter(t=>t.side==='right').every(t=>t.restSeconds===range.rest))
  assert.equal(secondsIn(next,c)-secondsIn(range,c),3*(40+range.rest))
  const previous=structuredClone(copy)
  const legacy=block(previous,'mobility').stations[j]
  delete legacy.separate
  legacy.seconds=80
  const old=compile(previous,c.rules)
  const shared=old.rounds.flatMap(b=>b.sets.filter(s=>s.movementId==='lat-side'))
  assert.deepEqual(shared.map(t=>[t.side,t.workSeconds]),Array(3).fill(['switch',80]))
  assert.ok(shared.every(t=>t.cue?.includes('halfway')))
  assert.deepEqual(compile(reopen(old,c),c.rules),old)
  assert.equal(holdTotals(c,previous)[0].seconds,120)
  const partner=setup({goal:'mobility'},{...base,firstSide:'left',excluded:['lat-side']})
  const different=matchClock(partner,copy)
  assert.equal(different.issues.length,0)
  assert.deepEqual(planClock(different.result),planClock(copy))
  assert.equal(holdTotals(partner,different.result)[0].seconds,120)
  assert.deepEqual(compile(reopen(plan,c),c.rules),plan)
  const original=generate(setup())
  const revised=setup({mobilityArea:'ankle'})
  const changed=refitFlow(revised,original,'mobility')!
  assert.deepEqual(changed.blocks.slice(0,-1),original.blocks.slice(0,-1))
  assert.equal(holdTotals(revised,changed)[0].key,'ankle')
  assert.equal(mobilityTarget(setup({},readProfile({...base,sessionsPerWeek:2}))).perSide,60)
  assert.equal(mobilityTarget(setup({},readProfile({...base,sessionsPerWeek:4}))).perSide,45)
})

test('the weekly log only credits confirmed static work, one side at a time',()=>{
  const p:Prescription={role:'mobility',movement:'lat-side',format:'range',goal:'mobility',style:'flow',side:'switch',performed:true,bells:0,effort:4}
  const hold=(age:number,changes:Partial<Prescription>={}):Session=>({
    started_at:days(age),sets:[{duration_s:80,prescription:{...p,...changes}}]
  })
  const c=setup({},base,[
    hold(1),hold(6),hold(0,{side:'left'}),hold(2,{performed:false}),hold(2,{role:'prep'}),
    hold(2,{movement:'slides'}),hold(7),hold(-1)
  ])
  const log=c.analysis.mobility.get('overhead')!
  assert.equal(log.days.size,3)
  assert.equal(log.left,160)
  assert.equal(log.right,80)
  assert.equal(c.analysis.successes,0)
  const fresh=generate(c)
  assert.equal(holdTotals(c,fresh)[0].key,'overhead')
})

test('every generated, edited or locked load has the same displayed value as the timer',()=>{
  const c=setup({goal:'pace',focus:'double-jerk',format:'minutes'},
    {...base,progression:'regular',defaultPairKg:20,priorityLift:'double-jerk'})
  const s=generate(c)
  for(const b of s.blocks) for(const station of b.stations) if(c.movements.get(station.id)?.bells){
    const why=explainWeight(c,s,b,station)
    assert.equal(why.suggested,station.kg)
    assert.equal(why.different,false)
  }
  const sport=block(s,'sport')
  const station=sport.stations[0]
  station.kg=12
  sport.locked=true
  const why=explainWeight(c,s,sport,station)
  assert.equal(why.actual,'2 × 12 kg')
  assert.equal(why.different,true)
  assert.match(why.lines.join(' '),/locked block/)
  assert.equal(compile(s,c.rules).rounds.find(b=>b.role==='sport')!.sets[0].weight,24)
  delete station.kg
  assert.equal(explainWeight(c,s,sport,station).actual,'2 × Open')
  assert.equal(compile(s,c.rules).rounds.find(b=>b.role==='sport')!.sets[0].weight,undefined)
})

test('shared plans keep every phase while the partner gets their own work and rehearsal loads',()=>{
  const author=setup({focus:'oalc',format:'minutes'})
  const original=generate(author)
  const shared=withoutLoads(writeDocument(compile(original,standard)))
  assert.doesNotMatch(shared.source,/weight:|references:|priorityLift:|sessionsPerWeek:|singles:/)
  const partner=setup({},{...base,singles:[4,6,8,10,12,16,20],pairs:[],references:[{id:'oalc',kg:16},{id:'press',kg:20}]})
  const copy=reopen(shared.plan as ReturnType<typeof compile>,partner)
  const proposal=matchClock(partner,copy)
  assert.deepEqual(proposal.issues,[])
  for(const sheet of [proposal.result,ownLoads(partner,copy)]){
    assert.deepEqual(planClock(sheet),planClock(original))
    assert.ok(block(sheet,'sport').stations[0].kg!<block(original,'sport').stations[0].kg!)
    for(const trial of block(sheet,'prep').stations){
      const m=partner.movements.get(trial.id)!
      if(m.bells)assert.equal(trial.kg,rehearsalFor(partner,m,sheet.blocks).kg)
    }
  }
  const lighter=setup({scale:'light'})
  const adjusted=scaleSheet(lighter,original,author,true)
  assert.deepEqual(planClock(adjusted),planClock(original))
  const different=structuredClone(original)
  const sport=block(different,'sport')
  different.blocks[different.blocks.indexOf(sport)]=swap(author,sport,0,'snatch')
  const ready=followMain(author,original,different)
  const prep=block(ready,'prep')
  assert.ok(prep.stations.some(s=>author.movements.get(s.id)!.rehearses?.includes('snatch')))
  assert.ok(!prep.stations.some(s=>author.movements.get(s.id)!.rehearses?.includes('oalc')))
  block(different,'prep').locked=true
  assert.deepEqual(block(followMain(author,original,different),'prep'),block(different,'prep'))
})

test('verified sport practice controls the next exposure independently of overall readiness',()=>{
  const p:Prescription={role:'sport',movement:'oalc',format:'minutes',goal:'pace',style:'pace',
    target:6,rpm:6,kg:16,side:'switch',bells:1,effort:5}
  const rated=(age:number,patch:Partial<Session['sets'][number]>={},rpe:number|undefined=5):Session=>({
    started_at:days(age),rpe,sets:Array.from({length:3},()=>({reps:6,weight:16,duration_s:60,prescription:p,...patch}))
  })
  const background=Array.from({length:16},(_,i)=>rated(i+4,{prescription:{...p,movement:'snatch'}}))
  const exercise=standard.movements.find(m=>m.id==='oalc')!
  const fresh=setup({},base,background)
  assert.equal(fresh.analysis.stage.after,15)
  assert.equal(liftStage(fresh,exercise).after,0)
  const logs=[...background,rated(3),rated(3),rated(2)]
  const advanced=setup({goal:'pace',focus:'oalc',format:'minutes'},base,logs)
  assert.equal(liftStage(advanced,exercise).after,6)
  assert.equal(advanced.analysis.evidence.get('oalc')!.practice?.successes,2)
  const session=generate(advanced)
  const sport=block(session,'sport')
  const heavier={...sport,cycles:4,stations:[{id:'oalc',rpm:6,kg:20}]}
  assert.equal(withinProgression(advanced,heavier),false)
  assert.equal(withinProgression(advanced,{...heavier,cycles:3}),true)
  const examples=[rated(1,{auto_filled:true}),rated(1,{weight:null}),rated(1,{reps:5}),rated(1,{},9),{...rated(1),rpe:null}]
  for(const entry of examples){
    const c=setup({},base,[...logs,entry])
    assert.equal(liftStage(c,exercise).after,0)
    assert.ok(loadPrescription(c,exercise,c.formats.get('minutes')!).kg!<=16)
  }
  const sameDay=setup({},base,[...logs,rated(0,{reps:4}),rated(0)])
  assert.equal(sameDay.analysis.evidence.get('oalc')!.practice?.status,'missed')
})

test('adaptive sessions obey clocks and dose limits across short budgets and mixed inventories',()=>{
  let seed=0
  for(const person of [base,blankProfile('2026-03-20'),{...base,progression:'regular'}, {...base,pairs:[],singles:[24]}]){
    for(const minutes of [10,15,20,25,30,35,45,65])for(const readiness of ['low','steady','fresh']){
      const c=setup({goal:'auto',minutes,readiness,seed:seed++},person)
      const s=generate(c)
      assert.ok(sheetSeconds(s,c)<=c.seconds)
      const plan=compile(s,c.rules)
      assert.ok(validateWorkout(plan))
      assert.equal(sheetSeconds(s,c),computeTimelineDuration(buildTimeline(plan)))
      assert.deepEqual(compile(reopen(plan,c),c.rules),plan)
      const hasMain=s.blocks.some(b=>['sport','strength','conditioning'].includes(b.role))
      if(hasMain)assert.ok(secondsIn(block(s,'prep'),c)>=600)
      for(const [i,b] of s.blocks.entries()){
        assert.ok(respectsDose(c,b,s.blocks.slice(0,i)))
        if(hasMain&&b.role==='support')assert.ok(b.cycles>=2)
        if(b.role==='mobility')assert.ok(holdTotals(c,s).some(v=>v.seconds>=60))
      }
      assert.equal(matchClock(c,s).changes.length,0)
    }
  }
})

test('guided schema rejects ambiguous timing and honors custom coaching rules',()=>{
  const rules=checkRules({...standard,coaching:{...standard.coaching!,warmupMinutes:14,weeklyHoldSeconds:450}})
  const c=setup({goal:'pace'},readProfile({...base,rules}))
  const s=generate(c)
  assert.equal(secondsIn(block(s,'prep'),c),14*60)
  assert.equal(sessionTimes(c,rules.goals.find(g=>g.id===s.goal)!).prep,840)
  assert.equal(mobilityTarget(c).perSide,50)
  const invalid=structuredClone(s)
  delete block(invalid,'prep').stations[0].seconds
  assert.throws(()=>checkSheet(invalid,c.rules),/duration/)
  block(s,'sport').stations[0].seconds=30
  assert.throws(()=>checkSheet(s,c.rules),/guided/)
  assert.throws(()=>readProfile({...base,mobilityArea:'not-a-real-area'}),/mobility/)
  assert.throws(()=>readProfile({...base,priorityLift:'press'}),/sport/)
  assert.throws(()=>setup({warmupMinutes:0}),/warm-up/)
})

test('static time, measured mobility and priorities are separate and only completed dates count',()=>{
  const area='ankle'
  const subject=readProfile({...base,since:'2026-03-23',mobilityArea:undefined,
    rangeChecks:[
      {area,day:'2026-04-21',left:99,emphasis:'maintain'},
      {area,day:'2026-04-02',left:0,right:4.5,emphasis:'focus',note:'Private measurement'},
      {area,day:'2026-03-10',left:2,emphasis:'auto'}
    ]})
  const p:Prescription={role:'mobility',movement:'ankle-hold',format:'range',goal:'mobility',style:'flow',side:'switch',performed:true,bells:0,effort:4}
  const observations:Session[]=[0,1,6,7,10,14,20,27,28,29].map(age=>({
    started_at:days(age),sets:[{duration_s:80,prescription:p}]
  }))
  const c=setup({},subject,observations)
  const log=c.analysis.mobility.get(area)!
  assert.deepEqual(log.weeks.map(sideTime),['2:00','1:20','1:20','0:40'])
  assert.deepEqual(log.previousPeriod,{left:320,right:320})
  assert.equal(sideTime({left:35,right:90}),'L 0:35 · R 1:30')
  const review=rangeStatus(c.analysis,area,28)
  assert.equal(review.check?.left,0)
  assert.equal(review.remaining,10)
  assert.equal(review.emphasis,'focus')
  const session=generate(c)
  assert.equal(holdTotals(c,session)[0].key,area)
  const explicit=setup({mobilityArea:'rotation'},subject,observations)
  assert.equal(areasFor(explicit,session.blocks)[0].id,'rotation')
  assert.doesNotMatch(writeDocument(compile(session,c.rules)),/Private measurement|rangeChecks|emphasis/)
  const past={area,day:'2026-03-23',note:'baseline',emphasis:'focus'}
  const earlier=setup({},readProfile({...base,rangeChecks:[past]}))
  assert.equal(rangeStatus(earlier.analysis,area,28).due,true)
  assert.equal(rangeStatus(earlier.analysis,area,28).emphasis,'auto')
  assert.throws(()=>readProfile({...base,rangeChecks:[past,past]}),/Duplicate/)
  assert.throws(()=>readProfile({...base,rangeChecks:[{...past,note:undefined}]}),/observation/)
})

test('practice priorities require verified sport work and do not silently extend an old cycle',()=>{
  const person=readProfile({...base,priorityLift:undefined,since:'2026-04-01'})
  const p:Prescription={role:'sport',movement:'snatch',format:'minutes',goal:'pace',style:'pace',
    target:6,rpm:6,kg:12,side:'switch',bells:1,effort:5}
  const sport=(age:number,rpe?:number):Session=>({
    started_at:days(age),rpe,sets:[{reps:6,weight:12,duration_s:60,prescription:p}]
  })
  const results=[sport(14,5),sport(7,4)]
  assert.equal(setup({},person,[sport(7),sport(1,9)]).analysis.sportFocus,undefined)
  const earned=setup({},person,results)
  assert.deepEqual(earned.analysis.sportFocus,{id:'snatch',age:7,count:2,daysLeft:9,chosen:false})
  assert.equal(setup({day:'2026-04-30'},person,results).analysis.sportFocus,undefined)
  assert.equal(setup({},base,results).analysis.sportFocus?.id,'oalc')
  assert.equal(setup({},base,results).analysis.sportFocus?.chosen,true)
})

test('scaling recalculates original references once and keeps separately edited targets',()=>{
  const person=readProfile({...base,singles:[8,10,12,14,16,18,20,22,24,26,28,30,32,34,36],
    references:[{id:'oalc',kg:36},{id:'press',kg:36}]})
  const request={focus:'oalc',format:'minutes'}
  const c=setup(request,person)
  const lighter=setup({...request,scale:'light'},person)
  const s=generate(c)
  const original=block(s,'sport').stations[0]
  assert.equal(original.kg,20)
  const reduced=scaleSheet(lighter,s,c,true)
  const sport=block(reduced,'sport')
  assert.equal(sport.stations[0].kg,18)
  const explanation=explainWeight(lighter,reduced,sport,sport.stations[0])
  assert.equal(explanation.different,false)
  assert.match(explanation.lines.join(' '),/36 kg × 60% re-entry × 85% lighter scale = 18.36 kg/)
  assert.deepEqual(planClock(s),planClock(reduced))
  original.kg=16
  const manual=scaleSheet(lighter,s,c,true)
  assert.equal(block(manual,'sport').stations[0].kg,12)
  delete original.kg
  assert.equal(block(scaleSheet(lighter,s,c,true),'sport').stations[0].kg,undefined)
})

test('a shared short interval never silently accelerates a low pace',()=>{
  const q={goal:'pace',focus:'oalc',format:'easy-reps'}
  const author=setup(q)
  const s=generate(author)
  const receiver=setup(q,{...base,references:[{id:'oalc',kg:20,rpm:3}]})
  const matched=matchClock(receiver,s)
  assert.ok(matched.issues.some(note=>note.includes('too short')))
  const light=setup({...q,scale:'light'})
  const scaled=scaleSheet(light,s,author,true)
  const b=block(scaled,'sport')
  assert.equal(b.stations[0].rpm,4)
  assert.ok(respectsDose(light,b,[]))
  assert.deepEqual(planClock(scaled),planClock(s))
})

test('a longer bout per hand cannot also add weight or pace on re-entry',()=>{
  const p:Prescription={role:'sport',movement:'oalc',format:'minutes',goal:'pace',style:'pace',
    target:6,rpm:6,kg:16,side:'switch',bells:1,effort:5}
  const prior:Session={started_at:days(2),rpe:5,sets:Array.from({length:4},()=>({
    duration_s:60,reps:6,weight:16,prescription:p
  }))}
  const c=setup({goal:'pace',focus:'oalc',format:'arm-minutes'},base,[prior])
  const s=generate(c)
  const sport=block(s,'sport')
  assert.equal(c.analysis.evidence.get('oalc')?.practice?.longest,30)
  assert.equal(sport.stations[0].kg,16)
  assert.equal(withinProgression(c,{...sport,stations:[{id:'oalc',rpm:6,kg:20}]}),false)
  assert.equal(withinProgression(c,{...sport,stations:[{id:'oalc',rpm:7,kg:16}]}),false)
  assert.ok(sportTime(sport,c)<=240)
})

test('unverified detector readings, accessory-only days and an isolated old load do not promote a lift',()=>{
  const person=readProfile({...base,references:[],defaultKg:undefined})
  const p:Prescription={role:'sport',movement:'oalc',format:'minutes',goal:'pace',style:'pace',
    target:6,rpm:6,kg:16,side:'switch',bells:1,effort:5}
  const c=setup({},person,[
    {started_at:days(60),sets:[{set_label:'One-arm long cycle',weight:36,reps:6}]},
    {started_at:days(3),rpe:4,sets:[{reps:8,prescription:{...p,movement:'squat',role:'support',bells:0}}]},
    {started_at:days(1),rpe:5,sets:[{duration_s:60,reps:6,weight:16,auto_filled:true,prescription:p}]}
  ])
  assert.equal(c.analysis.successes,0)
  assert.equal(c.analysis.evidence.get('oalc')?.practice?.status,'unverified')
  assert.equal(loadPrescription(c,c.movements.get('oalc')!,c.formats.get('minutes')!).kg,undefined)
  const confirmed=setup({},person,[{started_at:days(1),rpe:5,sets:[{duration_s:60,reps:6,weight:16,auto_filled:false,prescription:p}]}])
  assert.equal(confirmed.analysis.successes,1)
  assert.equal(confirmed.analysis.evidence.get('oalc')?.practice?.status,'met')
  assert.equal(loadPrescription(confirmed,confirmed.movements.get('oalc')!,confirmed.formats.get('minutes')!).kg,16)
})

test('refitting a guided flow protects actual work even when the new time exceeds the automatic dose',()=>{
  const sheet = generate(setup())
  const resized = setup({warmupMinutes:16})
  const next = refitFlow(resized,sheet,'prep')
  assert.deepEqual(next.blocks.slice(1),sheet.blocks.slice(1))
  assert.equal(secondsIn(next.blocks[0],resized),960)
  assert.ok(sheetSeconds(next,resized)<=resized.seconds)
  assert.throws(()=>refitFlow(setup({warmupMinutes:30}),sheet,'prep'),/session is unchanged/)
  assert.equal(secondsIn(sheet.blocks[0],resized),720)
  const recovery = generate(setup({goal:'mobility',mobilityArea:'overhead'}))
  const ankle = setup({goal:'mobility',mobilityArea:'ankle'})
  const adjusted = refitFlow(ankle,recovery,'mobility')
  assert.equal(holdTotals(ankle,adjusted)[0].key,'ankle')
  assert.ok(block(adjusted,'prep').stations.some(s=>ankle.movements.get(s.id)!.patterns.includes('ankle')))
  block(recovery,'prep').locked=true
  assert.deepEqual(block(refitFlow(ankle,recovery,'mobility'),'prep'),block(recovery,'prep'))
})

test('the lift review is independent from reps, RPE, other lifts, the original timer and shared YAML',()=>{
  const request = {focus:'oalc',format:'minutes'}
  const original=setup(request)
  const s=generate(original)
  const plan=compile(s,original.rules)
  const entries=summaryForTimeline(buildTimeline(plan))
  const lifts=liftReviews(entries)
  assert.deepEqual([...lifts.keys()],['oalc',block(s,'strength').stations[0].id])
  assert.equal(lifts.get('oalc')?.quality,undefined)
  const judged=entries.map(e=>reviewedEntry(e,'oalc','form'))
  assert.equal(liftReviews(judged).get('oalc')?.quality,'form')
  assert.deepEqual(judged.map(e=>reviewedEntry(e,'oalc',undefined)),entries)
  const reps=judged.filter(e=>e.prescription?.movement==='oalc')
  assert.equal(reps[0].prescription?.restSeconds,block(s,'sport').rest)
  assert.equal(reps[0].prescription?.workSeconds,60)
  assert.equal(reps.at(-1)?.prescription?.restSeconds,undefined)
  assert.ok(judged.every(e=>e.prescription?.movement==='oalc'||!e.prescription?.quality))
  assert.doesNotMatch(writeDocument(plan),/quality:|Technique faded/)
  const rate = (quality:Prescription['quality'],seconds=60,auto=false):Session=>({
    started_at:days(3),rpe:s.effort,sets:entries.filter(e=>e.prescription?.target).map(e=>({
      reps:e.plannedReps,weight:e.plannedWeight,
      duration_s:e.prescription?.movement==='oalc'?seconds:e.durationSeconds,
      auto_filled:auto,prescription:reviewedEntry(e,'oalc',quality).prescription
    }))
  })
  const compare=(quality:Prescription['quality'],seconds?:number,auto?:boolean)=>setup(request,base,[rate(quality,seconds,auto)])
  assert.equal(compare('controlled').analysis.successes,1)
  assert.equal(compare('controlled',60,true).analysis.successes,0)
  assert.equal(compare('controlled',15).analysis.successes,0)
  assert.equal(compare('controlled',15).analysis.evidence.get('oalc')!.practice?.status,'unverified')
  for(const person of [base,{...base,progression:'regular'}]) for(const quality of ['breaks','form'] as const) {
    const c=setup(request,person,[rate(quality)])
    const last=c.analysis.evidence.get('oalc')!.practice!
    assert.equal(c.analysis.successes,0)
    assert.equal(c.analysis.recentHard,false)
    assert.equal(last.quality,quality)
    assert.equal(last.status,'missed')
    assert.equal(c.analysis.evidence.get(block(s,'strength').stations[0].id)?.practice?.status,'met')
    const revised=generate(c)
    const b=block(revised,'sport')
    assert.ok(b.rest>last.rest!)
    assert.ok(b.stations[0].kg!<=last.kg!)
    if(quality==='form') assert.ok(b.stations[0].kg!<last.kg!)
    assert.ok(sportTime(b,c)<=last.seconds)
    assert.ok(!withinProgression(c,{...b,rest:0}))
  }
})

test('timer load overrides flag heavier trials, including both bells and custom links',()=>{
  const person=readProfile({...base,progression:'regular',pairs:[4,8,12,16,20,24],defaultPairKg:20,priorityLift:'double-jerk'})
  const c=setup({goal:'pace',focus:'double-jerk',format:'minutes'},person)
  const s=generate(c)
  const pl=compile(s,c.rules)
  const groups=loadGroups(pl)
  const links=trialLinks(pl)
  assert.ok(links.get('drill-pair-jerk/2')?.has('double-jerk/2'))
  assert.deepEqual(checkTrials(links,groups,{}),[])
  const review = checkTrials(links,groups,{'double-jerk/2':'4'})
  assert.ok(review.length)
  assert.ok(review.every(v=>v.main.bells===2 && v.trial.bells===2))
  const cleared = Object.fromEntries(review.map(({trial})=>[trial.key,'']))
  assert.deepEqual(checkTrials(links,groups,{...cleared,'double-jerk/2':'4'}),[])
  assert.deepEqual(loadGroups(compile(s,c.rules)),groups)
  const moves=standard.movements.map(m=>m.id==='drill-pair-jerk'?{...m,rehearses:['double-press']}:m)
  const changed=compile(s,checkRules({...standard,movements:moves}))
  assert.equal(trialLinks(changed).has('drill-pair-jerk/2'),false)
})

test('mobility-only work prepares the selected area and meets a personalised weekly dose on either side',()=>{
  const profile=readProfile({...base,weeklyHoldSeconds:270,sessionsPerWeek:3})
  for(const area of standard.coaching!.areas){
    for(const seed of [0,5,21]){
      const c=setup({goal:'mobility',mobilityArea:area.id,minutes:20,seed},profile)
      const s=generate(c)
      const preparation=block(s,'prep').stations.map(st=>c.movements.get(st.id)!)
      assert.ok(preparation.some(m=>m.prepare==='pulse'))
      assert.ok(preparation.filter(m=>m.prepare!=='pulse').every(m=>area.warmup?.includes(m.id)),area.id)
      const topic=holdTotals(c,s)[0]
      assert.equal(topic.key,area.id)
      assert.equal(topic.seconds,90)
      const movements=block(s,'mobility').stations.map(st=>c.movements.get(st.id)!)
      assert.ok(movements.some(m=>m.range?.area===area.id && m.range?.mode==='control'))
      assert.deepEqual(reopen(compile(s,c.rules),c).blocks,s.blocks)
    }
  }
  assert.throws(()=>readProfile({...profile,weeklyHoldSeconds:30}),/weeklyHoldSeconds|60/)
  const c=setup({goal:'mobility',mobilityArea:'rack-reach',minutes:20},{...profile,sessionsPerWeek:1,weeklyHoldSeconds:600})
  assert.equal(holdTotals(c,generate(c))[0].seconds,180)
})

test('a sparse rack cannot turn a single confirmed session into an unbounded load increase',()=>{
  const profile=readProfile({...base,singles:[4,8,16,24,32],references:[{id:'oalc',kg:40}]})
  const rated=(age:number,kg=16):Session=>({
    started_at:days(age),rpe:5,sets:Array.from({length:3},()=>({
      duration_s:60,reps:6,weight:kg,prescription:{role:'sport',movement:'oalc',format:'minutes',goal:'pace',style:'pace',
        target:6,rpm:6,kg,side:'switch',bells:1,effort:5}
    }))
  })
  const load=(person:Athlete,...entries:Session[])=>{
    const c=setup({goal:'pace',format:'minutes',focus:'oalc'},person,entries)
    const s=generate(c), b=block(s,'sport')
    const result=loadPrescription(c,c.movements.get('oalc')!,c.formats.get(b.format)!)
    assert.equal(b.stations[0].kg,result.kg)
    return {...result,lines:explainWeight(c,s,b,b.stations[0]).lines}
  }
  const sparse=load(profile,rated(5),rated(2))
  assert.equal(sparse.kg,16)
  assert.equal(sparse.limitReason,'gap')
  assert.match(sparse.lines.join(' '),/next size .*24 kg.*10% limit/)
  const fine=readProfile({...profile,singles:[8,16,17.5,18,20,22,24]})
  assert.equal(load(fine,rated(2),rated(2)).kg,16)
  assert.equal(load(fine,rated(4),rated(2)).kg,17.5)
  assert.equal(load(fine,rated(6),rated(4),rated(2,17.5)).kg,17.5)
  assert.equal(load(fine,rated(6),rated(4,17.5),rated(2,17.5)).kg,18)
  assert.equal(load({...fine,maxIncreasePercent:0},rated(4),rated(2)).kg,16)
  assert.equal(load({...profile,maxIncreasePercent:50},rated(4),rated(2)).kg,24)
  const varied=rated(2)
  varied.sets[0].weight=24
  assert.equal(load(fine,rated(4),varied).kg,16)
  assert.equal(load({...profile,singles:[24,32]},rated(4),rated(2)).kg,undefined)
})

test('a favourite lift without enough recovery cannot crowd out a feasible candidate',()=>{
  const failed:Session={started_at:days(3),rpe:5,sets:[{duration_s:60,reps:6,weight:16,prescription:{
    role:'sport',movement:'oalc',format:'minutes',goal:'pace',style:'pace',target:6,rpm:6,kg:16,
    side:'switch',bells:1,effort:5,workSeconds:60,restSeconds:900,quality:'breaks'
  }}]}
  const c=setup({goal:'pace',format:'minutes'},base,[failed])
  const s=generate(c)
  assert.ok(block(s,'sport').stations.every(st=>st.id!=='oalc'))
  assert.ok(sheetSeconds(s,c)<=c.seconds)
  assert.throws(()=>generate(setup({...c.request,focus:'oalc'},base,[failed])))
  const noLightBells=readProfile({...base,singles:[16,24],pairs:[],references:[{id:'oalc',kg:16},{id:'snatch',kg:32}],preferred:['oalc']})
  const other=setup({goal:'pace',format:'minutes'},noLightBells)
  assert.equal(block(generate(other),'sport').stations[0].id,'snatch')
})

test('a short day can use a separate range session or an extension without shrinking its work or rest',()=>{
  const c=setup({goal:'pace',focus:'oalc',minutes:20})
  const s=generate(c)
  const before=structuredClone(s)
  assert.ok(!block(s,'mobility'))
  const {area,together,practice,total}=mobilityOptions(c,s)!
  assert.ok(together && practice)
  assert.ok(together.request.minutes>20)
  assert.ok(total<=together.request.minutes*60)
  assert.deepEqual(together.sheet.blocks.slice(0,-1),s.blocks)
  assert.equal(holdTotals(c,together.sheet)[0].key,area.id)
  const separate=setup(practice)
  const range=generate(separate)
  assert.equal(holdTotals(separate,range)[0].key,area.id)
  assert.deepEqual(range.blocks.map(b=>b.role),['prep','mobility'])
  assert.ok(sheetSeconds(range,separate)<=separate.seconds)
  assert.equal(mobilityOptions(separate,range),undefined)
  assert.deepEqual(s,before)
})

test('a two-visit week can fit a full unilateral pairing using spare time without charging transitions as holds',()=>{
  const personal=readProfile({...base,singles:[],pairs:[],sessionsPerWeek:2,mobilityArea:'ankle'})
  const c=setup({goal:'engine',minutes:30},personal)
  const session=generate(c)
  assert.equal(holdTotals(c,session)[0].seconds,180)
  assert.ok(secondsIn(block(session,'mobility'),c)<=540)
  assert.ok(sheetSeconds(session,c)<=1800)
  const revised=setup({...c.request,mobilityArea:'hip-extension'},personal)
  const updated=refitFlow(revised,session,'mobility')
  assert.deepEqual(block(updated,'conditioning'),block(session,'conditioning'))
  assert.equal(holdTotals(revised,updated)[0].key,'hip-extension')
  assert.ok(sheetSeconds(updated,revised)<=1800)
})

test('a wider unloaded trial may overlap a loaded one without invalidating the same clock',()=>{
  const moves=standard.movements.map(m=>m.id==='shadow-lunge'?{...m,rehearses:['lunge','goblet']}:m)
  const athlete=readProfile({...base,rules:{...standard,movements:moves},references:[{id:'goblet',kg:24}]})
  const c=setup({goal:'engine',focus:'goblet',minutes:50},athlete)
  const old=generate(c)
  const after=structuredClone(old)
  const pair=block(after,'conditioning')
  const f=c.formats.get('easy-pair')!
  Object.assign(pair,{format:f.id,cycles:2,rest:f.rest,work:f.work,repWave:undefined,
    stations:['goblet','lunge'].map(id=>prescribe(c,c.movements.get(id)!,f))})
  const updated=followMain(c,old,after)
  const prep=block(updated,'prep')
  assert.ok(prep.stations.some(s=>s.id==='shadow-lunge'))
  assert.ok(prep.stations.some(s=>s.id==='drill-squat'))
  const result=matchClock(c,updated)
  assert.deepEqual(result.issues,[])
  assert.deepEqual(block(result.result,'prep').stations,prep.stations)
})

test('a change in load keeps the effective pace and previous recovery even when the new stage shortens rest',()=>{
  const athlete=readProfile({...base,singles:[8,12,16,20,22,24,28,32],references:[{id:'oalc',kg:36,rpm:8}]})
  const rated=(age:number,movement:string,kg=22):Session=>({
    started_at:days(age),rpe:5,sets:Array.from({length:3},(_,i)=>({
      duration_s:90,reps:8,weight:kg,prescription:{role:'sport',movement,format:'ninety',goal:'pace',style:'pace',
        target:8,rpm:5.33,kg,side:'switch',bells:1,effort:6,workSeconds:90,restSeconds:i<2 ? 120 : undefined}
    }))
  })
  const background=Array.from({length:16},(_,i)=>rated(i+8,'snatch',16))
  const logs=[...background,...Array.from({length:5},(_,i)=>rated(i+2,'oalc'))]
  const request={goal:'pace',focus:'oalc',format:'ninety'}
  const c=setup(request,athlete,logs)
  assert.equal(c.analysis.stage.after,15)
  const session=generate(c)
  const b=block(session,'sport')
  const s=b.stations[0]
  assert.equal(s.kg,24)
  assert.equal(b.rest,120)
  assert.equal(withinProgression(c,{...b,rest:105}),false)
  assert.match(doseIssue(c,{...b,rest:105},[])!,/Allow at least 2:00/)
  assert.match(progressNote(c,b,s)!,/more weight.*4:30 of work/)
  assert.match(doseIssue(c,{...b,stations:[{...s,rpm:8}]},[])!,/more weight and a faster target pace/)
  const targets=summaryForTimeline(buildTimeline(compile(session,standard))).filter(t=>t.prescription?.role==='sport')
  assert.ok(targets.length>=2)
  assert.ok(targets.every(t=>t.plannedReps===8 && t.prescription?.rpm===5.33))
  assert.equal(withinProgression(c,{...b,cycles:1,work:[60,90]}),false)
  const repeat=setup(request,athlete,[...logs,rated(1,'oalc',24)])
  const next=block(generate(repeat),'sport')
  assert.equal(next.stations[0].kg,24)
  assert.equal(next.rest,105)
  assert.match(progressNote(repeat,next,next.stations[0])!,/shorter rest/)
  assert.ok(next.cycles<=3)
})

test('verified ladders compare peak to peak and keep earlier logs with two-decimal cadence usable',()=>{
  const logs:Session[]=[{
    started_at:days(2),rpe:5,sets:[30,60,90].map((duration_s,i)=>({
      duration_s,reps:[2,6,8][i],weight:16,prescription:{role:'sport',movement:'oalc',format:'up-ladder',
        goal:'pace',style:'pace',target:[2,6,8][i],rpm:[4,6,5.33][i],kg:16,side:'switch',bells:1,effort:6,
        workSeconds:duration_s,restSeconds:105}
    }))
  }]
  const c=setup({goal:'pace',focus:'oalc'},base,logs)
  const proposed:Block={role:'sport',format:'up-ladder',cycles:1,work:[30,60,90],rest:105,transition:30,
    stations:[{id:'oalc',rpm:6,kg:18}],locked:false}
  assert.equal(withinProgression(c,proposed),true)
  assert.equal(withinProgression(c,{...proposed,stations:[{id:'oalc',rpm:7,kg:18}]}),false)
  for(const s of logs[0].sets) delete s.prescription!.workSeconds
  logs[0].sets=Array.from({length:3},()=>logs[0].sets[2])
  const legacy=setup({},base,logs)
  const repeated={...proposed,format:'ninety',work:[90],cycles:3}
  assert.equal(withinProgression(legacy,repeated),true)
  assert.equal(withinProgression(legacy,{...repeated,stations:[{id:'oalc',rpm:7,kg:18}]}),false)
})

test('only comparable historical sets anchor working weight, pace and reps, including inside mixed sessions',()=>{
  const past=(age:number,round_label:string,weight:number,extra:Partial<Session['sets'][number]>={}):Session=>({
    title:'Test week',started_at:days(age),rpe:4,sets:[{round_label,set_label:'One-arm clean',weight,reps:18,duration_s:60,...extra}]
  })
  const eligible=[past(9,'Working set',20),past(7,'Contest practice',24)]
  const special=[past(4,'Warm-up',12),past(3,'Gloves',10),past(2,'1 RM',40),past(1,'Próba maksymalna',42)]
  for(const entry of special) entry.sets[0].reps=2
  eligible[0].sets.push({...special[1].sets[0],round_label:'Ramp-up'})
  const person=readProfile({...base,defaultKg:undefined,references:[{id:'clean',sessions:4,observedKg:36}]})
  const request={goal:'pace',focus:'clean',format:'minutes'}
  const c=setup(request,person,[...eligible,...special])
  const m=c.movements.get('clean')!
  const info=c.analysis.evidence.get('clean')!
  assert.equal(info.sessions,6)
  assert.equal(info.loadSessions,2)
  assert.equal(info.rpm,18)
  assert.equal(info.reps,18)
  assert.equal(info.kg,24)
  assert.deepEqual(info.loadRange,[20,24])
  assert.deepEqual([...info.skipped.values()],[2,1,2])
  assert.deepEqual(info.recordedKg,[10,12,20,24,40,42])
  assert.equal(c.analysis.successes,2)
  const session=generate(c)
  const sport=block(session,'sport')
  const note=explainWeight(c,session,sport,sport.stations[0])
  assert.match(note.lines.join(' '),/2 working sessions/)
  assert.match(note.lines.join(' '),/Modified grip \(1 set\)/)
  assert.doesNotMatch(writeDocument(compile(session,c.rules)),/Modified grip|Warm-up and ramp sets|Próba maksymalna/)
  const only=setup(request,person,special)
  assert.equal(loadPrescription(only,m,c.formats.get('minutes')!).ref.kg,undefined)
  assert.equal(withEstimates(person,only.analysis).references[0].observedKg,undefined)
  assert.equal(withEstimates(person,c.analysis).references[0].observedKg,24)
  assert.equal(person.references[0].observedKg,36)
  const manual=setup(request,{...person,references:[{id:'clean',kg:18}]},special)
  assert.equal(loadPrescription(manual,m,c.formats.get('minutes')!).ref.kg,18)
  const custom=setup(request,readProfile({...person,rules:{...standard,policy:{...standard.policy,referenceFilters:[]}}}),special)
  assert.equal(custom.analysis.evidence.get('clean')!.loadSessions,4)
  const planned=setup(request,person,[past(1,'Test',20,{prescription:{movement:'clean',style:'pace',
    target:18,format:'minutes',goal:'pace',effort:5,role:'sport',bells:1,kg:20,rpm:18}})])
  assert.equal(planned.analysis.evidence.get('clean')!.practice?.status,'met')
  assert.equal(planned.analysis.evidence.get('clean')!.skipped.size,0)
})

test('automatic format choice can protect a repeatable load, while deliberate easy work and poor recovery take priority',()=>{
  const person=readProfile({...blankProfile('2026-03-20'),minutes:45,goal:'mixed',singles:[8,10,12,14,16,18,20,22,24,26,28,30],
    defaultKg:20,preferred:['press'],references:[{id:'press',kg:34},{id:'oalc',kg:32}],priorityLift:'oalc'})
  const rated=(age:number,rpe=5):Session=>({started_at:days(age),rpe,sets:Array.from({length:4},(_,i)=>({
    duration_s:90,reps:2,weight:20,prescription:{role:'strength',movement:'press',format:'press-ninety',goal:'mixed',
      style:'clock',target:2,kg:20,side:i%2?'left':'right',bells:1,effort:5,workSeconds:90,restSeconds:0}
  }))})
  const press=(athlete:Athlete,patch:Partial<Request>={},prior=rated(4))=>{
    const c=setup({focus:'press',seed:4,...patch},athlete,[prior])
    return block(generate(c),'strength').stations[0].kg
  }
  const without=readProfile({...person,rules:{...standard,policy:{...standard.policy,rackGapPenalty:0}}})
  assert.equal(press(without),18)
  assert.equal(press(person),20)
  assert.equal(press(person,{format:'press-easy'}),18)
  assert.equal(press(person,{},rated(1,9)),press(without,{},rated(1,9)))
  assert.ok(press(person,{},rated(1,9))!<18)
})

test('split strength and conditioning work spends a single stage allowance, including on a shared clock',()=>{
  const c=setup({focus:'press',format:'press-minutes'})
  const sheet=generate(c)
  const press={...block(sheet,'strength'),cycles:2}
  const double={...press,stations:[{id:'double-press',reps:2,kg:8}]}
  assert.equal(c.analysis.stage.pressSets,3)
  assert.ok(respectsDose(c,double,[]))
  assert.ok(respectsDose(c,{...double,cycles:1},[press]))
  assert.match(doseIssue(c,double,[press])!,/4 sets per side.*3 across all strength blocks/)
  const second={...press,stations:[{id:'kneeling-press',reps:2,kg:8}]}
  const split={...sheet,blocks:[press,second]}
  const proposal=matchClock(c,split)
  assert.deepEqual(proposal.issues,[])
  assert.match(proposal.warnings.join(' '),/4 sets per side/)
  assert.deepEqual(planClock(proposal.result),planClock(split))
  const locked=matchClock(c,{...split,blocks:[press,{...second,locked:true}]})
  assert.match(locked.warnings.join(' '),/4 sets per side/)
  assert.deepEqual(locked.result.blocks[1],{...second,locked:true})
  const unavailable=matchClock(c,{...sheet,blocks:[press,double]})
  assert.match(unavailable.issues.join(' '),/No matching swap for Double strict press/)
  assert.match(unavailable.warnings.join(' '),/4 sets per side/)
  const cardio:Block={role:'conditioning',format:'base-continuous',cycles:1,work:[240],rest:0,transition:60,
    stations:[{id:'march'}],locked:false}
  assert.ok(respectsDose(c,{...cardio,work:[180]},[press,cardio]))
  assert.match(doseIssue(c,cardio,[press,cardio])!,/8:00.*7:00 across all conditioning blocks/)
})

test('a second alternating lift is work, including for a less practised lift during re-entry',()=>{
  const logs:Session[]=[8,6,3].map(age=>({
    started_at:days(age),rpe:5,sets:Array.from({length:3},()=>({
      duration_s:60,reps:6,weight:16,prescription:{role:'sport',movement:'oalc',format:'minutes',
        goal:'pace',style:'pace',target:6,rpm:6,kg:16,side:'switch',bells:1,effort:5,
        workSeconds:60,restSeconds:75}
    }))
  }))
  const c=setup({goal:'pace',focus:'oalc'},base,logs)
  assert.equal(c.analysis.stage.sportSeconds,420)
  assert.equal(liftStage(c,c.movements.get('jerk')!).sportSeconds,300)
  const pair:Block={role:'sport',format:'two-lifts',cycles:3,work:[60],rest:75,transition:120,
    stations:[{id:'oalc',rpm:6,kg:16},{id:'jerk',rpm:6,kg:12}],locked:false}
  assert.match(doseIssue(c,pair,[])!,/alternating block at or below 5:00/)
  assert.ok(respectsDose(c,{...pair,cycles:2},[]))
  const fresh={...pair,format:'minutes',stations:pair.stations.slice(1)}
  assert.ok(respectsDose(c,{...fresh,cycles:2},[fresh]))
  assert.match(doseIssue(c,fresh,[fresh])!,/5:00 of work across all GS blocks/)
  assert.ok(respectsDose(c,fresh,[{...fresh,stations:pair.stations.slice(0,1)}]))
})

test('splitting a lift cannot stack volume steps or hide simultaneous changes of pace and weight',()=>{
  const logs:Session[]=[{
    started_at:days(3),rpe:5,sets:Array.from({length:3},()=>({
      duration_s:60,reps:6,weight:16,prescription:{role:'sport',movement:'oalc',format:'minutes',
        goal:'pace',style:'pace',target:6,rpm:6,kg:16,side:'switch',bells:1,effort:5,
        workSeconds:60,restSeconds:75}
    }))
  }]
  const c=setup({goal:'pace',focus:'oalc'},base,logs)
  const first:Block={role:'sport',format:'minutes',cycles:2,work:[60],rest:75,transition:120,
    stations:[{id:'oalc',rpm:6,kg:16}],locked:false}
  const another={...first,cycles:3}
  assert.ok(respectsDose(c,first,[first]))
  assert.match(progressNote(c,first,first.stations[0],[first])!,/3:00 of work to 4:00/)
  assert.match(doseIssue(c,another,[first])!,/5:00 of work exceeds.*4:00/)
  assert.ok(respectsDose(c,another,[{...first,stations:[{id:'snatch',rpm:6,kg:12}]}]))
  const heavier={...first,stations:[{id:'oalc',rpm:6,kg:18}]}
  const faster={...first,cycles:1,stations:[{id:'oalc',rpm:8,kg:16}]}
  assert.ok(respectsDose(c,heavier,[]))
  assert.ok(respectsDose(c,faster,[]))
  assert.match(doseIssue(c,faster,[heavier])!,/faster target pace and more weight/)
  assert.equal(progressNote(c,faster,faster.stations[0],[heavier]),undefined)
  assert.match(doseIssue(c,first,[heavier])!,/4:00 of work exceeds.*3:00/)
})

test('a manual insertion honours the goal order, available time and existing lifts before the range block',()=>{
  const c=setup({focus:'oalc',format:'minutes'})
  const sheet=generate(c)
  const old=structuredClone(sheet)
  assert.equal(sheet.blocks.at(-1)?.role,'mobility')
  assert.equal(insertionIndex(c,'prep',sheet),1)
  assert.equal(insertionIndex(c,'strength',sheet),3)
  assert.equal(insertionIndex(c,'mobility',sheet),sheet.blocks.length)
  const i=insertionIndex(c,'support',sheet)
  assert.equal(i,sheet.blocks.length-1)
  const extra=newBlock(c,'support',sheet)
  assert.equal(extra.role,'support')
  assert.ok(extra.stations.every(m=>!sheet.blocks.some(b=>b.stations.some(s=>s.id===m.id))))
  assert.deepEqual(old,sheet)
  sheet.blocks.splice(i,0,extra)
  assert.ok(sheetSeconds(sheet,c)<=c.seconds)
  assert.deepEqual(compile(reopen(compile(sheet,c.rules),c),c.rules),compile(sheet,c.rules))
  const pressFirst={...old,goal:'press',blocks:[block(old,'prep'),block(old,'sport'),block(old,'mobility')]}
  assert.equal(insertionIndex(c,'strength',pressFirst),1)
  assert.equal(insertionIndex(c,'conditioning',pressFirst),2)
})

test('adding the first main block previews a full warm-up and a matching purpose without silently retiming a shared introduction',()=>{
  const c=setup({goal:'mobility',minutes:45})
  const original=generate(c)
  const before=compile(original,c.rules)
  const {sheet,added,seconds,warmup,index}=previewAddition(c,original,'strength')
  assert.equal(index,1)
  assert.equal(warmup,360)
  assert.equal(secondsIn(block(sheet,'prep'),c),720)
  assert.equal(block(sheet,'prep').transition,60)
  assert.equal(seconds,sheetSeconds(original,c)+added)
  assert.equal(seconds,sheetSeconds(sheet,c))
  assert.equal(sheet.customOrder,true)
  const plan=compile(sheet,c.rules)
  assert.match(plan.description,/Strength/)
  assert.doesNotMatch(plan.description,/without a strength/)
  assert.deepEqual(compile(reopen(plan,c),c.rules),plan)
  const legacy={...plan,description:before.description}
  assert.deepEqual(compile(reopen(legacy,c),c.rules),legacy)
  assert.throws(()=>reopen({...plan,description:'Unrecognised changes'},c))
  const removed=followMain(c,sheet,{...sheet,blocks:sheet.blocks.filter(b=>b.role!=='strength')})
  assert.equal(compile(removed,c.rules).description,before.description)
  const refitted=refitFlow(c,sheet,'prep')
  assert.equal(secondsIn(block(refitted,'prep'),c),720)
  assert.deepEqual(compile(original,c.rules),before)
  const shared=previewAddition(c,original,'strength',true)
  assert.equal(shared.warmup,0)
  assert.equal(block(shared.sheet,'prep').transition,block(original,'prep').transition)
  const explicit=setup({goal:'mobility',minutes:45,warmupMinutes:8})
  assert.equal(previewAddition(explicit,generate(explicit),'sport').warmup,0)
  block(original,'prep').locked=true
  assert.deepEqual(block(previewAddition(c,original,'conditioning').sheet,'prep'),block(original,'prep'))
})

test('band preferences match overhead work and respect today’s equipment, exclusions and practice time',()=>{
  const preferred = ['band-pass-through','band-behind-back']
  const person=readProfile({...base,equipment:['band'],preferred:[...base.preferred,...preferred]})
  const request = {focus:'oalc',format:'minutes'}
  const c = setup(request,person)
  const sheet = generate(c)
  checkSheet(sheet,c.rules)
  const prep = block(sheet,'prep')
  const ids = prep.stations.map(s=>s.id)
  for(const id of preferred) assert.ok(ids.includes(id),ids.join(', '))
  assert.equal(ids.indexOf(preferred[0])+1,ids.indexOf(preferred[1]))
  assert.ok(c.movements.get(ids.at(-1)!)!.rehearses?.includes('oalc'))
  assert.equal(secondsIn(prep,c),c.rules.coaching!.warmupMinutes*60)
  const back=ids.indexOf('band-behind-back')
  assert.ok(alternatives(c,prep,back).some(m=>m.id==='band-pull-apart'))
  for (const other of [setup({...request,rack:{singles:base.singles,pairs:base.pairs,equipment:[]}},person),
    setup(request,{...person,excluded:preferred})]) {
    const next=block(generate(other),'prep')
    assert.ok(!next.stations.some(s=>preferred.includes(s.id)))
  }
  assert.deepEqual(person.equipment,['band'])
})
