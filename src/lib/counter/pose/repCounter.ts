import type { FrameSignals, HandSignal } from './signals'

export interface DerivedThresholds {
  apexHeight: number
  resetHeight: number
  hingeExit: number
  minRepMs: number
}

const EMA_ALPHA = 0.35
const MIN_CONF = 0.25
// Dwell times are measured from the first observed low sample. Three
// samples at 20 Hz and two at 10 Hz both span 100 ms.
const SWING_RESET_MS = 100
const LOCKOUT_RESET_MS = 150
const MAX_SAMPLE_GAP_MS = 350
type Side = HandSignal['side']

// Match the original filter at 20 Hz. In the 10 Hz mode the same physical
// motion should not take twice as long to reach the trigger height.
const smoothingFactor = (elapsed: number) => elapsed === 50
  ? EMA_ALPHA
  : 1 - (1 - EMA_ALPHA) ** (Math.min(elapsed, 100) / 50)
const smooth = (prev: number | null, next: number, alpha: number) =>
  prev === null ? next : prev * (1 - alpha) + next * alpha

// A bell can hide both wrists when viewed from behind or in profile.
// Allow weaker estimates only if they agree and the torso is reliable.
function pairedWrists(frame: FrameSignals) {
  const [a, b] = frame.hands
  return !!b && frame.confidence >= 0.5 && a.confidence >= 0.12 && b.confidence >= 0.12 &&
    a.confidence + b.confidence >= 0.32 && Math.abs(a.handHeightHip - b.handHeightHip) < 0.45
}

export interface CounterUpdate {
  count: number
  state: string
  feedback?: string
}

export interface RepCounter {
  reset(count?: number): void
  resetTracking(): void
  interruptHold(): void
  update(signals: FrameSignals, now?: number): CounterUpdate | null
  getActiveHand?(): 'left' | 'right' | 'both' | null
}

// --- Swing ------------------------------------------------------------------

function swingHand() {
  return { height: null as number | null, lastSeen: 0, lowSince: 0, ready: false, highSamples: 0 }
}

export class SwingRepCounter implements RepCounter {
  private initial = true
  private count = 0
  private lastRepTs = Date.now()
  private hip: number | null = null
  private lastSample = 0
  private active: Side | null = null
  private hands = { left: swingHand(), right: swingHand() }

  constructor(private thresholds: DerivedThresholds) {}

  reset(count = 0) {
    this.initial = true
    this.count = count
    this.lastRepTs = Date.now()
    this.hip = null
    this.lastSample = 0
    this.active = null
    this.hands = { left: swingHand(), right: swingHand() }
  }

  resetTracking() {
    this.reset(this.count)
    this.initial = false
  }

  interruptHold() {
    this.hands.left.lowSince = this.hands.right.lowSince = 0
    this.hands.left.highSamples = this.hands.right.highSamples = 0
  }

  update(frame: FrameSignals, now = Date.now()): CounterUpdate | null {
    if (!Number.isFinite(frame.hipAngle) || !(frame.confidence >= MIN_CONF)) {
      this.interruptHold()
      return null
    }
    const dt = now - this.lastSample
    if (dt <= 0) return null
    if (this.lastSample && dt > MAX_SAMPLE_GAP_MS) this.interruptHold()
    this.lastSample = now
    this.hip = smooth(this.hip, frame.hipAngle, smoothingFactor(dt))
    const { apexHeight, resetHeight, hingeExit, minRepMs } = this.thresholds
    const apex = apexHeight - 0.1
    const standing = this.hip > hingeExit - 10
    let rising = false
    let candidate: Side | null = null
    let bestScore = 0

    const paired = pairedWrists(frame)
    if (frame.hands.length < 2) {
      if (frame.hands[0]?.side !== 'left') this.hands.left.lowSince = 0
      if (frame.hands[0]?.side !== 'right') this.hands.right.lowSince = 0
    }
    for (const hand of frame.hands) {
      const { side, confidence, handHeightHip } = hand
      const track = this.hands[side]
      if ((!paired && !(confidence >= MIN_CONF)) || !Number.isFinite(handHeightHip)) {
        track.lowSince = 0
        if (now - track.lastSeen > 200) track.highSamples = 0
        continue
      }
      const elapsed = now - track.lastSeen
      if (elapsed > MAX_SAMPLE_GAP_MS) {
        track.ready = false
        track.height = null
        track.lowSince = track.highSamples = 0
      }
      track.lastSeen = now
      // In a frontal hinge the projected torso may shrink to a few pixels.
      // Bound the downward excursion so one extreme sample cannot bury the next peak.
      const height = Math.max(Math.min(-1.25, resetHeight - 0.1), handHeightHip)
      const previous = track.height
      track.height = smooth(previous, height, smoothingFactor(elapsed))
      if (this.initial && track.height < apex) track.ready = true
      if (track.height < resetHeight || (height < resetHeight && frame.hipAngle < hingeExit)) {
        track.lowSince ||= now
        if (now - track.lowSince >= SWING_RESET_MS) {
          track.ready = true
          const lostActive = this.active && now - this.hands[this.active].lastSeen > MAX_SAMPLE_GAP_MS
          if (this.active === side || lostActive) this.active = null
        }
      } else {
        track.lowSince = 0
      }

      // Require a second observation above the band. The hip may straighten
      // just after the wrist crosses it, especially at a low camera cadence.
      if (height >= apex) track.highSamples++
      else track.highSamples = 0
      if (previous !== null && track.height > previous) rising = true
      if (track.ready && previous !== null && track.highSamples >= 2 && track.height >= apex &&
          standing && now - this.lastRepTs > minRepMs && confidence > bestScore) {
        candidate = side
        bestScore = confidence
      }
    }
    // A hand change or an occluded wrist can leave the previous side high.
    // A real hinge unlocks the cycle, but only a hand observed low may score.
    if (this.active && this.hip < hingeExit &&
        (this.hands.left.ready || this.hands.right.ready)) this.active = null
    if (candidate && !this.active) {
      this.initial = false
      this.count++
      this.lastRepTs = now
      this.active = candidate
      for (const track of [this.hands.left, this.hands.right]) {
        track.ready = false
        track.lowSince = track.highSamples = 0
      }
      return { count: this.count, state: 'top', feedback: 'Rep counted' }
    }
    return { count: this.count, state: this.active ? 'top' : rising ? 'upswing' : 'backswing' }
  }

  getActiveHand() {
    return this.active
  }
}

// --- Lockout-based patterns (snatch, half snatch, long cycle) ---------------

export interface LockoutConfig {
  lowBand: number
  headThresh: number
  holdMs: number
  minRepMs: number
  name: string
}

abstract class LockoutRepCounter implements RepCounter {
  private lastSample = 0
  private count = 0
  private lastRepTs = Date.now()
  private active: Side | 'obscured' | null = null
  private bilateral = false
  private rearm = { left: false, right: false }
  private aboveThreshold = { left: 0, right: 0 }
  private lastClear = { left: 0, right: 0 }
  private hold = { left: 0, right: 0, obscured: 0 }
  private lowSince = { left: 0, right: 0 }

  constructor(protected config: LockoutConfig) {}

  reset(count = 0) {
    this.count = count
    this.lastSample = 0
    this.lastRepTs = Date.now()
    this.active = null
    this.bilateral = false
    this.rearm.left = this.rearm.right = false
    this.interruptHold()
  }

  resetTracking() {
    this.reset(this.count)
    this.rearm.left = this.rearm.right = true
  }

  getActiveHand() {
    return this.active === 'obscured' ? null : this.active
  }

  interruptHold() {
    this.hold.left = this.hold.right = this.hold.obscured = 0
    this.lowSince.left = this.lowSince.right = 0
  }

  update(frame: FrameSignals, now = Date.now()): CounterUpdate | null {
    if (!Number.isFinite(frame.hipAngle) || !(frame.confidence >= MIN_CONF)) {
      this.interruptHold()
      return null
    }
    if (now <= this.lastSample) return null
    if (now - this.lastSample > MAX_SAMPLE_GAP_MS) this.interruptHold()
    this.lastSample = now
    const { hold, lowSince } = this
    const overhead = frame.overhead && frame.hipAngle >= 140
    let candidate: Side | 'obscured' | null = null
    const paired = pairedWrists(frame)
    const pairedLow = frame.hipAngle < 145 && paired &&
      frame.hands.every(hand => hand.handAboveShoulder < 0 && this.isLow(hand))
    // At a distance a couple of pixels of wrist noise can interrupt a hold.
    // Require two agreeing wrists and a recent clear observation to bridge a dip.
    const pairedHigh = frame.hipAngle >= 145 && paired &&
      frame.hands.every(hand => hand.handAboveShoulder > this.config.headThresh &&
        hand.handAboveHead > Math.max(this.config.headThresh * 0.65, this.config.headThresh - 0.17))
    const stillRaised = this.bilateral && frame.hands.some((hand) =>
      hand.confidence > MIN_CONF && this.isLockout(hand, frame.hipAngle))
    let seenLeft = false, seenRight = false

    for (const hand of frame.hands) {
      const side = hand.side
      const bridging = pairedHigh && hold[side] > 0 && now - this.lastClear[side] <= 110
      const clear = hand.confidence > MIN_CONF
      if (!Number.isFinite(hand.handHeightHip) || !Number.isFinite(hand.elbowAngle) ||
          (!clear && !pairedLow && !bridging)) continue
      if (side === 'left') seenLeft = true
      else seenRight = true

      // Each side must return low independently after a tracking gap.
      // When the arm was hidden, wait for a clear return toward the hips.
      if (this.rearm[side] || this.active === side || this.active === 'obscured' || this.bilateral) {
        const low = this.active === 'obscured' ? hand.handHeightHip < 0.35 : this.isLow(hand)
        lowSince[side] = low && !overhead && !stillRaised ? lowSince[side] || now : 0
        if (lowSince[side] && now - lowSince[side] >= LOCKOUT_RESET_MS) {
          this.rearm[side] = false
          lowSince[side] = 0
          if (this.active === side || this.active === 'obscured' || this.bilateral) {
            this.active = null
            this.bilateral = false
          }
        }
        continue
      }
      // A three-sample majority absorbs a one-frame height outlier at the
      // end of a hold. A weak wrist can only preserve a hold, never score.
      const supported = bridging && this.aboveThreshold[side] >= 2
      const high = clear && this.isLockout(hand, frame.hipAngle)
      this.aboveThreshold[side] = high ? (hold[side] ? this.aboveThreshold[side] + 1 : 1) : 0
      const holding = hold[side] && this.isLockout(hand, frame.hipAngle, true)
      if (this.active || !clear || !(high || holding || supported)) {
        if (!bridging) hold[side] = 0
        continue
      }
      if (high || holding) this.lastClear[side] = now
      hold[side] ||= now
      if (now - hold[side] >= this.config.holdMs) candidate ??= side
    }
    if (!seenLeft) hold.left = lowSince.left = 0
    if (!seenRight) hold.right = lowSince.right = 0

    // Prefer a visible wrist. An image-only confirmation must persist longer,
    // and shares the same cooldown and release as a normal lockout.
    if (!this.active && overhead && (!this.rearm.left || !this.rearm.right)) {
      hold.obscured ||= now
      if (now - hold.obscured >= Math.max(250, this.config.holdMs)) candidate ??= 'obscured'
    } else hold.obscured = 0

    if (candidate && !this.active && now - this.lastRepTs >= this.config.minRepMs) {
      this.count++
      this.lastRepTs = now
      this.active = candidate
      this.bilateral = !!(hold.left && hold.right)
      this.interruptHold()
      return { count: this.count, state: 'counted', feedback: 'Rep counted' }
    }
    const state = this.active ? 'counted' : hold.left || hold.right || hold.obscured ? 'lockout' : 'ready'
    return { count: this.count, state }
  }

  protected isLow(hand: HandSignal) {
    return hand.handAboveShoulder < this.config.lowBand
  }

  protected isLockout(hand: HandSignal, hipAngle: number, holding = false) {
    // The free arm can be above the head during the backswing.
    // A small release margin prevents jitter around the user's threshold from restarting a hold.
    return hipAngle >= 135 && hand.handAboveShoulder > this.config.headThresh &&
      hand.handAboveHead > this.config.headThresh - (holding ? 0.05 : 0)
  }
}

export class SnatchRepCounter extends LockoutRepCounter {
  constructor(config?: Partial<LockoutConfig>) {
    super({
      lowBand: 0.28,
      headThresh: 0.5,
      holdMs: 100,
      minRepMs: 400,
      name: 'snatch',
      ...config
    })
  }
}

export class HalfSnatchRepCounter extends LockoutRepCounter {
  constructor() {
    super({
      lowBand: 0.25,
      headThresh: 0.5,
      holdMs: 100,
      minRepMs: 400,
      name: 'half-snatch'
    })
  }
}

export class LongCycleRepCounter extends LockoutRepCounter {
  constructor() {
    super({
      lowBand: 0.3,
      headThresh: 0.5,
      holdMs: 100,
      minRepMs: 500,
      name: 'long-cycle'
    })
  }
}

// --- Jerk -------------------------------------------------------------------

export class JerkRepCounter extends LockoutRepCounter {
  constructor() {
    super({
      lowBand: 0.15, // rack/drop band (hand near shoulder)
      headThresh: 0.5,
      holdMs: 100,
      minRepMs: 400,
      name: 'jerk'
    })
  }

  // For jerks, we re-arm on a rack-like position: hand in shoulder band with a bent elbow.
  protected override isLow(hand: HandSignal) {
    return hand.handAboveShoulder > 0.05 && hand.handAboveShoulder < 0.9
  }
}
