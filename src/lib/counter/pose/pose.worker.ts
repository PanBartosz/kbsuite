/// <reference lib="webworker" />
import type { Pose, PoseDetector } from '@tensorflow-models/pose-detection'
import { load as loadMoveNet } from '@tensorflow-models/pose-detection/dist/movenet/detector'
import { SINGLEPOSE_LIGHTNING } from '@tensorflow-models/pose-detection/dist/movenet/constants'
import * as tf from '@tensorflow/tfjs-core'
import wasm from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url'
import simd from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url'
import threaded from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-threaded-simd.wasm?url'
import { OverheadProbe, PROBE_WIDTH } from './overhead'
import { indexKeypoints } from './signals'
import type { IncomingMessage, OutgoingMessage } from './protocol'

declare const self: DedicatedWorkerGlobalScope
let detector: PoseDetector | null = null
let initializing: Promise<void> | null = null
let busy = false
let generation = -1

const modelURL = new URL('/models/movenet-lightning-v4/model.json', self.location.origin).href
type Backend = 'webgpu' | 'webgl' | 'wasm'

async function selectBackend(backend: Backend) {
  if (backend === 'webgpu') {
    // Chromium can expose the API without an adapter. Avoid fetching
    // the backend in that case (TFJS assumes an adapter is available).
    if (!await self.navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })) return false
    await import('@tensorflow/tfjs-backend-webgpu')
  } else if (backend === 'webgl') {
    await import('@tensorflow/tfjs-backend-webgl')
  } else {
    const { setWasmPaths } = await import('@tensorflow/tfjs-backend-wasm')
    setWasmPaths({
      'tfjs-backend-wasm.wasm': wasm,
      'tfjs-backend-wasm-simd.wasm': simd,
      'tfjs-backend-wasm-threaded-simd.wasm': threaded
    })
  }
  return tf.setBackend(backend)
}

async function measure(candidate: PoseDetector) {
  const input = tf.zeros([480, 640, 3]) as tf.Tensor3D
  try {
    await candidate.estimatePoses(input) // compile the graph outside the measurement
    const start = performance.now()
    await candidate.estimatePoses(input)
    await candidate.estimatePoses(input)
    return (performance.now() - start) / 2
  } finally {
    input.dispose()
    candidate.reset()
  }
}

async function initDetector(preferredBackend?: string) {
  // A working GPU API can still be software-rendered or slower than WASM.
  // Stop as soon as the 50 ms camera budget leaves enough room for capture.
  const artifacts = await tf.io.http(modelURL).load!()
  const model = tf.io.fromMemory(artifacts)
  let best: { backend: Backend; ms: number; detector: PoseDetector } | undefined
  let lastError: unknown
  // Resume with the last working backend and validate it again after suspension.
  const backends: Backend[] = ['webgpu', 'webgl', 'wasm']
  const preferred = backends.findIndex(name => name === preferredBackend)
  if (preferred > 0) backends.unshift(...backends.splice(preferred, 1))
  for (const backend of backends) {
    let candidate: PoseDetector | undefined
    try {
      if (!await selectBackend(backend)) continue
      await tf.ready()
      candidate = await loadMoveNet({ modelType: SINGLEPOSE_LIGHTNING, modelUrl: model, enableSmoothing: true })
      const ms = await measure(candidate)
      if (!best || ms < best.ms) {
        if (best) {
          best.detector.dispose()
          tf.removeBackend(best.backend)
        }
        best = { backend, ms, detector: candidate }
        candidate = undefined
        if (ms <= 35) break
      }
    } catch (error) {
      lastError = error
    } finally {
      candidate?.dispose()
      if (best?.backend !== backend && tf.findBackendFactory(backend)) tf.removeBackend(backend)
    }
  }
  if (!best) throw lastError ?? new Error('No supported pose backend is available')
  if (tf.getBackend() !== best.backend) await tf.setBackend(best.backend)
  detector = best.detector
  self.postMessage({ type: 'ready', backend: best.backend } satisfies OutgoingMessage)
}

const probe = new OverheadProbe()
let surface: OffscreenCanvasRenderingContext2D | null = null
let probeAvailable = typeof OffscreenCanvas !== 'undefined'

function checkOverhead(pose: Pose | undefined, image: ImageBitmap, time: number, threshold?: number) {
  if (!probeAvailable || threshold === undefined || !pose) {
    probe.reset()
    return false
  }
  const scale = PROBE_WIDTH / image.width
  const height = Math.round(image.height * scale)
  try {
    return probe.update(indexKeypoints(pose), scale, time, threshold, () => {
      if (!surface || surface.canvas.height !== height) {
        surface = new OffscreenCanvas(PROBE_WIDTH, height).getContext('2d', { willReadFrequently: true })
      }
      if (!surface) throw new Error('No 2D context')
      surface.drawImage(image, 0, 0, PROBE_WIDTH, height)
      return surface.getImageData(0, 0, PROBE_WIDTH, height).data
    })
  } catch {
    // Older browsers may support an OffscreenCanvas without pixel readback.
    probeAvailable = false
    probe.reset()
    return false
  }
}

self.onmessage = async (event: MessageEvent<IncomingMessage>) => {
  const msg = event.data
  if (msg.type === 'init') {
    if (!initializing) {
      initializing = initDetector(msg.preferredBackend).catch((error) => {
        self.postMessage({ type: 'error', message: String(error) } satisfies OutgoingMessage)
      })
    }
    return
  }
  if (!detector || busy) {
    msg.image.close()
    self.postMessage({ type: 'error', id: msg.id, generation: msg.generation, message: 'Counter is not ready for a frame' } satisfies OutgoingMessage)
    return
  }
  busy = true
  const started = performance.now()
  try {
    if (generation !== msg.generation) {
      detector.reset()
      probe.reset()
      generation = msg.generation
    }
    // TFJS accepts ImageBitmap at runtime, but its detector input type omits it.
    const poses = await detector.estimatePoses(msg.image as unknown as HTMLCanvasElement, {
      maxPoses: 1, flipHorizontal: false
    }, msg.capturedAt)
    const overhead = checkOverhead(poses[0], msg.image, msg.capturedAt, msg.headThreshold)
    self.postMessage({ type: 'poses', poses, overhead, id: msg.id, generation: msg.generation,
      capturedAt: msg.capturedAt, inferenceMs: performance.now() - started } satisfies OutgoingMessage)
  } catch (error) {
    self.postMessage({ type: 'error', id: msg.id, generation: msg.generation, message: String(error) } satisfies OutgoingMessage)
  } finally {
    msg.image.close()
    busy = false
  }
}
