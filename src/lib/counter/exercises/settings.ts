import type { DerivedThresholds, LockoutConfig } from '../pose/repCounter'

export const defaultCounter = {
  lowFpsMode: false,
  voiceEnabled: false,
  debugOverlay: false,
  voiceSelected: 'alloy',
  swingApexHeight: 0.4,
  swingResetHeight: -0.1,
  swingHingeExit: 150,
  swingMinRepMs: 400,
  lockoutLowBand: 0.25,
  lockoutHeadThresh: 0.5,
  lockoutHoldMs: 75,
  lockoutMinRepMs: 400
}

export type CounterThresholds = { swing: DerivedThresholds; lockout: LockoutConfig }

export const getThresholds = (counter: typeof defaultCounter): CounterThresholds => ({
  swing: {
    apexHeight: counter.swingApexHeight,
    resetHeight: counter.swingResetHeight,
    hingeExit: counter.swingHingeExit,
    minRepMs: counter.swingMinRepMs
  },
  lockout: {
    lowBand: counter.lockoutLowBand,
    headThresh: counter.lockoutHeadThresh,
    holdMs: counter.lockoutHoldMs,
    minRepMs: counter.lockoutMinRepMs,
    name: 'lockout'
  }
})
