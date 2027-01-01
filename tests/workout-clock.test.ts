import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordedTiming, WorkoutClock } from '../src/lib/timer/lib/workoutClock'

test('a suspended timer catches up across multiple phases without extra ticks', () => {
  const clock = new WorkoutClock([5000, 3000, 20000], 1000)
  assert.equal(clock.read(2000).phaseRemainingMs, 4000)
  const resumed = clock.read(16000)
  assert.equal(resumed.elapsedMs, 15000)
  assert.equal(resumed.phaseIndex, 2)
  assert.equal(resumed.phaseRemainingMs, 13000)
  assert.equal(clock.read(30000).completed, true)
  assert.equal(clock.read(60000).elapsedMs, 28000)
})

test('pause preserves fractional seconds and excludes time away', () => {
  const clock = new WorkoutClock([10000], 1000)
  const paused = clock.pause(2250)
  assert.equal(paused.elapsedMs, 1250)
  const restored = new WorkoutClock([10000], 30000, paused)
  assert.equal(restored.read(30000).phaseRemainingMs, 8750)
  restored.resume(31000)
  assert.equal(restored.read(31250).phaseRemainingMs, 8500)
})

test('running checkpoints include time between the last tick, navigation and return', () => {
  const clock = new WorkoutClock([10000, 10000], 1000)
  const checkpoint = clock.read(2000)
  const restored = new WorkoutClock([10000, 10000], 12500, checkpoint)
  assert.equal(restored.read(12500).phaseIndex, 1)
  assert.equal(restored.read(12500).phaseRemainingMs, 8500)
})

test('skip keeps paused state and reaches completion from the final phase', () => {
  const clock = new WorkoutClock([5000, 3000], 1000)
  clock.pause(1250)
  const skipped = clock.skip(5000)
  assert.equal(skipped.phaseIndex, 1)
  assert.equal(skipped.phaseRemainingMs, 3000)
  assert.equal(skipped.paused, true)
  assert.equal(clock.skip(9000).completed, true)
})

test('skip delay expires while suspended or unmounted', () => {
  const clock = new WorkoutClock([10000], 1000)
  const checkpoint = clock.pause(1000, 4000)
  const restored = new WorkoutClock([10000], 6500, checkpoint)
  const current = restored.read(6500)
  assert.equal(current.paused, false)
  assert.equal(current.phaseRemainingMs, 7500)
  assert.equal(current.resumeAt, null)
})

test('duplicate foreground events and a backward clock correction never double-count time', () => {
  const clock = new WorkoutClock([10000], 1000)
  assert.equal(clock.read(2500).elapsedMs, 1500)
  assert.equal(clock.read(2500).elapsedMs, 1500)
  assert.equal(clock.read(2000).elapsedMs, 1500)
  assert.equal(clock.read(3000).elapsedMs, 2000)
})

test('elapsed training time excludes pauses, early skips and time after a manual stop', () => {
  const d = [10, 30, 60, 30]
  const ms = d.map(seconds=>seconds*1000)
  const clock = new WorkoutClock(ms, 1000)
  clock.skip(4000)
  clock.pause(6150)
  clock.skip(7800)
  const mid = clock.resume(9000)
  const restored = new WorkoutClock(ms, 21000, mid)
  assert.deepEqual(recordedTiming(d,restored.read(21000)), {durationSeconds:17,phaseSeconds:[3,2,12,0]})
  assert.deepEqual(recordedTiming(d,restored.skip(21000)), {durationSeconds:17,phaseSeconds:[3,2,12,0]})
  assert.deepEqual(recordedTiming(d,restored.read(99000)), {durationSeconds:47,phaseSeconds:[3,2,12,30]})
  assert.deepEqual(recordedTiming(d,{elapsedMs:41000,sampledAt:45000,paused:true}),{durationSeconds:41,phaseSeconds:[10,30,1,0]})
})
