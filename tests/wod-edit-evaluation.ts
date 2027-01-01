import assert from 'node:assert/strict'
import { mainRoles, type Role, type Sheet } from '../src/lib/wod/model'
import { blankProfile, readProfile, requestFor, standard } from '../src/lib/wod/profile'
import { context, roles, type Context } from '../src/lib/wod/prescribe'
import { generate } from '../src/lib/wod/generate'
import { compile, secondsIn, sheetSeconds, type WodPlan } from '../src/lib/wod/plan'
import { previewAddition, reopen } from '../src/lib/wod/edit'
import { matchClock } from '../src/lib/wod/adapt'
import { respectsDose } from '../src/lib/wod/coaching'
import { explainWeight, holdTotals } from '../src/lib/wod/explain'
import { buildTimeline, computeTimelineDuration } from '../src/lib/timer/lib/timeline'
import { normalizePlan } from '../src/lib/timer/lib/workoutPlan'
import { validateWorkout } from '../src/lib/timer/lib/validateWorkout'

// No account, external log, or real calendar is involved. Keep the fixture
// deliberately uneven so that a prohibited movement cannot hide in a drill.
const day='2026-03-20'
const history={now:new Date(day+'T12:00:00').getTime(),planned:[],completed:[]}
const empty=blankProfile('2026-03-01')
const equipment={
  ...empty,singles:[4,8,12,16,20,24,28,32],pairs:[8,12,16],defaultKg:20,defaultPairKg:12,
  equipment:['wheel','band'],excluded:['swing','jerk','pull-up','plank','goblet']
}
const timeline=(plan:WodPlan)=>buildTimeline(normalizePlan(plan))
const phases=(plan:WodPlan)=>timeline(plan).map(t=>[t.type,t.duration])
const totals={automatic:0,explicit:0,insertions:0,manualOverTime:0,manualOverDose:0}

function check(c:Context,sheet:Sheet,label:string,manual=false) {
  const plan=compile(sheet,c.rules)
  assert.ok(validateWorkout(plan),label)
  assert.deepEqual(compile(reopen(plan,c),c.rules),plan,label)
  const seconds=sheetSeconds(sheet,c)
  assert.equal(computeTimelineDuration(timeline(plan)),seconds,label)
  const proposal=matchClock(c,sheet)
  assert.deepEqual(phases(compile(proposal.result,c.rules)),phases(plan),label)
  const exceeded=sheet.blocks.some((b,i)=>!respectsDose(c,b,sheet.blocks.slice(0,i)))
  // Edits can intentionally go beyond a limit. They must still compile,
  // survive a round trip, and never shorten the partner's clock.
  if (manual) {
    totals.manualOverTime+=Number(seconds>c.seconds)
    totals.manualOverDose+=Number(exceeded)
    return
  }
  assert.deepEqual(proposal.changes,[],label)
  assert.deepEqual(proposal.issues,[],label)
  assert.ok(!exceeded && seconds<=c.seconds,label)
  if (sheet.blocks.some(b=>mainRoles.some(role=>role===b.role))) {
    const first=sheet.blocks[0]
    assert.ok(first.role==='prep' && secondsIn(first,c)>=600,label)
  }
  if (sheet.blocks.some(b=>b.role==='mobility')) {
    assert.ok(holdTotals(c,sheet).some(t=>t.seconds>=60),label)
  }
  for (const b of sheet.blocks) for (const s of b.stations) {
    const m=c.movements.get(s.id)!
    assert.ok(c.usable.some(move=>move.id===m.id),label)
    if (m.bells) assert.equal(explainWeight(c,sheet,b,s).suggested,s.kg,label)
  }
}

for (const setup of [equipment,{...equipment,progression:'regular'},empty,{...empty,singles:[24]}]) {
  const person=readProfile(setup)
  for (const minutes of [10,15,20,25,30,34,35,40,45,50,60,90,120]) {
    for (const ready of standard.readiness) for (const scale of standard.scales) {
      const request={...requestFor(person,day),goal:'auto',minutes,readiness:ready.id,scale:scale.id,seed:totals.automatic++}
      const c=context(person,request,history)
      check(c,generate(c),'automatic '+totals.automatic)
    }
  }
}

for (const progression of standard.progressions) for (const goal of standard.goals) {
  const person=readProfile({...equipment,progression:progression.id})
  for (const ready of standard.readiness) for (const scale of standard.scales) {
    const request={...requestFor(person,day),goal:goal.id,minutes:60,readiness:ready.id,scale:scale.id,seed:++totals.explicit}
    const c=context(person,request,history)
    const original=generate(c)
    const label=[progression.id,goal.id,ready.id,scale.id].join('/')
    check(c,original,label)
    for (const role of Object.keys(roles) as Role[]) {
      const {sheet:result,seconds,added}=previewAddition(c,original,role)
      assert.equal(seconds,added+sheetSeconds(original,c),label)
      if (mainRoles.some(r=>r===role)) assert.ok(secondsIn(result.blocks[0],c)>=600,label)
      if (original.blocks.at(-1)?.role==='mobility') assert.equal(result.blocks.at(-1)?.role,'mobility',label)
      check(c,result,label+' + '+role,true)
      totals.insertions++
    }
  }
}
console.table(totals)
