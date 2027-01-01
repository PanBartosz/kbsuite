export type ClockSnapshot = {
  elapsedMs: number
  sampledAt: number
  paused: boolean
  resumeAt?: number | null
  skippedMs?: Record<number, number>
}

// Measure elapsed time, not callback counts: mobile browsers can suspend workers.
// A wall-clock anchor also survives navigation, page suspension and reloads.
export class WorkoutClock {
  private elapsedMs = 0
  private skippedMs: Record<number, number> = {}
  private sampledAt: number
  private paused = false
  private resumeAt: number | null = null
  readonly totalDurationMs: number

  constructor(private durations: number[], now: number, snapshot?: ClockSnapshot) {
    this.totalDurationMs = durations.reduce((sum, duration) => sum + duration, 0)
    this.sampledAt = now
    if (snapshot) {
      this.elapsedMs = Math.max(0, snapshot.elapsedMs)
      this.skippedMs = { ...snapshot.skippedMs }
      this.sampledAt = snapshot.sampledAt
      this.paused = snapshot.paused
      this.resumeAt = snapshot.resumeAt ?? null
    }
  }

  read(now: number) {
    if (this.paused && this.resumeAt !== null && now >= this.resumeAt) {
      this.paused = false
      this.sampledAt = this.resumeAt
      this.resumeAt = null
    }
    if (!this.paused) this.elapsedMs += Math.max(0, now - this.sampledAt)
    this.elapsedMs = Math.min(this.elapsedMs, this.totalDurationMs)
    // Do not move backwards after a system-clock correction.
    this.sampledAt = Math.max(now, this.sampledAt)
    let phaseIndex = 0
    let phaseElapsedMs = this.elapsedMs
    while (phaseIndex < this.durations.length && phaseElapsedMs >= this.durations[phaseIndex]) {
      phaseElapsedMs -= this.durations[phaseIndex++]
    }
    return {
      elapsedMs: this.elapsedMs,
      sampledAt: this.sampledAt,
      paused: this.paused,
      resumeAt: this.resumeAt,
      skippedMs: { ...this.skippedMs },
      totalDurationMs: this.totalDurationMs,
      phaseIndex,
      phaseRemainingMs: Math.max(0, (this.durations[phaseIndex] ?? 0) - phaseElapsedMs),
      completed: phaseIndex === this.durations.length
    }
  }

  pause(now: number, resumeAt: number | null = null) {
    this.read(now)
    this.paused = true
    this.resumeAt = resumeAt
    return this.read(now)
  }

  resume(now: number) {
    this.read(now)
    if (this.paused) this.sampledAt = now
    this.paused = false
    this.resumeAt = null
    return this.read(now)
  }

  skip(now: number) {
    const current = this.read(now)
    if (current.phaseRemainingMs) this.skippedMs[current.phaseIndex] = current.phaseRemainingMs
    this.elapsedMs += current.phaseRemainingMs
    return this.read(now)
  }
}

// A skipped interval advances the schedule but contributes no training time.
// Round cumulative seconds, so the splits still add up after several early skips.
export function recordedTiming(durations: number[], clock: ClockSnapshot) {
  let remaining = clock.elapsedMs
  let total = 0
  const phaseSeconds = durations.map((seconds, phaseIndex) => {
    const planned = seconds * 1000
    const elapsed = Math.min(remaining, planned)
    remaining -= elapsed
    const before = Math.round(total / 1000)
    total += Math.max(0, elapsed - (clock.skippedMs?.[phaseIndex] ?? 0))
    return Math.round(total / 1000) - before
  })
  return { phaseSeconds, durationSeconds: Math.round(total / 1000) }
}
