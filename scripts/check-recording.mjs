// Replay locally, at fixed capture times, so a slow machine cannot skip peaks.
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { readdir, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'

const [, , mode, file, rate = '20', expected] = process.argv
const fps = Number(rate)
const targets = expected === undefined ? undefined : expected.split(',').filter(Boolean).map(Number)
if (!file || !['swing', 'lockout'].includes(mode) || ![10, 20].includes(fps) ||
    targets?.some((t, i) => !Number.isFinite(t) || t < 0 || (i > 0 && t <= targets[i - 1]))) {
  throw new Error('Usage: npm run check:recording -- swing|lockout FILE [10|20] [expected times in seconds, comma-separated]')
}
await stat(file)
const root = resolve('.svelte-kit/output/client')
const workers = '/_app/immutable/workers/'
const name = (await readdir(root + workers)).find(f => f.startsWith('pose.worker-') && f.endsWith('.js'))
if (!name) throw new Error('Build the application with npm run build first')
const { outputFiles } = await build({
  stdin: {
    resolveDir: resolve('src/lib/counter'),
    contents: `export * from './pose/signals'
      export * from './pose/protocol'
      export * from './exercises/config'
      export * from './exercises/settings'`
  },
  bundle: true, format: 'iife', globalName: 'counterLib', write: false
})
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  // Serve only the application build from disk. No API, webcam, uploaded files or network.
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://localhost') return route.abort()
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<input type="file">' })
    const path = resolve(root, '.' + url.pathname)
    if (!path.startsWith(root + sep)) return route.abort()
    return route.fulfill({ path })
  })
  await page.goto('http://localhost')
  await page.addScriptTag({ content: outputFiles[0].text })
  await page.locator('input').setInputFiles(resolve(file))
  const result = await page.evaluate(async ({ url, fps, mode }) => {
    const { defaultCounter, getThresholds, frameSize, createCounterForExercise, extractFrameSignals } = window.counterLib
    const thresholds = getThresholds(defaultCounter)
    const counter = createCounterForExercise(mode, thresholds)
    const headThreshold = mode === 'lockout' ? thresholds.lockout.headThresh : undefined
    const worker = new Worker(url, { type: 'module' })
    function infer(message, transfers = []) {
      return new Promise((ok, fail) => {
        const timeout = setTimeout(() => fail(new Error('Worker timed out')), 60000)
        worker.onerror = e => fail(new Error(e.message))
        worker.onmessage = ({ data }) => {
          clearTimeout(timeout)
          if (data.type === 'error') fail(new Error(data.message))
          else ok(data)
        }
        worker.postMessage(message, transfers)
      })
    }
    const { backend } = await infer({ type: 'init' })
    const video = document.createElement('video')
    video.muted = true
    const waitFor = event => new Promise((ok, fail) => {
      const timeout = setTimeout(() => fail(new Error('Video timed out')), 15000)
      video.onerror = () => fail(new Error(video.error.message))
      video.addEventListener(event, () => { clearTimeout(timeout); ok() }, { once: true })
    })
    const ready = waitFor('loadeddata')
    video.src = URL.createObjectURL(document.querySelector('input').files[0])
    await ready
    if (!Number.isFinite(video.duration)) throw new Error('Recording has no finite duration')
    const { width, height } = frameSize(video.videoWidth, video.videoHeight)
    const times = [], reps = []
    const frames = Math.floor(video.duration * fps)
    let missing = 0, lastPose = 0
    counter.reset()
    const base = Date.now()
    for (let id = 0; id < frames; id++) {
      const sought = waitFor('seeked')
      video.currentTime = id / fps
      await sought
      const image = video.videoWidth === width && video.videoHeight === height
        ? await createImageBitmap(video)
        : await createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' })
      const capturedAt = base + id * 1000 / fps
      const { poses, overhead, inferenceMs } = await infer({
        type: 'frame', generation: 1, image, capturedAt, id, headThreshold
      }, [image])
      times.push(inferenceMs)
      if (!poses.length) {
        missing++
        counter.interruptHold()
        continue
      }
      if (lastPose && capturedAt - lastPose > 1000) counter.resetTracking()
      lastPose = capturedAt
      const signals = extractFrameSignals(poses[0], width / 1920)
      signals.overhead = overhead
      const update = counter.update(signals, capturedAt)
      if (update && update.count > reps.length) reps.push(id / fps)
    }
    times.sort((a, b) => a - b)
    const ms = p => Number(times[Math.floor(times.length * p)]?.toFixed(1))
    return { mode, fps, backend, frames, missing, medianMs: ms(0.5), p95Ms: ms(0.95), count: reps.length, reps }
  }, { url: workers + name, fps, mode })
  console.log(JSON.stringify(result))
  if (targets && (targets.length !== result.count || targets.some((t, i) => Math.abs(t - result.reps[i]) > 0.5))) {
    throw new Error('Detected reps differ from the supplied timestamps by more than 0.5 s, or totals differ')
  }
} finally {
  await browser.close()
}
