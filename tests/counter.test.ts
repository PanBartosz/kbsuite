import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GestureEngine } from '../src/lib/counter/pose/gestures'
import { PoseClient } from '../src/lib/counter/pose/poseClient'
import { OverheadProbe, PROBE_WIDTH } from '../src/lib/counter/pose/overhead'
import { frameSize, nextFrameTime } from '../src/lib/counter/pose/protocol'
import { SwingRepCounter, SnatchRepCounter } from '../src/lib/counter/pose/repCounter'
import { extractFrameSignals } from '../src/lib/counter/pose/signals'
import { voiceWindow, loadVoicePack, preloadVoiceNumbers, playNumberFromPack, releaseVoicePack } from '../src/lib/counter/audio/voicePack'

class FakeWorker {
  onmessage: any
  onerror: any
  onmessageerror: any
  sent: any[] = []
  terminated = false
  postMessage(message: any) { this.sent.push(message) }
  terminate() { this.terminated = true }
  emit(data: any) { this.onmessage({ data }) }
  complete(frame = this.sent.at(-1)) { this.emit({ ...frame, type: 'poses', poses: [], inferenceMs: 80 }) }
}
const setup = () => {
  const worker = new FakeWorker()
  const received: any[] = [], errors: string[] = []
  const client = new PoseClient({ onPoses: (...args) => received.push(args), onError: (error) => errors.push(error) }, () => worker as any)
  client.init()
  worker.emit({ type: 'ready', backend: 'test' })
  const bitmap = { closed: 0, close() { this.closed++ } }
  return { worker, client, bitmap, received, errors }
}

test('one frame slot includes both capture and inference; overload drops work', async () => {
  const { worker, client, bitmap, received } = setup()
  let resolve!: (image: any) => void
  const capture = client.capture(() => new Promise((r) => resolve = r))
  assert.equal(await client.capture(async () => { throw new Error('must not capture') }), false)
  resolve(bitmap)
  assert.equal(await capture, true)
  assert.equal(await client.capture(async () => bitmap as any), false)
  assert.equal(worker.sent.filter((m) => m.type === 'frame').length, 1)
  worker.complete()
  assert.equal(client.busy, false)
  assert.equal(received.length, 1)
  client.destroy()
})

test('invalidate while capture is pending closes bitmap without sending it', async () => {
  const { worker, client, bitmap } = setup()
  let resolve!: (image: any) => void
  const capture = client.capture(() => new Promise((r) => resolve = r))
  client.invalidate()
  resolve(bitmap)
  assert.equal(await capture, false)
  assert.equal(bitmap.closed, 1)
  assert.equal(worker.sent.length, 1)
  client.destroy()
})

test('old phase response releases slot but never reaches counting', async () => {
  const { worker, client, bitmap, received } = setup()
  await client.capture(async () => bitmap as any)
  client.invalidate()
  assert.equal(client.busy, true)
  worker.complete()
  assert.equal(received.length, 0)
  await client.capture(async () => bitmap as any)
  worker.complete()
  assert.equal(received.length, 1)
  client.destroy()
})

test('old result and duplicate acknowledgements cannot count', async () => {
  const { worker, client, bitmap, received } = setup()
  await client.capture(async () => bitmap as any, Date.now() - 2000)
  worker.complete()
  worker.complete()
  assert.equal(received.length, 0)
  client.destroy()
})

test('stop during capture closes late bitmap; worker failure is surfaced once', async () => {
  const { client, bitmap, worker, errors } = setup()
  let resolve!: (image: any) => void
  const capture = client.capture(() => new Promise((r) => resolve = r))
  worker.onerror({ message: 'lost context' })
  worker.onerror({ message: 'duplicate' })
  resolve(bitmap)
  await capture
  assert.equal(bitmap.closed, 1)
  assert.equal(worker.terminated, true)
  assert.deepEqual(errors, ['lost context'])
})

test('camera frame size is bounded and preserves portrait/landscape proportions', () => {
  assert.deepEqual(frameSize(1920, 1080), { width: 640, height: 360 })
  assert.deepEqual(frameSize(1080, 1920), { width: 360, height: 640 })
  assert.deepEqual(frameSize(320, 240), { width: 320, height: 240 })
})

test('signal normalization preserves the small-torso safeguard after resizing', () => {
  const pose: any = { keypoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_wrist', 'right_wrist', 'left_elbow', 'right_elbow', 'left_knee', 'right_knee', 'nose'].map((name, i) => ({ name, x: i % 2 * 2, y: i + 1, score: 1 })) }
  const resized = { keypoints: pose.keypoints.map((point: any) => ({ ...point, x: point.x / 3, y: point.y / 3 })) }
  const full = extractFrameSignals(pose)
  const small = extractFrameSignals(resized, 1 / 3)
  assert.ok(Math.abs(full.hands[0].handAboveShoulder - small.hands[0].handAboveShoulder) < 1e-10)
})

const frame = (height: number, side: 'left' | 'right' = 'left'): any => ({ hipAngle: 180, confidence: 1, hands: [{ side, handHeightHip: height, handAboveShoulder: height, handAboveHead: height, elbowAngle: 180, confidence: 1 }] })
for (const side of ['left', 'right'] as const) {
  test(`lockout ${side}: observation gap preserves count and requires a fresh low position`, () => {
    const counter = new SnatchRepCounter()
    let now = Date.now() + 1000
    for (let i = 0; i < 8; i++) counter.update(frame(1, side), now += 50)
    assert.equal(counter.update(frame(1, side), now += 50)?.count, 1)
    counter.resetTracking()
    for (let i = 0; i < 30; i++) assert.equal(counter.update(frame(1, side), now += 50)?.count, 1)
    for (let i = 0; i < 8; i++) counter.update(frame(-1, side), now += 50)
    for (let i = 0; i < 8; i++) counter.update(frame(1, side), now += 50)
    assert.equal(counter.update(frame(1, side), now += 50)?.count, 2)
  })
}

test('swing rep sequences and pause preserve count without inventing a rep', () => {
  const counter = new SwingRepCounter({ apexHeight: 0.5, resetHeight: 0.1, hingeExit: 160, minRepMs: 300 })
  let now = Date.now() + 1000
  for (let cycle = 0; cycle < 3; cycle++) {
    for (const height of [...Array(12).fill(-1), ...Array(12).fill(1)]) counter.update(frame(height), now += 50)
  }
  assert.equal(counter.update(frame(1), now += 50)?.count, 3)
  counter.resetTracking()
  for (let i = 0; i < 30; i++) assert.equal(counter.update(frame(1), now += 50)?.count, 3)
})

test('voice cache window is bounded, handles resets, and stops at pack end', () => {
  assert.equal(voiceWindow(0, 200).length, 20)
  assert.deepEqual(voiceWindow(100, 200), Array.from({ length: 26 }, (_, i) => String(i + 95)))
  assert.equal(voiceWindow(200, 200).length, 6)
})


test('worker timeout terminates inference instead of allowing a backlog', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { client, bitmap, worker, errors } = setup()
  void client.capture(async () => bitmap as any)
  t.mock.timers.tick(5001)
  assert.equal(worker.terminated, true)
  assert.equal(errors.length, 1)
  client.destroy()
})

test('voice decoding starts with 20 numbers and releases buffers on stop', async () => {
  const originalFetch = globalThis.fetch
  const originalAudio = (globalThis as any).AudioContext
  const requested: string[] = []
  let closed = 0
  ;(globalThis as any).AudioContext = class {
    state = 'running'
    destination = {}
    async decodeAudioData() { return {} }
    async close() { closed++ }
    createBufferSource() { return { buffer: null, connect() {}, disconnect() {}, start() {} } }
  }
  globalThis.fetch = (async (url: any) => {
    requested.push(String(url))
    return { ok: true, json: async () => ({ maxNumber: 200, phrases: ['reset', 'swing_mode', 'lockout_mode'] }), arrayBuffer: async () => new ArrayBuffer(1) }
  }) as any
  try {
    const pack = await loadVoicePack('alloy')
    assert.equal(pack.loaded, true)
    assert.equal(requested.filter((url) => url.endsWith('.mp3')).length, 23)
    assert.equal(requested.some((url) => url.endsWith('/021.mp3')), false)
    assert.equal(playNumberFromPack('alloy', 1), true)
    preloadVoiceNumbers('alloy', 100)
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(playNumberFromPack('alloy', 100), true)
    assert.equal(playNumberFromPack('alloy', 1), false)
    releaseVoicePack()
    assert.equal(playNumberFromPack('alloy', 100), false)
    assert.ok(closed > 0)
  } finally {
    releaseVoicePack()
    globalThis.fetch = originalFetch
    ;(globalThis as any).AudioContext = originalAudio
  }
})

for (const [name, counter] of [
  ['swing', new SwingRepCounter({ apexHeight: 0.5, resetHeight: 0.1, hingeExit: 160, minRepMs: 300 })],
  ['lockout', new SnatchRepCounter()]
] as const) {
  test(`${name}: restored count needs a new full movement before counting again`, () => {
    counter.reset(17)
    counter.resetTracking()
    let now = Date.now() + 1000
    for (let i = 0; i < 30; i++) assert.equal(counter.update(frame(1), now += 50)?.count, 17)
    for (let i = 0; i < 12; i++) counter.update(frame(-1), now += 50)
    for (let i = 0; i < 12; i++) counter.update(frame(1), now += 50)
    assert.equal(counter.update(frame(1), now += 50)?.count, 18)
  })
}

const swingConfig = { apexHeight: 0.5, resetHeight: 0.1, hingeExit: 160, minRepMs: 300 }
const bothHands = (height: number) => ({
  ...frame(height),
  hands: [frame(height).hands[0], frame(height, 'right').hands[0]]
})

test('camera confidence follows each wrist even when shoulders are clear', () => {
  const pose = { keypoints: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip',
    'left_wrist', 'right_wrist', 'left_elbow', 'right_elbow', 'left_knee', 'right_knee', 'nose']
    .map((name, i) => ({ name, x: (i % 2) * 100, y: (i + 1) * 30, score: name === 'left_wrist' ? 0.07 : 1 })) }
  const signals = extractFrameSignals(pose)
  assert.equal(signals.confidence, 1)
  assert.deepEqual(signals.hands.map(h => h.confidence), [0.07, 1])
})

test('losing just one hand interrupts a pending lockout', () => {
  const start = Date.now()
  const counter = new SnatchRepCounter()
  counter.update(frame(1), start + 2000)
  counter.update(frame(-1, 'right'), start + 2090)
  assert.equal(counter.update(frame(1), start + 2150)?.count, 0)
  assert.equal(counter.update(frame(1), start + 2300)?.count, 1)
})

test('simultaneous lockouts count once, then require a new hold', () => {
  const start = Date.now()
  const counter = new SnatchRepCounter({ minRepMs: 100 })
  counter.update(bothHands(1), start + 2000)
  assert.equal(counter.update(bothHands(1), start + 2200)?.count, 1)
  for (let i = 1; i <= 4; i++) counter.update(frame(-1), start + 2200 + 50 * i)
  assert.equal(counter.update(frame(1, 'right'), start + 2450)?.count, 1)
  assert.equal(counter.update(frame(1, 'right'), start + 2600)?.count, 2)
})

test('interrupted reset gestures require a full hold and preserve the cooldown', () => {
  const engine = new GestureEngine()
  const at = (ts: number) => engine.update(bothHands(0), swingConfig, ts).map(e => e.id)
  assert.deepEqual(at(3000), [])
  assert.deepEqual(at(3800), [])
  engine.interruptHold()
  assert.deepEqual(at(4100), [])
  assert.deepEqual(at(5000), ['reset'])
  engine.interruptHold()
  assert.deepEqual(at(5100), [])
  assert.deepEqual(at(6100), [])
})

for (const fps of [10, 20]) {
  test(`swing detection at ${fps} FPS handles bilateral swings and short peaks`, () => {
    const counter = new SwingRepCounter(swingConfig)
    let time = Date.now() + 2000
    for (let i = 1; i <= 8; i++) {
      for (let ms = 0; ms < 1000; ms += 1000 / fps) {
        const height = ms < 700 ? -0.65 : 0.92
        counter.update(bothHands(height), time += 1000 / fps)
      }
      assert.equal(counter.update(bothHands(0.9), time += 1000 / fps)?.count, i)
    }
  })
}

test('30 Hz camera maintains the requested sampling budget and does not catch up after stalls', () => {
  for (const low of [false, true]) {
    let next = 0, sent = 0
    for (let i = 0; i < 300; i++) {
      const now = 1000 + i * 1000 / 30
      if (now < next) continue
      next = nextFrameTime(now, next, low)
      sent++
    }
    assert.equal(sent, low ? 100 : 200)
    assert.equal(nextFrameTime(20000, next, low), low ? 20100 : 20050)
  }
})

test('old inference failures release the slot without breaking a new phase', async () => {
  const { worker, client, bitmap, errors } = setup()
  await client.capture(async () => bitmap as any, Date.now(), 0.6)
  const { id, generation, headThreshold } = worker.sent.at(-1)
  assert.equal(headThreshold, 0.6)
  client.invalidate()
  worker.emit({ type: 'error', id, generation, message: 'stale frame' })
  assert.equal(client.busy, false)
  assert.equal(await client.capture(async () => bitmap as any), true)
  worker.emit({ type: 'error', id, generation, message: 'duplicate' })
  assert.equal(client.busy, true)
  assert.deepEqual(errors, [])
  client.destroy()
})

test('a T-pose requires horizontal separation, holding a bell out front does not reset', () => {
  const engine = new GestureEngine()
  const gesture = (t: number, wristSpan: number) =>
    engine.update({ ...bothHands(0), wristSpan }, swingConfig, t).map(e => e.id)
  for (let t = 5000; t < 6500; t += 50) assert.deepEqual(gesture(t, 0.1), [])
  for (let t = 6500; t < 7400; t += 50) assert.deepEqual(gesture(t, 2.4), [])
  assert.deepEqual(gesture(7400, 2.4), ['reset'])
})

test('a free arm above a lowered head is not an overhead lockout', () => {
  const counter = new SnatchRepCounter()
  let now = Date.now() + 1000
  for (let i = 0; i < 12; i++) {
    assert.equal(counter.update({ ...frame(1), hipAngle: 102 }, now += 60)?.count, 0)
  }
  counter.update(frame(1), now += 80)
  assert.equal(counter.update(frame(1), now += 500)?.count, 0)
  assert.equal(counter.update(frame(1), now += 115)?.count, 1)
})

test('a wrist near the threshold can finish a hold but cannot start one below it', () => {
  const counter = new SnatchRepCounter({ holdMs: 100 })
  let now = Date.now() + 1000
  const nearThreshold = (height: number) => {
    const sample = frame(height)
    sample.hands[0].handAboveShoulder = height + 0.3
    return counter.update(sample, now += 50)?.count
  }
  for (const h of [0.48, 0.49, 0.49, 0.55, 0.56]) assert.equal(nearThreshold(h), 0)
  assert.equal(nearThreshold(0.49), 1)
})

test('a visual hold and the returning visible wrist share one count and release', () => {
  const counter = new SnatchRepCounter()
  let now = Date.now() + 1000
  const sideView = { ...bothHands(0.1), overhead: true }
  for (let i = 0; i < 5; i++) assert.equal(counter.update(sideView, now += 50)?.count, 0)
  counter.interruptHold()
  for (let i = 0; i < 5; i++) assert.equal(counter.update(sideView, now += 50)?.count, 0)
  assert.equal(counter.update(sideView, now += 50)?.count, 1)
  for (let i = 0; i < 20; i++) assert.equal(counter.update(bothHands(1), now += 50)?.count, 1)
  for (let i = 0; i < 6; i++) counter.update(bothHands(-1), now += 50)
  for (let i = 0; i < 6; i++) counter.update(frame(1, 'right'), now += 50)
  assert.equal(counter.update(frame(1, 'right'), now += 50)?.count, 2)
})

test('overhead probe ignores broad scene changes, scattered noise, frontal views and stale references', () => {
  const landmark = (x: number, y: number) => ({ x, y, score: 0.8 })
  const upright = {
    left_shoulder: landmark(78, 60), right_shoulder: landmark(82, 60),
    left_hip: landmark(78, 80), right_hip: landmark(82, 80), nose: landmark(80, 52),
    left_wrist: landmark(66, 58), right_wrist: landmark(68, 58)
  }
  const low = { ...upright, left_wrist: landmark(80, 84) }
  const probe = new OverheadProbe()
  const empty = new Uint8ClampedArray(PROBE_WIDTH * 120 * 4)
  const raised = empty.slice()
  for (let y = 31; y < 51; y++) raised.fill(255, (y * PROBE_WIDTH + 76) * 4, (y * PROBE_WIDTH + 84) * 4)
  const noise = empty.slice()
  for (let i = 0; i < noise.length; i += 28) noise.fill(255, i, i + 4)
  assert.equal(probe.update(upright, 1, 1000, 0.5, () => raised), false)
  assert.equal(probe.update(low, 1, 1100, 0.5, () => empty), false)
  assert.equal(probe.update(upright, 1, 1200, 0.5, () => noise), false)
  assert.equal(probe.update(upright, 1, 1300, 0.5, () => empty.slice().fill(160)), false)
  const frontal = { ...upright, right_shoulder: landmark(96, 60) }
  assert.equal(probe.update(frontal, 1, 1400, 0.5, () => raised), false)
  assert.equal(probe.update(upright, 1, 1500, 0.5, () => raised), true)
  assert.equal(probe.update(upright, 1, 2100, 0.5, () => raised), false)
})

for (const fps of [10, 20]) {
  test(`swing at ${fps} FPS rejects static starts, one-frame spikes and an isolated weak wrist`, () => {
    const counter = new SwingRepCounter(swingConfig)
    let now = Date.now() + 1000
    const sample = (height: number, score = 1) => {
      const signals = frame(height)
      signals.hands[0].confidence = score
      return counter.update(signals, now += 1000 / fps)?.count
    }
    for (let i = 0; i < fps; i++) assert.equal(sample(1), 0)
    for (let i = 0; i < fps; i++) assert.equal(sample(-1), 0)
    assert.equal(sample(2), 0)
    for (let i = 0; i < fps; i++) assert.equal(sample(-1), 0)
    for (let i = 0; i < fps; i++) assert.equal(sample(1, 0.15), 0)
  })

  test(`swing at ${fps} FPS can change hands and tolerate a very short projected torso`, () => {
    const counter = new SwingRepCounter(swingConfig)
    let now = Date.now() + 1000
    for (const [index, side] of (['left', 'right', 'left'] as const).entries()) {
      for (let i = 0; i < fps / 2; i++) {
        counter.update({ ...frame(-8, side), hipAngle: 105 }, now += 1000 / fps)
      }
      for (let i = 0; i < fps / 2; i++) counter.update(frame(1, side), now += 1000 / fps)
      assert.equal(counter.update(frame(1, side), now += 1000 / fps)?.count, index + 1)
    }
  })
}

test('two distant wrists can sustain a hold through jitter but need a clear finish', () => {
  const counter = new SnatchRepCounter({ holdMs: 75 })
  let now = Date.now() + 1000
  const sample = (ms: number, height: number, score: number) => {
    const signals = bothHands(height)
    for (const hand of signals.hands) {
      hand.confidence = score
      hand.handAboveShoulder = height + 0.4
    }
    return counter.update(signals, now += ms)?.count
  }
  assert.equal(sample(34, 0.58, 0.45), 0)
  assert.equal(sample(66, 0.43, 0.2), 0)
  assert.equal(sample(33, 0.42, 0.2), 0)
  assert.equal(sample(67, 0.4, 0.2), 0)
  assert.equal(sample(33, 0.61, 0.49), 0)
  assert.equal(sample(67, 0.64, 0.4), 0)
  assert.equal(sample(66, 0.53, 0.2), 0)
  assert.equal(sample(34, 0.49, 0.36), 1)
})

test('two clear high samples support one height outlier at irregular camera intervals', () => {
  const count = (heights: number[], lastScore: number) => {
    const counter = new SnatchRepCounter({ holdMs: 75 })
    const start = Date.now() + 1000
    return heights.map((height, i) => {
      const sample = bothHands(height)
      for (const hand of sample.hands) {
        hand.handAboveShoulder = height + 0.35
        hand.confidence = i < 2 ? 0.45 : lastScore
      }
      return counter.update(sample, start + [0, 34, 100][i])?.count
    })
  }
  assert.deepEqual(count([0.65, 0.56, 0.37], 0.35), [0, 0, 1])
  assert.deepEqual(count([0.65, 0.39, 0.37], 0.35), [0, 0, 0])
  assert.deepEqual(count([0.65, 0.56, 0.37], 0.2), [0, 0, 0])
  assert.deepEqual(count([0.65, 0.56, 0.1], 0.35), [0, 0, 0])
})
