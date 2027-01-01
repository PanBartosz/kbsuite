import type { Keypoint, Pose } from '@tensorflow-models/pose-detection'

export type HandMode = 'left' | 'right' | 'auto' | 'both' | 'highest' | 'lockout'

export interface MotionSignals {
  hipAngle: number
  handHeightHip: number
  handAboveShoulder: number
  handAboveHead: number
  elbowAngle: number
  confidence: number
  handUsed: 'left' | 'right' | 'both'
}

export interface HandSignal {
  side: 'left' | 'right'
  handHeightHip: number
  handAboveShoulder: number
  handAboveHead: number
  elbowAngle: number
  confidence: number
}

export interface FrameSignals {
  hipAngle: number
  confidence: number
  hands: HandSignal[]
  overhead?: boolean
  wristSpan?: number
}

export type NamedKeypoints = Record<string, Keypoint | undefined>

const distance = (a?: Keypoint, b?: Keypoint) => {
  if (!a || !b) return 0
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.sqrt(dx * dx + dy * dy)
}

const angleDeg = (a?: Keypoint, b?: Keypoint, c?: Keypoint) => {
  if (!a || !b || !c) return NaN
  const ax = a.x - b.x, ay = a.y - b.y
  const cx = c.x - b.x, cy = c.y - b.y
  const dot = ax * cx + ay * cy
  const mag = Math.sqrt((ax * ax + ay * ay) * (cx * cx + cy * cy))
  if (!mag) return NaN
  const cos = Math.min(1, Math.max(-1, dot / mag))
  return (Math.acos(cos) * 180) / Math.PI
}

export const indexKeypoints = (pose: Pose): NamedKeypoints => {
  const map: NamedKeypoints = {}
  for (const kp of pose.keypoints) {
    if (kp.name) map[kp.name] = kp
  }
  return map
}

export const extractMotionSignals = (
  pose: Pose,
  handMode: HandMode = 'auto',
  forcedHand?: 'left' | 'right' | 'both'
): MotionSignals => {
  const named = indexKeypoints(pose)
  const leftHip = named['left_hip']
  const rightHip = named['right_hip']
  const leftShoulder = named['left_shoulder']
  const rightShoulder = named['right_shoulder']
  const leftKnee = named['left_knee']
  const rightKnee = named['right_knee']
  const leftWrist = named['left_wrist']
  const rightWrist = named['right_wrist']
  const leftElbow = named['left_elbow']
  const rightElbow = named['right_elbow']
  const nose = named['nose']
  const leftEye = named['left_eye']
  const rightEye = named['right_eye']

  const torsoLeft = distance(leftShoulder, leftHip)
  const torsoRight = distance(rightShoulder, rightHip)
  const torso = Math.max(10, (torsoLeft + torsoRight) / 2) // pixels; avoid divide by zero

  const hips = averagePoint(leftHip, rightHip)
  const shoulders = averagePoint(leftShoulder, rightShoulder)
  const head = averagePoint(nose, averagePoint(leftEye, rightEye))
  const shoulderScore = averageScore(leftShoulder, rightShoulder)
  const hipScore = averageScore(leftHip, rightHip)

  const hipAngleLeft = angleDeg(leftShoulder, leftHip, leftKnee)
  const hipAngleRight = angleDeg(rightShoulder, rightHip, rightKnee)
  const hipAngles = [hipAngleLeft, hipAngleRight].filter((v) => Number.isFinite(v))
  const hipAngle = hipAngles.length ? hipAngles.reduce((a, b) => a + b, 0) / hipAngles.length : NaN

  // hand selection
  const wristChoice = chooseHand({ left: leftWrist, right: rightWrist }, handMode, forcedHand)
  const elbowChoice = chooseHand({ left: leftElbow, right: rightElbow }, handMode, forcedHand ?? wristChoice.handUsed)
  const shoulderChoice = chooseHand({ left: leftShoulder, right: rightShoulder }, handMode, forcedHand ?? wristChoice.handUsed)

  const wrist = wristChoice.kp
  const elbow = elbowChoice.kp
  const shoulder = shoulderChoice.kp

  const wristScore = wrist?.score ?? 0
  const handUsed = forcedHand ?? wristChoice.handUsed

  // Fall back to elbow/shoulder position if wrist is occluded so we still track height.
  const handPoint = wrist ?? elbow ?? shoulder

  const handHeightHip = handPoint && hips ? -(handPoint.y - hips.y) / torso : NaN
  const handAboveShoulder = handPoint && shoulders ? (shoulders.y - handPoint.y) / torso : NaN
  const handAboveHead = handPoint && head ? (head.y - handPoint.y) / torso : NaN

  const elbowAngle = angleDeg(shoulder, elbow, wrist)

  const confidence = Math.min(hipScore, shoulderScore, wristScore)
  return {
    hipAngle,
    handHeightHip,
    handAboveShoulder,
    handAboveHead,
    elbowAngle,
    confidence,
    handUsed
  }
}

const mean = (a?: number, b?: number) =>
  a == null ? b ?? NaN : b == null ? a : (a + b) / 2

export const extractFrameSignals = (
  pose: Pose,
  coordinateScale = 1,
  named = indexKeypoints(pose)
): FrameSignals => {
  const { left_hip: lh, right_hip: rh, left_shoulder: ls, right_shoulder: rs } = named
  const torso = Math.max(10 * coordinateScale, (distance(ls, lh) + distance(rs, rh)) / 2)
  const hipY = mean(lh?.y, rh?.y)
  const shoulderY = mean(ls?.y, rs?.y)
  const headY = mean(named.nose?.y, averageEyesY(named))
  const { left_wrist: lw, right_wrist: rw } = named
  const shoulderScore = averageScore(ls, rs)
  const leftAngle = angleDeg(ls, lh, named.left_knee)
  const rightAngle = angleDeg(rs, rh, named.right_knee)
  const hipAngle = Number.isFinite(leftAngle)
    ? Number.isFinite(rightAngle) ? (leftAngle + rightAngle) / 2 : leftAngle
    : rightAngle

  function hand(side: HandSignal['side'], shoulder?: Keypoint, elbow?: Keypoint, wrist?: Keypoint): HandSignal {
    const point = wrist ?? elbow ?? shoulder
    const y = point?.y ?? NaN
    const angle = angleDeg(shoulder, elbow, wrist)
    return {
      side,
      handHeightHip: (hipY - y) / torso,
      handAboveShoulder: (shoulderY - y) / torso,
      handAboveHead: (headY - y) / torso,
      elbowAngle: !Number.isFinite(angle) && shoulder && elbow ? 180 : angle,
      // A clearly visible shoulder alone says nothing about a noisy wrist.
      confidence: Math.min(shoulderScore, wrist?.score ?? 0)
    }
  }

  return {
    hipAngle,
    confidence: Math.min(averageScore(lh, rh), shoulderScore),
    wristSpan: lw && rw ? Math.abs(lw.x - rw.x) / torso : 0,
    hands: [
      hand('left', ls, named.left_elbow, named.left_wrist),
      hand('right', rs, named.right_elbow, named.right_wrist)
    ]
  }
}

function averageEyesY(named: NamedKeypoints) {
  if (named.left_eye || named.right_eye) return mean(named.left_eye?.y, named.right_eye?.y)
}

const averagePoint = (a?: Keypoint, b?: Keypoint): Keypoint | undefined => {
  if (!a && !b) return undefined
  if (a && !b) return a
  if (!a && b) return b
  if (!a || !b) return undefined
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    name: '',
    score: ((a.score ?? 0) + (b.score ?? 0)) / 2
  }
}

const averageScore = (a?: Keypoint, b?: Keypoint) => mean(a?.score, b?.score) || 0

export const resetHandSelection = () => {
  // no-op placeholder for future sticky reset
}

const chooseHand = (
  kp: { left?: Keypoint; right?: Keypoint },
  mode: HandMode,
  forced?: 'left' | 'right' | 'both'
): { kp?: Keypoint; handUsed: 'left' | 'right' | 'both' } => {
  if (forced === 'both') {
    if (kp.left && kp.right) return { kp: averagePoint(kp.left, kp.right), handUsed: 'both' }
    if (kp.left) return { kp: kp.left, handUsed: 'left' }
    if (kp.right) return { kp: kp.right, handUsed: 'right' }
  }
  if (forced === 'left' || forced === 'right') {
    return { kp: kp[forced], handUsed: forced }
  }
  if (mode === 'left' || mode === 'right') {
    return { kp: kp[mode], handUsed: mode }
  }
  const leftScore = kp.left?.score ?? 0
  const rightScore = kp.right?.score ?? 0

  if (mode === 'both') {
    if (!kp.left || !kp.right)
      return leftScore >= rightScore ? { kp: kp.left, handUsed: 'left' } : { kp: kp.right, handUsed: 'right' }
    return { kp: averagePoint(kp.left, kp.right), handUsed: 'both' }
  }

  if (mode === 'highest') {
    const leftY = kp.left?.y ?? Number.POSITIVE_INFINITY
    const rightY = kp.right?.y ?? Number.POSITIVE_INFINITY
    // lower y means higher on screen
    if (!kp.left && !kp.right) return { kp: undefined, handUsed: 'left' }
    return leftY <= rightY ? { kp: kp.left, handUsed: 'left' } : { kp: kp.right, handUsed: 'right' }
  }

  if (mode === 'lockout') {
    const candidate = leftScore >= rightScore ? 'left' : 'right'
    return { kp: candidate === 'left' ? kp.left : kp.right, handUsed: candidate }
  }

  // auto: pick higher confidence
  return leftScore >= rightScore ? { kp: kp.left, handUsed: 'left' } : { kp: kp.right, handUsed: 'right' }
}
