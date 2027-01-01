import { WorkoutClock } from '../lib/workoutClock'

let clock = null
let timeline = []
let tickId = 0
let phaseIndex = -1
let wasPaused = false
let timerHandle = null

const cancelTick = () => {
  clearTimeout(timerHandle)
  timerHandle = null
}

const send = (type, state, detail = {}) => postMessage({
  type, tickId, ...state, timestamp: state.sampledAt, snapshot: state, ...detail
})

const publish = (state, { restored = false } = {}) => {
  if (wasPaused && !state.paused && !state.completed) send('resumed', state)
  wasPaused = state.paused
  if (state.completed) {
    send('completed', state)
    clock = null
    cancelTick()
    return
  }
  if (phaseIndex !== state.phaseIndex) {
    phaseIndex = state.phaseIndex
    send('phaseStarted', state, { phase: timeline[phaseIndex], restored })
  }
  send('tick', state)
}

const schedule = () => {
  cancelTick()
  if (!clock) return
  const state = clock.read(Date.now())
  if (state.paused && !state.resumeAt) return
  const delay = state.paused
    ? Math.max(1, state.resumeAt - Date.now())
    : Math.max(1, Math.min(1000, state.phaseRemainingMs))
  timerHandle = setTimeout(() => {
    if (!clock) return
    publish(clock.read(Date.now()))
    schedule()
  }, delay)
}

onmessage = (event) => {
  const { type, payload } = event.data ?? {}
  const now = Date.now()
  if (type === 'start' || type === 'restore') {
    cancelTick()
    timeline = (Array.isArray(payload?.timeline) ? payload.timeline : [])
      .filter((phase) => Number.isFinite(Number(phase?.duration)) && Number(phase.duration) > 0)
      .map((phase) => ({ ...phase, durationSeconds: Number(phase.duration) }))
    if (!timeline.length) {
      clock = null
      postMessage({ type: 'error', message: 'Timeline is empty. Cannot start timer.' })
      return
    }
    clock = new WorkoutClock(timeline.map((phase) => Math.round(phase.durationSeconds * 1000)), now,
      type === 'restore' ? payload.snapshot : undefined)
    tickId += 1
    phaseIndex = -1
    const state = clock.read(now)
    wasPaused = state.paused
    send('started', state, { restored: type === 'restore' })
    publish(state, { restored: type === 'restore' })
    schedule()
    return
  }
  if (type === 'ping') { postMessage({ type: 'pong' }); return }
  if (!clock) return
  if (type === 'stop') {
    send('stopped', clock.read(now), { reason: payload?.reason ?? 'manual-stop' })
    clock = null
    cancelTick()
    return
  }
  if (type === 'pause' || type === 'resume') {
    // Both actions advance the clock to now. Publishing an additional tick first
    // could overwrite the local pause checkpoint during a reload.
    const state = type === 'pause' ? clock.pause(now, payload?.resumeAt ?? null) : clock.resume(now)
    wasPaused = state.paused
    if (state.completed || phaseIndex !== state.phaseIndex) publish(state)
    if (clock) send(state.paused ? 'paused' : 'resumed', state)
  } else {
    // Synchronize before a skip so a delayed command sees the current phase.
    publish(clock.read(now))
    if (clock && type === 'skip') publish(clock.skip(now))
  }
  schedule()
}
