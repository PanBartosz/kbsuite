import type { Pose } from '@tensorflow-models/pose-detection'

export interface FrameIdentity {
  id: number
  generation: number
  capturedAt: number
}
export type IncomingMessage =
  | { type: 'init'; preferredBackend?: string }
  | ({ type: 'frame'; image: ImageBitmap; headThreshold?: number } & FrameIdentity)
export type OutgoingMessage =
  | { type: 'ready'; backend: string }
  | ({ type: 'poses'; poses: Pose[]; overhead?: boolean; inferenceMs: number } & FrameIdentity)
  | { type: 'error'; message: string; id?: number; generation?: number }

export const frameSize = (width: number, height: number) => {
  const scale = Math.min(1, 640 / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// A 30 Hz camera never delivers a frame exactly 50 ms after the last one.
// Carry the fractional frame forward, without catching up after a stall.
export function nextFrameTime(now: number, due: number, lowFps: boolean) {
  const period = lowFps ? 100 : 50
  return due === 0 || now - due > period / 2 ? now + period : due + period
}
