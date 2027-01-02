import { completedSession } from './wod-session'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyse, observedEquipment, observedReferences } from '../src/lib/wod/history'
import { matchClock, sameClockSwaps } from '../src/lib/wod/adapt'
import { sessionProfile } from '../src/lib/wod/portable'
import { generate, notesFor } from '../src/lib/wod/generate'
import { blockVolume, checkSheet, compile, secondsIn, sheetSeconds } from '../src/lib/wod/plan'
import { ExtraTimeNeeded, changeFormat, newBlock, reopen, reroll, scaleSheet, swap } from '../src/lib/wod/edit'
import { alternatives, context, createContextBuilder, prescribe, referenceFor, setTarget } from '../src/lib/wod/prescribe'
import {
  allowed, blankProfile, checkRules, matches, openClock, parseDocument,
  readProfile, readSizes, requestFor, standard, writeDocument
} from '../src/lib/wod/profile'
import { localDate, mainRoles, type Athlete, type History, type Prescription, type Request, type Session, type SetLog } from '../src/lib/wod/model'
import { summaryForTimeline } from '../src/lib/timer/lib/workoutSummary'
import { buildTimeline, computeTimelineDuration } from '../src/lib/timer/lib/timeline'
import { computePlanTotals } from '../src/lib/timer/lib/planTotals'
import { validateWorkout } from '../src/lib/timer/lib/validateWorkout'
import { loadGroups, setLoads, withoutLoads } from '../src/lib/timer/lib/workoutLoads'
import { handGuide, normalizeTargets, prescription, targetLabel } from '../src/lib/timer/lib/workoutTargets'
import { normalizePlan } from '../src/lib/timer/lib/workoutPlan'
import { workoutTotals } from '../src/lib/stats/totals'
import { circuitTotals, completedEntries } from '../src/lib/stats/circuit'
import type { SummaryEntry } from '../src/lib/stats/summaryStore'

const date = '2026-03-20'
const now = new Date(date + 'T12:00:00').getTime()
const days = (days: number) => now - days * 86400000
const empty: History = { completed: [], planned: [], now }

const equipment: Athlete = {
  ...blankProfile('2026-03-01'), progression: 'regular',
  singles: [4,8,12,16,20,24,28,32], pairs: [8,12,16], defaultKg: 20, defaultPairKg: 12,
  equipment: ['wheel','band']
}
function setup(request: Partial<Request> = {}, athlete = equipment, history = empty) {
  return context(athlete, { ...requestFor(athlete,date), ...request }, history)
}
const goal = (id: string) => standard.goals.find(g => g.id === id)!
const press: Prescription = {
  movement: 'press', format: 'press-minutes', goal: 'press', role: 'strength', style: 'clock',
  bells: 1, kg: 16, target: 4, effort: 6
}
function work(age: number, patch: Partial<SetLog> = {}, rpe?: number): Session {
  return { title: 'Test', started_at: days(age), rpe,
    sets: [{ type: 'work', set_label: 'Strict press · Right', reps: 4, weight: 16,
      duration_s: 60, ...patch }] }
}

test('editable inventory, references, individual rules and aliases survive a YAML round trip', () => {
  assert.deepEqual(readSizes('4, 8-12/2, 8  14.5, 16–18/0.5'), [4,8,10,12,14.5,16,16.5,17,17.5,18])
  for (const input of ['0','hello','32-8','8-36/0','1-42/0.00001','Infinity','NaN','-1']) {
    assert.throws(() => readSizes(input))
  }
  const athlete = readProfile({ ...equipment, pairs: [12,18], singles: [8,12], rules: standard })
  assert.deepEqual(athlete.singles,[8,12,18])
  assert.deepEqual(readProfile(parseDocument(writeDocument(athlete))), athlete)
  assert.throws(() => readProfile({ ...athlete, token: 'unrelated' }))
  assert.throws(() => readProfile({ ...athlete, since: '2026-02-31' }))
  assert.throws(() => readProfile({ ...athlete, references: [{ id: 'missing' }] }))
  assert.throws(() => checkRules({ ...standard, movements: [standard.movements[0],standard.movements[0]] }))
  assert.throws(() => checkRules({ ...standard, progressions: [] }))
  assert.throws(() => checkRules({ ...standard, formats: [{ ...standard.formats[0], work: [-1] }] }))
  assert.throws(() => parseDocument('a: &a [1]\nb: *a'))
})

test('custom movements, formats and goals work without names or IDs known to the engine', () => {
  const movement = standard.movements.find(m => m.id === 'press')!
  const format = standard.formats.find(f => f.id === 'press-rest')!
  const recipe = { ...goal('press'), id: 'my-lift', slots: [
    { ...goal('press').slots[1], formats: ['my-format'], patterns: ['new-pattern'] }
  ] }
  const profile = readProfile({ ...equipment, rules: { ...standard,
    movements: [{ ...movement, id: 'custom-lift', name: 'My new lift', patterns: ['new-pattern'], aliases:['Private old exercise name'] }],
    formats: [{ ...format, id: 'my-format', name: 'Test block', work: [55], rest: 70, min: 2 }],
    goals: [recipe] }, preferred: [], excluded: [], goal: recipe.id })
  const c = setup({},profile)
  const sheet = generate(c)
  assert.equal(sheet.blocks[0].format,'my-format')
  assert.equal(sheet.blocks[0].stations[0].id,'custom-lift')
  const source=compile(sheet,c.rules)
  assert.equal(source.rounds[0].sets[0].workSeconds,55)
  assert.doesNotMatch(writeDocument(source), /Private old exercise name|references:|progression:|singles:|preferred:|aliases:/)
  const copy = withoutLoads(writeDocument(source)).plan as typeof source
  const partner = readProfile({...equipment, defaultKg:12})
  const original = writeDocument(partner)
  const local = sessionProfile(partner,copy)
  assert.equal(writeDocument(partner),original)
  const recipient = setup({},local)
  const adapted = reopen(copy,recipient)
  assert.deepEqual(compile(adapted,recipient.rules),copy)
  assert.equal(adapted.blocks[0].stations[0].kg,undefined)
  assert.equal(recipient.movements.get('custom-lift')!.name,'My new lift')
  assert.equal(sessionProfile(profile,source),profile)
  const collision=readProfile({...equipment,rules:{...standard,movements:[...standard.movements,{
    ...movement,id:'custom-lift',name:'Unrelated movement'
  }]}})
  assert.throws(()=>sessionProfile(collision,copy),/same ID/)
  const invalid=structuredClone(copy)
  invalid.wod.catalog!.movements[0].bells=5
  assert.throws(()=>sessionProfile(partner,invalid),/bells/)
})

test('programme dates, incomplete sets and ambiguous doubles cannot set working kg or advance a stage', () => {
  const athlete = { ...equipment, progression: 'return' }
  const request = requestFor(athlete, date)
  const snapshot = analyse(athlete, request, {
    completed: [
      work(-1, { weight: 88 },5), work(0,{ weight: 60, reps: null }), work(1,{ weight: 48, reps: 0 }),
      work(2,{weight: 48,type:'rest'}), work(3,{set_label:'Double front squat',weight:20}),
      work(2,{set_label:'Long cycle', weight:32}), work(4,{set_label:'Snatch',duration_s:60,reps:18,round_label:'EMOM'}),
      work(4,{set_label:'Forearm plank',reps:60,weight:null})
    ],
    planned: [{id:'tomorrow',planned_for:days(-1),title:'Heavy',plan_json:{rounds:[{sets:[{label:'Heavy Press Right'}]}]}}],
    now
  })
  assert.equal(snapshot.successes,0)
  assert.equal(snapshot.evidence.get('press')?.kg,undefined)
  assert.equal(snapshot.evidence.get('front-squat')?.kg,undefined)
  assert.equal(snapshot.evidence.get('oalc')?.sessions,0)
  assert.equal(snapshot.evidence.get('long-cycle')?.sessions,0)
  assert.equal(snapshot.evidence.get('snatch')?.rpm,undefined)
  assert.equal(snapshot.evidence.get('plank')?.reps,undefined)
  assert.deepEqual(snapshot.next,['Heavy'])
  assert.ok(snapshot.evidence.get('press')!.scheduled > 0)
  assert.deepEqual(observedEquipment(snapshot,standard).singles,[16])
})

test('history distinguishes explicit single and double conventions, timestamps and duplicate labels', () => {
  const profile = readProfile({ ...equipment, aliases:[
    {label:'Long Cycle',kg:32,movement:'oalc'},
    {label:'Long Cycle',title:'pair',movement:'long-cycle',perBell:true}
  ] })
  const a = setup({},profile,{ ...empty, completed:[
    work(1,{set_label:'Long Cycle',weight:32}),
    {...work(2,{set_label:'Long Cycle · 3:00',weight:16}),title:'Pair work'},
    work(4,{set_label:'Long cycle',weight:24}),
    work(2,{set_label:'Press Right',weight:6,auto_filled:true}),
    work(3,{set_label:'Press Left',weight:18}),
    {...work(0),started_at:now+1000}
  ]}).analysis
  assert.equal(a.sessions,5)
  assert.equal(a.evidence.get('oalc')!.kg,32)
  assert.equal(a.evidence.get('long-cycle')!.kg,16)
  assert.equal(a.evidence.get('press')!.kg,18)
  assert.ok(a.unknown.some(x => x[0] === 'Long cycle'))
  assert.deepEqual(observedEquipment(a,standard).pairs,[16])
})

test('training estimates use one vote per session and do not compound a return multiplier on a scaled lift', () => {
  const profile = { ...equipment, progression:'return' }
  const old = work(20,{weight:28})
  const long = work(18,{weight:8})
  long.sets = Array.from({length:20},() => ({...long.sets[0]}))
  const logs = [old,long,work(16,{weight:28})]
  const compare = (completed: Session[]) => {
    const c = setup({},profile,{...empty,completed})
    return prescribe(c,c.movements.get('press')!,c.formats.get('press-minutes')!)
  }
  const first = compare(logs)
  assert.equal(first.kg,16)
  for (let i=0;i<5;i++) logs.push(work(i,{ prescription: { ...press, target:first.reps }, weight:16, reps:first.reps }))
  assert.deepEqual(compare(logs), first)
  logs.push(work(0,{ prescription: press, weight:12 }))
  assert.equal(compare(logs).kg,12)
})

test('re-entry progresses on rated, distinct completed days, and backs off after a miss or excessive RPE', () => {
  const athlete = { ...equipment, progression:'return' }
  const logs = [work(5,{prescription:press},5), work(4,{prescription:press},5),
    work(4,{prescription:press},5), work(3,{prescription:press}), work(2,{prescription:press},5)]
  const a = setup({},athlete,{...empty,completed:logs})
  assert.equal(a.analysis.successes,3)
  assert.equal(a.analysis.stage.after,3)
  const planned = { id:'linked',planned_for:days(1),title:'Practice',plan_json:{rounds:[{sets:[{label:'Press'}]}]} }
  const b = setup({},athlete,{ ...empty, planned:[planned], completed:[
    ...logs,{ ...work(1,{prescription:press,reps:2},9), planned_workout_id:'linked' }
  ] })
  assert.deepEqual(b.analysis.next,[])
  assert.equal(b.analysis.successes,2)
  assert.equal(b.analysis.recentHard,true)
  assert.ok(b.dose.load < a.dose.load)
  assert.ok(b.dose.volume < a.dose.volume)
  const unlogged = work(0,{reps:null,set_label:'Wall slides',prescription:{...press,movement:'slides',role:'prep',target:undefined}},5)
  assert.equal(setup({},athlete,{...empty,completed:[unlogged]}).analysis.activeSessions,0)
})

test('all generated schedules fit the clock, set sides correctly and pass the timer schema', () => {
  const types = new Set<string>()
  const formats = new Set<string>()
  const inventory = { ...equipment, excluded: ['swing','jerk','pull-up','plank','goblet'] }
  let examples = 0
  for (const progression of standard.progressions) for (const g of standard.goals) {
    for (const readiness of standard.readiness) for (const scale of standard.scales) {
      const request = { goal:g.id, readiness:readiness.id, scale:scale.id, seed:++examples, minutes:60 }
      const c = setup(request,{...inventory,progression:progression.id})
      const sheet = generate(c)
      assert.equal(sheet.goal,g.id)
      assert.ok(sheetSeconds(sheet,c) <= request.minutes * 60)
      const compiled = compile(sheet,standard)
      assert.ok(validateWorkout(compiled), JSON.stringify(validateWorkout.errors))
      for (const [i,block] of sheet.blocks.entries()) {
        const volume = blockVolume(block,c)
        if (!volume) continue
        const round = compiled.rounds[i]
        const total = round.sets.reduce((sum,set) => sum + (set.tasks
          ? set.tasks.reduce((n,t)=>n+(t.plannedReps??0),0) * (set.targetRounds ?? 1)
          : set.plannedReps ?? 0), 0) * round.repetitions
        assert.equal(volume.total,total)
        if (volume.perSide) assert.equal(volume.perSide * 2,total)
      }
      const timeline = buildTimeline(compiled)
      assert.equal(computeTimelineDuration(timeline),sheetSeconds(sheet,c))
      assert.equal(computePlanTotals(compiled).total,sheetSeconds(sheet,c))
      for (const b of sheet.blocks) {
        const f = c.formats.get(b.format)!
        types.add(f.style); formats.add(f.id)
        assert.ok(f.demand <= c.dose.demand)
        assert.equal(new Set(b.stations.map(s => s.id)).size,b.stations.length)
        for (const [j,s] of b.stations.entries()) {
          const m = c.movements.get(s.id)!
          for (const option of sameClockSwaps(c,b,j)) {
            assert.notEqual(option.id,s.id)
            assert.ok(option.patterns.some(pattern=>m.patterns.includes(pattern)))
            assert.ok(option.demand<=m.demand)
            assert.equal(secondsIn(swap(c,b,j,option.id),c),secondsIn(b,c))
          }
          assert.ok(allowed(m,inventory))
          assert.ok(m.demand <= c.dose.demand && matches(m,b.role,f))
          if (s.kg) assert.ok((m.bells === 1 ? inventory.singles : inventory.pairs).includes(s.kg))
        }
      }
      for (const phase of timeline) {
        assert.ok(phase.duration > 0)
        const meta = phase.metadata as any
        if (phase.type !== 'work') { assert.ok(!meta.repCounterEnabled); continue }
        if (meta.side === 'switch') {
          if (meta.plannedReps) assert.equal(meta.plannedReps % 2,0)
          else assert.ok(handGuide(phase, phase.duration))
        }
        if (meta.targetRpm) assert.ok(Math.abs(meta.targetRpm * phase.duration / 60 - meta.plannedReps) < 0.1)
        if (meta.movementId) assert.equal(meta.repCounterMode, c.movements.get(meta.movementId)?.counter)
        if (meta.tasks) assert.equal(meta.repCounterMode, 'disabled')
      }
      if (examples % 9 === 0) {
        const roundtrip = reopen(parseDocument(writeDocument(compiled)) as typeof compiled, c)
        assert.deepEqual(compile(roundtrip,standard),compiled)
      }
    }
  }
  assert.ok(types.size >= 4 && formats.size >= 15)
})

test('movement exploration changes a distribution while leaving load evidence and availability intact', () => {
  const preferred = ['snatch', 'oalc', 'press']
  const profile = readProfile({ ...equipment, preferred, references: preferred.map(id => ({ id, sessions: 12, kg:20 })) })
  function sample(exploration: number) {
    const seen = new Set<string>()
    let familiar = 0
    for (let seed = 0; seed < 24; seed++) {
      const c = setup({ exploration, seed, goal:'mixed' },profile)
      const sheet = generate(c)
      assert.deepEqual(sheet,generate(c))
      for (const b of sheet.blocks) for (const s of b.stations) {
        seen.add(s.id)
        assert.notEqual(s.id,'pull-up')
        if (preferred.includes(s.id)) familiar++
      }
    }
    return { seen, familiar }
  }
  const known = sample(0)
  const varied = sample(1)
  assert.ok(known.familiar > varied.familiar)
  assert.ok(varied.seen.size > 30)
  assert.ok(standard.movements.filter(m => m.roles.includes('mobility') && varied.seen.has(m.id)).length > 8)
})

test('no equipment, a single large bell and movement limits never invent a usable load', () => {
  const body = setup({},blankProfile(date))
  const sheet = generate(body)
  assert.ok(sheet.blocks.every(b => b.stations.every(s => !body.movements.get(s.id)!.bells)))
  const single = setup({goal:'press',focus:'press'},{
    ...equipment, singles:[32], pairs:[], references:[{id:'press',kg:12}]
  })
  const limited = setup({goal:'press',focus:'press'},{
    ...equipment, singles:[32], pairs:[], references:[{id:'press',limit:24}]
  })
  assert.equal(generate(single).blocks.flatMap(b=>b.stations).find(s=>s.id==='press')!.kg,undefined)
  assert.throws(()=>generate(limited), /unavailable/)
  assert.throws(()=>generate(setup({focus:'pull-up'})), /unavailable/)
  assert.throws(()=>generate(setup({format:'amrap',readiness:'low'})), /unavailable/)
  assert.ok(notesFor(single,generate(single)).some(note=>note.includes('open')))
})

test('an explicit exercise and pace ladder compile to integer repetitions, even sides and effective rpm', () => {
  const c = setup({goal:'pace',focus:'snatch',format:'up-ladder'})
  const sheet = generate(c)
  const b = sheet.blocks.find(b => b.role === 'sport')!
  assert.equal(b.format,'up-ladder')
  assert.equal(b.stations[0].id,'snatch')
  b.stations[0].rpm = 13
  const p = compile(sheet,standard)
  const round = p.rounds.find(r=>r.role==='sport')!
  assert.deepEqual(round.sets.map(s=>s.plannedReps),[6,12,18])
  assert.deepEqual(round.sets.map(s=>s.targetRpm),[12,12,12])
  assert.equal(setTarget(b.stations[0],c.movements.get('snatch')!,90),18)
  assert.equal(reopen(p,c).blocks.find(b=>b.role==='sport')!.stations[0].rpm,13)
  assert.deepEqual(round.sets.map(s=>s.repCounterMode),['lockout','lockout','lockout'])
  assert.match(targetLabel(round.sets[0]),/3\/side/)
  round.sets[1].workSeconds += 1
  assert.throws(()=>reopen(p,c),/custom phases/)
})

test('locked blocks, single-block variations, a swap and a changed clock retain unrelated work', () => {
  const c = setup({goal:'mixed',focus:'press',minutes:50,format:'press-minutes'})
  const first = generate(c)
  const main = first.blocks.findIndex(b => b.role === 'strength')
  first.blocks[main].locked = true
  const next = generate(setup({...c.request,seed:4}),first)
  assert.deepEqual(next.blocks.find(b=>b.role==='strength'),first.blocks[main])
  assert.notDeepEqual(next.blocks,first.blocks)
  assert.throws(()=>generate(setup({...c.request,goal:'mobility'}),first),/Unlock/)
  const fresh = reroll(c,first,0)
  assert.deepEqual(first.blocks.slice(1),fresh.blocks.slice(1))
  assert.notDeepEqual(first.blocks[0],fresh.blocks[0])
  const unlocked = { ...first.blocks[main], locked: false }
  const m = alternatives(c,unlocked,0).find(m=>m.id!=='press')!
  const changed = swap(c,unlocked,0,m.id)
  assert.equal(changed.stations[0].id,m.id)
  assert.equal(changed.cycles,unlocked.cycles)
  assert.throws(()=>swap(c,unlocked,0,'snatch'))
  const task = changeFormat(c,unlocked,c.formats.get('press-rest')!)
  assert.equal(task.stations[0].id,'press')
  assert.ok(task.rest>0 && secondsIn(task,c) > 0)
  assert.equal(newBlock(c,'mobility',first).role,'mobility')
})

test('lighter scales preserve movements, equal sides, locked work and the time cap', () => {
  const c = setup({ goal:'mixed',focus:'press',format:'press-minutes',minutes:55 })
  const original = generate(c)
  original.blocks[0].locked=true
  const light = setup({ ...c.request, scale:'light' })
  const lighter = scaleSheet(light,original,c)
  assert.ok(sheetSeconds(lighter,light)<=c.seconds)
  assert.deepEqual(lighter.blocks[0],original.blocks[0])
  assert.ok(lighter.effort < original.effort)
  for(const [i,b] of lighter.blocks.entries()){
    for(const [j,s] of b.stations.entries()){
      const prior=original.blocks[i].stations[j]
      assert.equal(s.id,prior.id)
      assert.ok((s.kg ?? 0)<=(prior.kg ?? 0))
      assert.ok((s.reps ?? 0)<=(prior.reps ?? 0))
    }
  }
  const p = compile(lighter,c.rules)
  const pressSets = p.rounds.find(r=>r.role==='strength')!.sets
  assert.deepEqual(pressSets.map(s=>s.side),['right','left'])
  assert.ok(pressSets[0].weight! < 20)
})

test('load-free copies include nested stations, preserve the clock and let two athletes use their own bells', () => {
  const c = setup({ goal:'strength-endurance', focus:'double-press', format:'amrap',minutes:60 }, { ...equipment, references:[{id:'double-press',kg:12}] })
  const sheet = generate(c)
  sheet.blocks.find(b=>b.role==='strength')!.stations[0].kg=12
  const open = sheet.blocks.find(b=>openClock(c.formats.get(b.format)!))!
  open.stations[0] = {id:'goblet',kg:16,reps:5}
  open.stations[1] = {id:'push-up',reps:5}
  open.stations[2] = {id:'lunge',reps:6}
  const a = compile(checkSheet(sheet,c.rules),c.rules)
  const original = writeDocument(a)
  assert.match(original,/weight: 24/)
  const copy = withoutLoads(original)
  assert.doesNotMatch(copy.source,/\b(weight|load):/)
  assert.equal(computePlanTotals(copy.plan).total,sheetSeconds(sheet,c))
  assert.equal(loadGroups(copy.plan).find(g=>g.key==='double-press\/2')!.kg,null)
  setLoads(copy.plan,new Map([['double-press/2',8],['goblet/1',10]]))
  const b = reopen(copy.plan as typeof a,c)
  assert.equal(b.blocks.find(b=>b.role==='strength')!.stations[0].kg,8)
  const again=compile(b,c.rules)
  assert.equal(again.rounds.find(r=>r.role==='strength')!.sets[0].weight,16)
  assert.equal(again.rounds.find(r=>r.role==='conditioning')!.sets[0].tasks![0].weight,10)
  assert.deepEqual(writeDocument(a),original)
  assert.throws(()=>setLoads(copy.plan,new Map([['double-press/2',-3]])))
})

test('legacy overrides remain optional and overrides never fill actuals implicitly', () => {
  const plan = {rounds:[{sets:[{label:'Press Left',load:12},{label:'Press Right',weight:16}]}]}
  const group = loadGroups(plan)[0]
  assert.equal(group.mixed,true)
  setLoads(plan,new Map())
  assert.equal(plan.rounds[0].sets[0].load,12)
  setLoads(plan,new Map([[group.key,10]]))
  assert.deepEqual(plan.rounds[0].sets.map(s=>s.weight),[10,10])
  const n = normalizeTargets({exercise:'Press',load:20,targetReps:6})
  assert.equal(n.exercise,'Press')
  assert.equal(n.weight,20)
  assert.equal(n.plannedReps,6)
  assert.equal('loggedReps' in n,false)
  setLoads(plan,new Map([[group.key,null]]))
  assert.equal(loadGroups(plan)[0].kg,null)
})

test('rounds plus extra reps yield actual station counts without inventing timestamps, weights or splits', () => {
  const row: SummaryEntry = {
    id:'open', phaseIndex:3, setLabel:'Circuit', roundLabel:'D', durationSeconds:480,
    tasks: [
      {label:'Long cycle', movementId:'long-cycle', exercise:'Long cycle', bells:2,
        plannedReps:5,weight:32,prescription:{...press,bells:2,movement:'long-cycle'}},
      {label:'Squat', movementId:'squat',exercise:'Squat',bells:0,plannedReps:8},
      {label:'Lunge', movementId:'lunge',exercise:'Lunge',bells:0,plannedReps:6}
    ]
  }
  assert.deepEqual(completedEntries([row]),[row])
  row.circuit={rounds:2,extra:8}
  assert.deepEqual(circuitTotals(row),[15,19,12])
  const [clock,first,...rest]=completedEntries([row])
  assert.equal(clock.durationSeconds,480)
  assert.equal(first.durationSeconds,undefined)
  assert.equal(first.loggedReps,15)
  assert.equal(first.weight,null)
  assert.equal(first.prescription!.target,undefined)
  assert.equal(rest[0].loggedReps,19)
  assert.throws(()=>circuitTotals({...row,circuit:{rounds:2,extra:19}}))
  assert.throws(()=>completedEntries([{...row,targetRounds:3,circuit:{rounds:2,finish:'6:00'}}]))
  assert.throws(()=>completedEntries([{...row,targetRounds:3,circuit:{rounds:3,finish:'9:00'}}]))
  const [cap,station]=completedEntries([{...row,targetRounds:3,circuit:{rounds:3,finish:'5:25',weights:[12]}}])
  assert.equal(cap.durationSeconds,325)
  assert.equal(station.weight,24)
  assert.equal(station.prescription!.target,15)
})

test('a timed one-arm change follows the active pace clock without extra counter phases', () => {
  const c = setup({goal:'pace',focus:'oalc',format:'minutes'})
  const sheet = generate(c)
  sheet.firstSide='left'
  const timeline = buildTimeline(normalizePlan(compile(sheet,c.rules)))
  const work = timeline.find((p:any) => p.metadata?.movementId === 'oalc')!
  assert.equal((work.metadata as {repCounterEnabled:boolean}).repCounterEnabled,true)
  assert.deepEqual(handGuide(work,60), {side:'Left',switchIn:30,halfway:30})
  assert.deepEqual(handGuide(work,30.01), {side:'Left',switchIn:1,halfway:30})
  assert.deepEqual(handGuide(work,30), {side:'Right',switchIn:0,halfway:30})
  assert.equal(handGuide(work,1)?.side,'Right')
  assert.equal(handGuide({...work,type:'rest'},20),null)
  assert.equal(handGuide({...work,metadata:{...work.metadata,style:'clock'}},20),null)
  assert.equal(handGuide({...work,metadata:{...work.metadata,side:undefined}},20),null)
  assert.equal(handGuide({...work,metadata:{...work.metadata,firstSide:undefined}},20),null)
})

test('complexes respect participant order, child exclusions and a single adjustable weight', () => {
  const request = {goal:'engine',focus:'abc-one',format:'complex-e2mom'}
  const c = setup(request,{...equipment,firstSide:'left',references:[{id:'clean-press',limit:8}]})
  const sheet=generate(c)
  const plan=compile(sheet,c.rules)
  const round=plan.rounds.find(r=>r.role==='conditioning')!
  assert.equal(round.sets.length,1)
  const step = round.sets[0]
  assert.equal(step.workSeconds,120)
  assert.equal(step.repCounterMode,'disabled')
  assert.equal(step.targetRounds,1)
  assert.equal(step.weight,8)
  assert.deepEqual(step.tasks!.map(t=>[t.side,t.plannedReps,t.weight]),[
    ['left',1,8],['right',1,8],['right',2,8],['left',2,8]
  ])
  const noLoads = withoutLoads(writeDocument(plan))
  assert.ok(!noLoads.source.includes('weight:'))
  const groups = loadGroups({rounds:[round]})
  assert.equal(groups.length,1)
  assert.equal(groups[0].key,'abc-one/1')
  setLoads(noLoads.plan,new Map([[groups[0].key,4]]))
  const next=compile(reopen(noLoads.plan as typeof plan,c),c.rules)
  assert.deepEqual(next.rounds.find(r=>r.role==='conditioning')!.sets[0].tasks!.map(t=>t.weight),[4,4,4,4])
  assert.throws(()=>generate(setup({...request,exclude:['clean-press']})),/unavailable/)
  assert.throws(()=>generate(setup(request,{...equipment,references:[{id:'clean-press',limit:3}]})),/unavailable/)
})

test('partial complexes distribute extra reps in sequence and do not set straight-set load references', () => {
  const c=setup({goal:'engine',focus:'abc-one',format:'complex-repeat'})
  const timeline = buildTimeline(normalizePlan(compile(generate(c),c.rules)))
  const phase = timeline.find((p:any) => p.metadata?.movementId === 'abc-one')!
  const info=phase.metadata as any
  const row: SummaryEntry = {
    id:'sequence',phaseIndex:2,setLabel:info.setLabel,roundLabel:info.roundLabel,
    durationSeconds:60,weight:12,prescription:prescription(info),targetRounds:info.targetRounds,
    tasks:info.tasks.map((t:any)=>({...t,prescription:prescription(info,t)})),
    circuit:{rounds:0,extra:3}
  }
  const [summary,...work]=completedEntries([row])
  assert.equal(summary.prescription!.performed,false)
  assert.deepEqual(work.map(s=>s.loggedReps),[1,1,1,0])
  assert.ok(work.every(s=>s.prescription!.partOf==='abc-one' && s.weight===12 && !s.durationSeconds))
  const history: History = {...empty,completed:[{started_at:days(1),rpe:6,sets:[summary,...work].map(s=>({
    type:'work',set_label:s.setLabel,reps:s.loggedReps,weight:s.weight,prescription:s.prescription
  }))}]}
  const a=analyse(equipment,c.request,history)
  assert.equal(a.evidence.get('abc-one')!.sessions,0)
  assert.equal(a.evidence.get('clean-press')!.sessions,1)
  assert.equal(a.evidence.get('clean-press')!.trainedKg,undefined)
  assert.ok(a.recentHard)
  assert.equal(completedEntries([{...row,circuit:{rounds:1}}])[0].prescription!.performed,true)
})

test('rep ladders expand each step for both arms, preserve custom ratios and never overwrite manual targets', () => {
  const c=setup({goal:'press',focus:'press',format:'press-ladder',minutes:60})
  const sheet=generate(c)
  const b=sheet.blocks.find(b=>b.role==='strength')!
  b.stations[0].reps=6
  const p=compile(sheet,c.rules)
  const r=p.rounds.find(r=>r.role==='strength')!
  assert.deepEqual(r.repWave,[1,2,3])
  assert.deepEqual(r.sets.map(s=>s.plannedReps),[2,2,4,4,6,6])
  assert.deepEqual(r.sets.map(s=>s.step),[1,1,2,2,3,3])
  assert.deepEqual(r.sets.map(s=>s.side),['right','left','right','left','right','left'])
  assert.deepEqual(compile(reopen(p,c),c.rules),p)
  b.repWave=[3,2,1]
  assert.deepEqual(compile(sheet,c.rules).rounds.find(r=>r.role==='strength')!.sets.map(s=>s.plannedReps),[6,6,4,4,2,2])
  r.sets[0].plannedReps=9
  assert.throws(()=>reopen(p,c),/custom phases/)
  b.repWave=[1,2]
  assert.throws(()=>compile(sheet,c.rules),/ladders/)
})

test('temporary equipment, pattern exclusions and date changes cannot edit the saved profile or reuse stale analysis', () => {
  const build=createContextBuilder()
  const profile=readProfile(equipment)
  const fingerprint=writeDocument(profile)
  const initial=requestFor(profile,date)
  const original=build(profile,initial,empty)
  const rack={singles:[10],pairs:[14],equipment:[]}
  const travel=build(profile,{...initial,rack,skipPatterns:['overhead']},empty)
  assert.equal(travel.analysis,original.analysis)
  assert.deepEqual(travel.athlete.singles,[10,14])
  assert.deepEqual(travel.athlete.pairs,[14])
  assert.ok(travel.usable.every(m=>!m.patterns.includes('overhead') && !m.equipment.length))
  const lower=build(profile,{...initial,skipPatterns:['legs']},empty)
  assert.ok(!lower.usable.some(m=>m.id==='abc-one'))
  const none=build(profile,{...initial,rack:{singles:[],pairs:[],equipment:[]}},empty)
  assert.ok(generate(none).blocks.flatMap(b=>b.stations).every(s=>!none.movements.get(s.id)!.bells))
  assert.equal(writeDocument(profile),fingerprint)
  assert.notEqual(build(profile,{...initial,day:'2026-03-19'},empty).analysis,original.analysis)
  assert.notEqual(build(profile,initial,{...empty,completed:[work(0)]}).analysis,original.analysis)
})

test('volume offers a sufficient extension only when an extra cycle needs a longer clock', () => {
  const base=setup({minutes:45,goal:'mixed',focus:'press',format:'press-minutes'})
  const sheet=generate(base)
  const b=sheet.blocks.find(b=>b.role==='strength')!
  b.stations[0].kg=12
  for(const item of sheet.blocks) item.locked=item!==b
  b.cycles=2
  const limit=Math.ceil(sheetSeconds(sheet,base)/60)
  const next=setup({...base.request,minutes:limit,scale:'volume'})
  let minutes=0
  assert.throws(()=>scaleSheet(next,sheet,base),e=>{
    if (!(e instanceof ExtraTimeNeeded)) return false
    minutes=e.minutes
    return minutes>limit
  })
  const larger=setup({...next.request,minutes})
  const overBudget=setup({...next.request,minutes:limit-2})
  assert.throws(()=>scaleSheet(overBudget,sheet,base),e=>e instanceof ExtraTimeNeeded && e.minutes===minutes)
  const result=scaleSheet(larger,sheet,base)
  assert.ok(sheetSeconds(result,larger)<=minutes*60)
  assert.equal(result.blocks.find(x=>x.role==='strength')!.cycles,3)
  assert.equal(result.blocks.find(x=>x.role==='strength')!.stations[0].kg,12)
  assert.equal(b.cycles,2)
  assert.throws(()=>scaleSheet(next,sheet,base,true),/Keep timer/)
})

test('ambiguous legacy lift names only contribute shared patterns, without inventing a weight, pace or result',()=>{
  const legacy=work(1,{set_label:'Long cycle',weight:28},6)
  const c=setup({},equipment,{ ...empty,completed:[legacy],
    planned:[{id:'p',title:'Sport',planned_for:now,plan_json:{rounds:[{sets:[{label:'Jerk'}]}]}}]})
  assert.equal(c.analysis.patternOnly,1)
  assert.ok(c.analysis.patterns.get('rack')!>0)
  assert.ok(c.analysis.planned.get('overhead')!>0)
  for(const id of ['oalc','long-cycle']) {
    assert.equal(c.analysis.evidence.get(id)?.sessions,0)
    assert.equal(c.analysis.evidence.get(id)?.kg,undefined)
    assert.equal(c.analysis.evidence.get(id)?.rpm,undefined)
  }
  assert.equal(c.analysis.successes,0)
})

test('repeated manual misses adjust just that lift, and neither camera dropouts nor circuits set straight-set targets',()=>{
  const sets=(id:string,target:number,reps:number,age:number,extra:Partial<Prescription>={},automatic=false) => ({
    started_at:days(age), rpe:6, sets: Array.from({length:3},()=>({
      type:'work',reps,weight:14,auto_filled:automatic,
      prescription:{...press,movement:id,target,...extra}
    }))
  })
  const failed=sets('press',4,2,4)
  const pace=sets('snatch',14,8,3,{style:'pace',rpm:14,role:'sport',format:'minutes'})
  const misses=setup({},equipment,{ ...empty, completed:[failed,pace] })
  assert.equal(misses.analysis.recentHard,false)
  assert.equal(misses.analysis.evidence.get('press')!.repCeiling,2)
  assert.equal(misses.analysis.evidence.get('snatch')!.paceCeiling,8)
  const target=(c:ReturnType<typeof setup>,id:string,f:string)=>prescribe(c,c.movements.get(id)!,c.formats.get(f)!)
  assert.equal(target(misses,'press','press-minutes').reps,2)
  assert.equal(target(misses,'snatch','minutes').rpm,8)
  assert.equal(target(misses,'snatch','gs-clock').reps,target(setup(),'snatch','gs-clock').reps)
  const success=sets('press',2,2,1)
  const circuit=sets('press',4,1,1,{partOf:'sequence'})
  const silent=sets('press',4,0,1,{},true)
  const recovered=setup({},equipment,{...empty,completed:[failed,success,circuit,silent]})
  assert.equal(recovered.analysis.evidence.get('press')!.repCeiling,undefined)
  const noMotion=setup({},equipment,{...empty,completed:[silent]})
  assert.equal(noMotion.analysis.recentHard,false)
  assert.equal(noMotion.analysis.successes,0)
  assert.equal(setup({},equipment,{...empty,completed:[sets('press',4,0,1)]}).analysis.recentHard,true)
})

test('old plans can still use unversioned metadata while versioned WOD fields get validated',()=>{
  const legacy={wod:true,rounds:[{style:{color:'silver'},sets:[{label:'Squat',workSeconds:30,bells:'none',step:0}]}]}
  assert.ok(validateWorkout(legacy))
  assert.equal(normalizePlan(legacy).wod,undefined)
  assert.equal(validateWorkout({...legacy,wod:{version:1}}),false)
})

test('movement statistics count performed stations, including partial visits, with only one elapsed circuit duration',()=>{
  const circuit={...press,style:'amrap',role:'conditioning',format:'amrap'} as Prescription
  const row:SummaryEntry={id:'a',roundLabel:'A',setLabel:'AMRAP',phaseIndex:1,type:'work',durationSeconds:600,
    tasks:[
      {label:'Squat',exercise:'Squat',movementId:'squat',bells:0,plannedReps:8,prescription:{...circuit,bells:0,movement:'squat'}},
      {label:'Goblet',exercise:'Goblet',movementId:'goblet',bells:1,plannedReps:5,prescription:{...circuit,movement:'goblet'}}
    ],circuit:{rounds:2,extra:3,weights:[null,10]}}
  const result=completedEntries([row],[5,240]).map(s=>({
    type:s.type,duration_s:s.durationSeconds,reps:s.loggedReps,weight:s.weight,prescription:s.prescription
  }))
  assert.ok(result[0].prescription!.clock)
  assert.deepEqual(workoutTotals([...result,
    {type:'work',prescription:press,duration_s:0},
    {type:'work',prescription:press,duration_s:0,reps:0}
  ]),{totalSets:5,totalReps:29,totalWorkSeconds:240,tonnage:100,avgWeight:10})
})

test('personalizing a template keeps every phase and proposes only comparable swaps', () => {
  const author = setup({ minutes:50, goal:'mixed', focus:'double-jerk', format:'minutes' })
  const original = generate(author)
  const pressBlock = original.blocks.find(b => b.role === 'strength')!
  pressBlock.format = 'press-minutes'
  pressBlock.work = [60]
  delete pressBlock.repWave
  pressBlock.rest = 0
  pressBlock.stations = [{id:'press',reps:1,kg:24}]
  // Isolate the shared template from optional accessory and mobility choices.
  original.blocks = original.blocks.filter(b => ['strength','sport'].includes(b.role))
  const phases = (sheet:typeof original) => buildTimeline(compile(sheet,author.rules))
    .map((p:any) => [p.type, p.durationSeconds])
  const borrower = setup({minutes:50}, { ...equipment, pairs:[], firstSide:'left', defaultKg:12 })
  const preview = matchClock(borrower,original)
  assert.deepEqual(preview.issues,[])
  assert.deepEqual(phases(original),phases(preview.result))
  assert.equal(preview.result.firstSide,'left')
  assert.equal(original.firstSide,'right')
  assert.equal(pressBlock.stations[0].kg,24)
  const press = preview.changes.find(change => change.before.id === 'press')!
  assert.equal(press.after.kg,8)
  assert.equal(press.after.reps,1)
  const jerk = preview.changes.find(change => change.before.id === 'double-jerk')!
  assert.ok(jerk.replacements.some(m=>m.id==='jerk'))
  assert.ok(jerk.replacements.every(m=>m.bells === 1 && m.side !== 'alternate'))
  const chosen = matchClock(borrower,original,{[jerk.key]:'jerk'})
  assert.equal(chosen.result.blocks[0].stations[0].id,'jerk')
  assert.deepEqual(phases(chosen.result),phases(original))
  const none = setup({minutes:50}, { ...equipment, pairs:[], singles:[] })
  assert.equal(matchClock(none,original).issues.length,2)
  const wrongClock = setup({minutes:50}, {...equipment,excluded:standard.movements
    .filter(m=>m.roles.includes('strength') && m.side==='alternate').map(m=>m.id)})
  assert.match(matchClock(wrongClock,original).issues[0],/No matching swap/)
  pressBlock.locked = true
  const locked = matchClock(borrower,original)
  assert.deepEqual(locked.result.blocks[1],pressBlock)
  assert.equal(locked.result.firstSide,'right')
  assert.match(locked.warnings[0],/Locked/)
})

test('optional links use only direct load evidence without changing familiarity, pace or rep targets', () => {
  const profile: Athlete = { ...equipment, variantLoads:true, defaultKg:undefined,
    references:[{id:'snatch',observedKg:24,sessions:3,rpm:28,reps:24}] }
  const station = (p:Athlete, f='minutes',completed:Session[]=[]) => {
    const c = setup({},p,{...empty,completed})
    const m = c.movements.get('snatch-pause')!
    return { ...prescribe(c,m,c.formats.get(f)!), ref:referenceFor(p,c.analysis,m) }
  }
  for(const format of ['minutes','gs-clock']) {
    const original = station({...profile, variantLoads:false},format)
    const variant = station(profile,format)
    assert.equal(original.kg,undefined)
    assert.equal(variant.kg,16)
    assert.equal(variant.rpm,original.rpm)
    assert.equal(variant.reps,original.reps)
    assert.equal(variant.ref.familiar,false)
    assert.equal(variant.ref.sessions,0)
    assert.match(variant.ref.from,/Snatch/)
  }
  assert.equal(station({...profile,references:[{id:'snatch',sessions:1,observedKg:24}]}).kg,undefined)
  assert.equal(station({...profile,excluded:['snatch']}).kg,undefined)
  assert.equal(station({...profile,references:[...profile.references,{id:'snatch-pause',kg:12}]}).kg,12)
  assert.equal(station({...profile,references:[...profile.references,{id:'snatch-pause',limit:8}]}).kg,8)
  const older = [work(5,{set_label:'Snatch',weight:24}),work(4,{set_label:'Snatch',weight:null})]
  const local = {...profile,references:[]}
  const a = setup({},local,{ ...empty,completed:older }).analysis
  assert.equal(observedReferences(a).find(row=>row.id==='snatch')!.observedKg,undefined)
  assert.equal(station(local,'minutes',older).kg,undefined)
  assert.equal(station(local,'minutes',[...older,work(3,{set_label:'Snatch',weight:24})]).kg,16)
  const incompatible = standard.movements.map(m=>m.id==='snatch-pause'?{...m,loadFrom:'double-jerk'}:m)
  assert.throws(()=>checkRules({...standard,movements:incompatible}),/same bell count/)
  const c = setup({goal:'pace',focus:'snatch-pause'},profile)
  assert.doesNotMatch(writeDocument(compile(generate(c),c.rules)),/loadFrom|variantLoads|observedKg/)
})

test('unilateral mobility signals the midpoint of a single timed interval without counting reps', () => {
  const c = setup({ minutes:30, goal:'mobility', focus:'hip-flexor', format:'reset' })
  const sheet = generate(c)
  const plan = compile(sheet,c.rules)
  const mobility = sheet.blocks.find(b=>b.role==='mobility')!
  const intervals = buildTimeline(normalizePlan(plan))
    .filter((p:any) => p.type === 'work' && p.metadata?.movementId === 'hip-flexor')
  assert.equal(intervals.length,mobility.cycles)
  const interval = intervals[0]
  assert.equal(interval.durationSeconds,45)
  assert.deepEqual(handGuide(interval,22.501),{side:'Right',halfway:22.5,switchIn:1})
  assert.deepEqual(handGuide(interval,22.5),{side:'Left',halfway:22.5,switchIn:0})
  assert.partialDeepStrictEqual(interval.metadata,{repCounterEnabled:false,plannedReps:null})
  assert.deepEqual(compile(reopen(plan,c),c.rules),plan)
  assert.equal(blockVolume(mobility,c),null)
})

// Synthetic athlete with a repetitive old press log. Feed actual timer rows
// back into the next day's search rather than just sampling new random seeds.
test('eight weeks of adaptive sessions preserve sport practice, rotate mobility and learn from recorded work', () => {
  const athlete = readProfile({
    ...equipment, equipment:[], progression:'return', since:date, preferred:['press'], minutes:45,
    references:[{id:'press',sessions:60,observedKg:20}], exploration:0.6
  })
  const completed = Array.from({length:60}, (_, i) => work(90+i*2))
  const main = new Set<string>(), formats = new Set<string>(), mobility = new Set<string>()
  const stages = new Set<string>(), novel = new Set<string>()
  let sports = 0, strength = 0, circuits = 0, last = '', repeats = 0
  for (let i=0; i<24; i++) {
    const instant = days(-7*Math.floor(i/3) - 2*(i%3))
    const request = requestFor(athlete,localDate(instant))
    const c = context(athlete,request,{ now:instant, completed, planned:[] })
    const session = generate(c)
    const timeline = buildTimeline(normalizePlan(compile(session,c.rules)))
    assert.equal(computeTimelineDuration(timeline),sheetSeconds(session,c))
    assert.ok(sheetSeconds(session,c) <= request.minutes*60)
    if (!i) assert.equal(c.analysis.successes,0)
    if (i===5) assert.equal(c.analysis.recentHard,true)
    stages.add(c.analysis.stage.name)
    const key = session.blocks.filter(b=>mainRoles.some(role=>role===b.role))
      .flatMap(b=>b.stations.map(s=>s.id)).sort().join('/')
    if (last===key) repeats++
    last = key
    main.add(key)
    formats.add(session.blocks.map(b=>b.format).join('/'))
    sports += +session.blocks.some(b=>b.role==='sport')
    strength += +session.blocks.some(b=>b.role==='strength')
    circuits += +session.blocks.some(b=>b.role==='conditioning')
    for (const b of session.blocks) for (const s of b.stations) {
      const m = c.movements.get(s.id)!
      assert.ok(allowed(m,athlete))
      if (s.kg) assert.ok((m.bells===2 ? athlete.pairs : athlete.singles).includes(s.kg))
      if (b.role==='mobility') mobility.add(m.id)
      if (!c.analysis.evidence.get(m.id)?.sessions) novel.add(m.id)
    }
    completed.push(completedSession(timeline,session.title,instant,i===4 ? 9 : session.effort))
  }
  // Thresholds leave room for future tuning while catching a collapsed repertoire.
  assert.ok(stages.size >= 4)
  assert.ok(main.size >= 14 && repeats <= 2 && formats.size >= 16)
  assert.ok(sports >= 10 && strength >= 7 && circuits >= 5)
  assert.ok(mobility.size >= 12 && novel.size >= 35)
})
