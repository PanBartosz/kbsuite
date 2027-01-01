import { indexKeypoints } from './signals'
import type { Pose } from '@tensorflow-models/pose-detection'

const CONNECTORS: Array<[string, string]> = [
  ['left_hip', 'left_knee'],
  ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'],
  ['right_knee', 'right_ankle'],
  ['left_shoulder', 'left_elbow'],
  ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'],
  ['right_elbow', 'right_wrist'],
  ['left_shoulder', 'right_shoulder'],
  ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_hip'],
  ['right_shoulder', 'right_hip']
]

export interface DrawOptions {
  color?: string
  lowConfidenceColor?: string
  minScore?: number
}

export const drawPose = (
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  { color = '#22d3ee', lowConfidenceColor = '#f97316', minScore = 0.3 }: DrawOptions = {},
  named = indexKeypoints(pose)
) => {
  ctx.lineWidth = 4
  // Submit one path per confidence group instead of painting every limb separately.
  for (let pass = 0; pass <= 1; pass++) {
    const visible = pass === 1
    let hasLines = false
    ctx.beginPath()
    for (const [a, b] of CONNECTORS) {
      const pa = named[a], pb = named[b]
      if (!pa || !pb || ((pa.score ?? 0) > minScore && (pb.score ?? 0) > minScore) !== visible) continue
      ctx.moveTo(pa.x, pa.y)
      ctx.lineTo(pb.x, pb.y)
      hasLines = true
    }
    if (hasLines) {
      ctx.strokeStyle = visible ? color : lowConfidenceColor
      ctx.stroke()
    }
  }
  for (let pass = 0; pass <= 1; pass++) {
    const visible = pass === 1
    let hasPoints = false
    ctx.beginPath()
    for (const kp of pose.keypoints) {
      if (!kp.name || ((kp.score ?? 0) > minScore) !== visible) continue
      ctx.moveTo(kp.x + 5, kp.y)
      ctx.arc(kp.x, kp.y, 5, 0, Math.PI * 2)
      hasPoints = true
    }
    if (hasPoints) {
      ctx.fillStyle = visible ? color : lowConfidenceColor
      ctx.fill()
    }
  }
}
