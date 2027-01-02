import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTimeline, computeTimelineDuration, continuousTimeline } from '../src/lib/timer/lib/timeline'
import { normalizePlan } from '../src/lib/timer/lib/workoutPlan'
import { drillList } from '../src/lib/timer/lib/drills'
import { summaryForTimeline } from '../src/lib/timer/lib/workoutSummary'
import { completedEntries } from '../src/lib/stats/circuit'
import { workoutTotals } from '../src/lib/stats/totals'

const layer = {style:'flow',role:'mobility',formatId:'range',label:'Mobility',repetitions:1}
const lat = {label:'Lat stretch',movementId:'lat',workSeconds:40,restSeconds:10}
const right = {label:'Hip · Right',movementId:'hip',workSeconds:30,side:'right',cue:'Right knee'}
const left = {...right,label:'Hip · Left',side:'left',cue:'Left knee'}
const warmup = {...layer,label:'Preparation',role:'prep',formatId:'warmup',transitionAfterSeconds:45,
  sets:[{movementId:'march',label:'March',workSeconds:60,restSeconds:10},
    {movementId:'drill',label:'Trial',workSeconds:60,side:'switch',plannedReps:4,weight:14,bells:1}]}
const sport = {label:'Pace',role:'sport',style:'pace',formatId:'minutes',repetitions:3,restAfterSeconds:15,
  sets:[{label:'Long cycle',movementId:'oalc',workSeconds:60,plannedReps:6,bells:1,repCounterMode:'lockout'}]}
const range = {...layer,sets:[lat,lat,lat,right,left,right,left]}
const plan = {wod:{version:1,goal:'mixed',effort:5,firstSide:'right'},preStartSeconds:10,
  rounds:[warmup,sport,range]}
const phases = (config:unknown) => buildTimeline(normalizePlan(config))
const guided = phases(plan)
const flow = continuousTimeline(guided)

test('continuous blocks preserve the full clock including gaps, actual rounds, transitions and counting',()=>{
  assert.equal(computeTimelineDuration(flow),computeTimelineDuration(guided))
  assert.deepEqual(flow.map((p: {label:string,duration:number})=>[p.label,p.duration]),[
    ['Prepare',10],['Warm-up',130],['Transition to Pace',45],
    ['Long cycle · Round 1/3',60],['Round rest · Pace',15],['Long cycle · Round 2/3',60],
    ['Round rest · Pace',15],['Long cycle · Round 3/3',60],['Transition to Mobility',15],['Mobility',270]
  ])
  assert.equal(flow[1].metadata.repCounterEnabled,false)
  assert.equal(flow[3].metadata.repCounterEnabled,true)
  assert.equal(flow[3],guided.find(p=>p.roundIndex===1 && p.type==='work'))
  assert.equal(drillList(flow[1].metadata.drills)[1].dose,'4 total · 2/side · 14 kg')
  const rows=drillList(flow.at(-1)!.metadata.drills)
  assert.deepEqual(rows.map(d=>[d.name,d.dose]),[['Lat stretch','3 × 40 s'],['Hip','2 × 30 s per side']])
  assert.deepEqual(rows[1].cues,['Right · Right knee','Left · Left knee'])
  assert.deepEqual(guided.filter(p=>p.roundIndex===2 && p.type==='work').map(p=>p.label),[
    'Lat stretch · Set 1/3','Lat stretch · Set 2/3','Lat stretch · Set 3/3',
    'Hip · Right · Set 1/2','Hip · Left · Set 1/2','Hip · Right · Set 2/2','Hip · Left · Set 2/2'
  ])
  assert.equal(guided[1].label,'March')
})

test('retain manual timers, cues, counters and single intervals in guided form',()=>{
  for (const config of [{...plan,wod:undefined},...[
    [lat],[lat,{...lat,repCounterMode:'swing'}],[lat,{...lat,targetRpm:6}],
    [lat,{...lat,announcements:[{atSeconds:2,text:'Breathe'}]}],
    [{...lat,restAnnouncements:[{atSeconds:2,text:'Reset'}]},lat],
    [lat,{...lat,tasks:[{label:'Lift',plannedReps:2}]}]
  ].map(sets=>({...plan,rounds:[{...layer,sets}]}))]) {
    const original=phases(config)
    assert.equal(continuousTimeline(original),original)
  }
  const mixed = phases({...plan,rounds:[{...layer,sets:[right,left,right,{...left,workSeconds:50},lat,{...lat,cue:'New cue'}]}]})
  assert.equal(drillList(continuousTimeline(mixed)[1].metadata.drills).length,5)
})

test('continuous logging credits only confirmed holds and keeps unassigned seconds on the clock once',()=>{
  const entries = summaryForTimeline(flow)
  assert.equal(new Set(entries.map(row=>row.id)).size,entries.length)
  assert.deepEqual(entries.filter(r=>r.phaseIndex===1).map(r=>r.plannedWeight),[null,14])
  assert.equal(entries.find(r=>r.prescription?.movement==='oalc')?.phaseIndex,3)
  const holds=entries.filter(r=>r.phaseIndex===flow.length-1)
  assert.equal(holds.length,7)
  const seconds=flow.map((p: {duration:number})=>p.duration)
  seconds[seconds.length-1]=70
  holds[0].prescription!.performed=true
  holds[3].prescription!.performed=true
  holds[3].loggedSeconds=15
  const logged=completedEntries(holds,seconds)
  assert.equal(logged[0].durationSeconds,40)
  assert.equal(logged[1].durationSeconds,undefined)
  assert.equal(logged[3].durationSeconds,15)
  assert.equal(logged.at(-1)?.prescription?.clock,true)
  assert.equal(logged.at(-1)?.durationSeconds,15)
  const totals=workoutTotals(logged.map(row=>({duration_s:row.durationSeconds,prescription:row.prescription})))
  assert.equal(totals.totalSets,2)
  assert.equal(totals.totalWorkSeconds,70)
  holds[3].loggedSeconds=31
  assert.throws(()=>completedEntries(holds,seconds),/seconds/)
  assert.ok(completedEntries(entries.filter(r=>r.phaseIndex===1),[10,0]).every(r=>!r.durationSeconds))
})
