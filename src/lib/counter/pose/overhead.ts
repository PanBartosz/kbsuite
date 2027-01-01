import type { NamedKeypoints } from './signals'

// In profile, the model can put both wrists on the free hand. Check only
// the small area above the head against a recent hands-down reference.
// Discard the reference after a tracking gap and reject large displacements.
export const PROBE_WIDTH = 160
type Pixels = Uint8ClampedArray

export class OverheadProbe {
  private reference?: { pixels: Pixels; x: number; y: number; time: number }
  private lastTime = 0

  reset() {
    this.reference = undefined
    this.lastTime = 0
  }

  update(points: NamedKeypoints, scale: number, time: number, threshold: number, read: () => Pixels) {
    if (time - this.lastTime > 350 || time <= this.lastTime) this.reset()
    this.lastTime = time
    const { left_shoulder: ls, right_shoulder: rs, left_hip: lh, right_hip: rh,
      left_wrist: lw, right_wrist: rw, nose } = points
    if (!ls || !rs || !lh || !rh || !lw || !rw || !nose ||
        Math.min(ls.score ?? 0, rs.score ?? 0, lh.score ?? 0, rh.score ?? 0) < 0.25) return false

    const hipX = (lh.x + rh.x) * scale / 2
    const hipY = (lh.y + rh.y) * scale / 2
    const shoulderY = (ls.y + rs.y) * scale / 2
    const torso = hipY - shoulderY
    // Record a clear background with a wrist near or below the hip.
    if (((lw.score ?? 0) >= 0.35 && lw.y * scale >= hipY - 0.15 * torso) ||
        ((rw.score ?? 0) >= 0.35 && rw.y * scale >= hipY - 0.15 * torso)) {
      if (!this.reference || time - this.reference.time >= 150) {
        this.reference = { pixels: read(), x: hipX, y: hipY, time }
      }
      return false
    }

    const ref = this.reference
    if (!ref || time - ref.time > 3000 || torso < 9 || (nose.score ?? 0) < 0.3 ||
        Math.abs(hipX - ref.x) > torso * 0.6 || Math.abs(hipY - ref.y) > torso * 0.6 ||
        Math.abs(ls.x - rs.x) * scale > torso * 0.55 ||
        Math.hypot(lw.x - rw.x, lw.y - rw.y) * scale > torso * 0.65 ||
        Math.max(lw.score ?? 0, rw.score ?? 0) < 0.3) return false

    const x = Math.round((ls.x + rs.x) * scale / 2)
    const head = Math.round(nose.y * scale)
    const top = Math.round(head - (threshold + 0.65) * torso)
    const bottom = Math.round(head - threshold * torso)
    const radius = Math.round(torso * 0.75)
    if (top < 0 || bottom <= top || x < 2 * radius || x + 2 * radius >= PROBE_WIDTH) return false
    const pixels = read()
    if (pixels.length !== ref.pixels.length || head >= pixels.length / (4 * PROBE_WIDTH)) return false
    return hasOverheadMotion(ref.pixels, pixels, x, top, bottom, head, radius)
  }
}

function hasOverheadMotion(before: Pixels, after: Pixels, x: number, top: number, bottom: number, head: number, radius: number) {
  // Compare the central column with two equal-area background strips. A
  // lighting change or a moving camera changes the strips as well.
  let center = 0, outside = 0, connected = 0
  let solidRows = 0
  const minRun = Math.max(2, Math.round(radius * 0.3))
  for (let y = top; y < head; y++) {
    let run = 0, longest = 0
    for (let dx = -2 * radius; dx < 2 * radius; dx++) {
      const i = (y * PROBE_WIDTH + x + dx) * 4
      const difference = Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) +
        Math.abs(before[i + 2] - after[i + 2])
      if (difference < 110) { run = 0; continue }
      if (dx >= -radius && dx < radius) {
        if (y < bottom) {
          center++
          longest = Math.max(longest, ++run)
        } else connected++
      } else if (y < bottom) outside++
    }
    if (longest >= minRun) solidRows++
  }
  const area = 2 * radius * (bottom - top)
  return solidRows >= minRun && outside < area * 0.06 && center > area * 0.09 + outside && center < area * 0.6 &&
    connected > 2 * radius * (head - bottom) * 0.05
}
