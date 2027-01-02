import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildRibbon, markerPosition } from '../src/lib/bigpicture/ribbon'
import { pictureLayout, pictureProgress } from '../src/lib/bigpicture/preferences'
import { buildTimeline, continuousTimeline, computeTimelineDuration } from '../src/lib/timer/lib/timeline'
import { normalizePlan } from '../src/lib/timer/lib/workoutPlan'

const plan = normalizePlan({
  preStartSeconds: 10, wod:{version:1,goal:'mixed',effort:5,firstSide:'left'},
  rounds:[
    {role:'prep',style:'flow',formatId:'warmup',transitionAfterSeconds:45,sets:[
      {label:'March',movementId:'march',workSeconds:50,restSeconds:10},
      {label:'Clean',movementId:'clean',workSeconds:60}
    ]},
    {role:'sport',repetitions:3,restAfterSeconds:75,transitionAfterSeconds:90,
      sets:[{label:'One-arm long cycle',workSeconds:60}]},
    {role:'strength',repetitions:2,restAfterSeconds:45,sets:[
      {exercise:'Strict press',workSeconds:20,side:'left',restSeconds:45},
      {exercise:'Strict press',workSeconds:20,side:'right'}
    ]}
  ]
})
const guided = buildTimeline(plan)
const flow = continuousTimeline(guided)

test('timeline uses the actual flow, includes breaks, and never resets on a hand change',()=>{
  const map = buildRibbon(flow, 'time')
  assert.equal(map.total, computeTimelineDuration(flow))
  assert.equal(map.total, buildRibbon(guided, 'time').total)
  assert.equal(map.blocks[0].work.length,1)
  assert.equal(buildRibbon(guided,'time').blocks[0].work.length,2)
  assert.deepEqual(map.blocks[1].work.map(item=>item.start),[0,135,270])
  assert.deepEqual(map.blocks[2].work.map(item=>item.label),['L','R','L','R'])
  assert.equal(map.blocks[1].title,'OALC')
  assert.equal(map.blocks[2].title,'Strict press')
  assert.equal(markerPosition(map,3,.5,false),100*205/map.total)
  assert.equal(markerPosition(map,4,0,false),100*235/map.total)
  assert.equal(markerPosition(map,-1,0,true),100)
  assert.equal(markerPosition(map,-1,0,false),0)
})

test('set scale fits each set, retains all rest positions and supports manual YAML',()=>{
  for (const sequence of [flow,guided,buildTimeline(normalizePlan({rounds:[{sets:[
    {label:'My own set',workSeconds:7,repetitions:4,restSeconds:3,transitionSeconds:9},
    {label:'Finish',workSeconds:50}
  ]}]}))]) {
    const map=buildRibbon(sequence,'sets')
    assert.equal(map.spans.length,sequence.length)
    let prev=0
    map.spans.forEach((s,i)=>{
      assert.equal(s.start,prev)
      assert.ok(s.width>0)
      prev+=s.width
      assert.equal(markerPosition(map,i,1,false),100*prev/map.total)
    })
    for (const block of map.blocks) for (const p of block.work) {
      assert.equal(sequence[p.index].type,'work')
      assert.equal(p.start,map.spans[p.index].start-block.start)
    }
  }
})

test('layout and progress can be chosen independently, with safe legacy defaults',()=>{
  assert.equal(pictureLayout({}),'classic')
  assert.equal(pictureProgress({}),'simple')
  assert.equal(pictureProgress({bigPictureLayout:'score'}),'sets')
  assert.equal(pictureProgress({bigPictureLayout:'score',bigPictureProgress:'time'}),'time')
  assert.equal(pictureProgress({bigPictureLayout:'classic',bigPictureProgress:'sets'}),'sets')
  assert.equal(pictureLayout({bigPictureLayout:'invalid' as never}),'classic')
})
