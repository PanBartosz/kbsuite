import { test, expect } from '@playwright/test'

const fakeWorker = `
let count = 0;
onmessage = async ({data}) => {
  if (data.type === 'init') { postMessage({type:'ready', backend:'test'}); return; }
  const {id, generation, capturedAt, image} = data;
  image.close();
  setTimeout(() => postMessage({type:'poses', id, generation, capturedAt, poses:[], inferenceMs:80}), 80);
};`

const countingWorker = `
    let frame = 0;
    let generation = -1;
    onmessage = ({ data }) => {
      if (data.type === 'init') { postMessage({ type:'ready', backend:'test' }); return; }
      data.image.close();
      if (data.generation !== generation) { frame = 0; generation = data.generation; }
      const wristY = frame++ % 24 < 12 ? 300 : 40;
      const keypoints = [
        ['left_shoulder',80,100], ['right_shoulder',120,100],
        ['left_hip',80,200], ['right_hip',120,200],
        ['left_knee',80,300], ['right_knee',120,300],
        ['left_elbow',80,120], ['right_elbow',120,240],
        ['left_wrist',80,wristY], ['right_wrist',120,300], ['nose',100,60]
      ].map(([name,x,y]) => ({name,x,y,score:1}));
      setTimeout(() => postMessage({type:'poses', id:data.id, generation:data.generation,
        capturedAt:data.capturedAt, inferenceMs:60, poses:[{score:1,keypoints}]}), 60);
    }
  `

const workoutYaml = `title: Counter test
preStartSeconds: 0
defaultRepCounterMode: swing
enableRepCounter: work
enableModeChanging: false
rounds:
  - id: round
    label: Test
    sets:
      - id: set
        label: Swings
        workSeconds: 120
        restSeconds: 5
        repetitions: 2
`

async function loadWorkout(page: any) {
  await page.route('**/pose.worker-*.js', (route: any) => route.fulfill({ contentType: 'application/javascript', body: fakeWorker }))
  await page.route('**/api/workouts', (route: any) => route.fulfill({ json: { workouts: [{ id: 'counter-test', name: 'Counter test', yaml_source: workoutYaml }] } }))
  await page.goto('/big-picture?workout=counter-test')
  await expect(page.locator('.mobile-workout')).toBeVisible()
}

for (const path of ['/big-picture', '/timer', '/counter']) {
  test(`first visit to ${path} uses the layout session for settings even on a slow connection`, async ({ page }) => {
    // Client-only routes load the session separately from the page scripts.
    // Delay the data request so importing the settings store wins that race.
    await page.route('**/__data.json*', async route => {
      await new Promise(resolve => setTimeout(resolve, 250))
      await route.continue()
    })
    const settings = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings')
    await page.goto(path)
    const response = await settings
    const cookie = await response.request().headerValue('cookie')
    expect(/(?:^|;\s*)kb_session=/.test(cookie ?? '')).toBe(true)
    const session = await (await page.request.get('/api/session')).json()
    expect((await response.json()).userId).toBe(session.userId)
  })
}

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 360, height: 640 }]) {
  test(`numbers and controls fit ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await loadWorkout(page)
    const panel = page.locator('.timer-panel')
    await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible()
    const dimensions = await panel.evaluate((element) => ({ width: element.scrollWidth, client: element.clientWidth }))
    expect(dimensions.width).toBeLessThanOrEqual(dimensions.client + 1)
    for (const selector of ['.timer-display__time', '.mobile-stats .rep-number', '.video-panel', '.control-bar']) {
      const rect = await panel.locator(selector).boundingBox()
      expect(rect).not.toBeNull()
      expect(rect!.width).toBeGreaterThan(0)
    }
    for (const button of await panel.locator('.control-bar button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48)
    }
    await page.screenshot({ path: `/tmp/kb-suite-normal-${viewport.width}x${viewport.height}.png` })
    for (const selector of ['.timer-display__current', '.video-panel', '.timer-display__next', '.control-bar']) {
      const rect = await panel.locator(selector).boundingBox()
      expect(rect!.y).toBeGreaterThanOrEqual(0)
      expect(rect!.y + rect!.height).toBeLessThanOrEqual(viewport.height + 1)
    }
    await panel.getByRole('button', { name: 'Enter fullscreen' }).click()
    await expect(panel).toHaveClass(/timer-panel--fullscreen/)
    const bottom = await panel.locator('.control-bar').boundingBox()
    expect(bottom!.y + bottom!.height).toBeLessThanOrEqual(viewport.height + 1)
    const preview = await panel.locator('.video-panel').boundingBox()
    const current = await panel.locator('.timer-display__current').boundingBox()
    expect(preview!.y >= current!.y + current!.height - 1 || preview!.x >= current!.x + current!.width - 1).toBeTruthy()
    await page.screenshot({ path: `/tmp/kb-suite-${viewport.width}x${viewport.height}.png` })
  })
}

test('camera survives pause, resize and fullscreen; stop releases tracks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.evaluate(() => {
    (window as any).__cameraStarts = 0
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (constraints) => {
      (window as any).__cameraStarts++
      return original(constraints)
    }
  })
  const controls = page.locator('.timer-panel .control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => !!video.srcObject)).toBeTruthy()
  await controls.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(controls.getByRole('button', { name: 'Resume', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.getByRole('button', { name: 'Enter fullscreen' }).click()
  await controls.getByRole('button', { name: 'Resume', exact: true }).click()
  expect(await page.evaluate(() => (window as any).__cameraStarts)).toBe(1)
  await page.evaluate(() => { (window as any).__track = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0] })
  await controls.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.locator('.confirm-modal').getByRole('button', { name: 'Stop', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__track.readyState)).toBe('ended')
})

test('late camera permission cannot reopen a stopped session', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints)
      ;(window as any).__lateTrack = stream.getVideoTracks()[0]
      await new Promise<void>((resolve) => { (window as any).__grantCamera = resolve })
      return stream
    }
  })
  const controls = page.locator('.timer-panel .control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.evaluate(() => !!(window as any).__grantCamera)).toBeTruthy()
  await controls.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.locator('.confirm-modal').getByRole('button', { name: 'Stop', exact: true }).click()
  await page.evaluate(() => (window as any).__grantCamera())
  await expect.poll(() => page.evaluate(() => (window as any).__lateTrack.readyState)).toBe('ended')
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject)).toBeNull()
})

test('permission failure leaves timer controls usable and offers retry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Camera permission denied', 'NotAllowedError') } })
  await page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Retry camera', exact: true })).toBeVisible()
  await expect(page.locator('.control-bar').getByRole('button', { name: 'Pause', exact: true })).toBeEnabled()
})

test('inference has one active request and suspends on pause and visibility changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    const original = Worker.prototype.postMessage
    ;(window as any).__frames = []
    ;(window as any).__inFlight = 0
    ;(window as any).__maxInFlight = 0
    const watched = new WeakSet<Worker>()
    Worker.prototype.postMessage = function (message, transfer: any) {
      if (message.type === 'frame') {
        if (!watched.has(this)) {
          watched.add(this)
          this.addEventListener('message', ({ data }) => {
            if (data.type === 'poses') (window as any).__inFlight--
          })
        }
        ;(window as any).__frames.push({ id: message.id, generation: message.generation, width: message.image.width, height: message.image.height })
        ;(window as any).__inFlight++
        ;(window as any).__maxInFlight = Math.max((window as any).__maxInFlight, (window as any).__inFlight)
      }
      return original.call(this, message, transfer)
    }
  })
  await loadWorkout(page)
  const controls = page.locator('.timer-panel .control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__frames.length)).toBeGreaterThan(3)
  expect(await page.evaluate(() => (window as any).__maxInFlight)).toBe(1)
  expect(await page.evaluate(() => (window as any).__frames.every((frame: any) => Math.max(frame.width, frame.height) <= 640))).toBeTruthy()
  await controls.getByRole('button', { name: 'Pause', exact: true }).click()
  const count = await page.evaluate(() => (window as any).__frames.length)
  await page.waitForTimeout(350)
  expect(await page.evaluate(() => (window as any).__frames.length)).toBe(count)
  await controls.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__frames.length)).toBeGreaterThan(count)
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const hiddenCount = await page.evaluate(() => (window as any).__frames.length)
  await page.waitForTimeout(350)
  expect(await page.evaluate(() => (window as any).__frames.length)).toBe(hiddenCount)
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => page.evaluate(() => (window as any).__frames.length)).toBeGreaterThan(hiddenCount)
})

for (const theme of ['dark', 'light', 'vibrant', 'neon', 'midnight', 'sand']) {
  test(`long labels and enlarged text remain reachable in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await page.addInitScript((theme) => localStorage.setItem('gs_ai_timer_theme', theme), theme)
    await loadWorkout(page)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px'
      document.querySelector('.timer-display__label')!.textContent = 'Long exercise description with multiple words and instructions'
    })
    await page.getByRole('button', { name: 'Enter fullscreen' }).click()
    await page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true }).scrollIntoViewIfNeeded()
    await expect(page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true })).toBeInViewport()
    const sizes = await page.locator('.timer-panel').evaluate((el) => ({ scroll: el.scrollWidth, width: el.clientWidth }))
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.width + 1)
  })
}

test('natural completion releases the camera', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.locator('.workout-editor > summary').click()
  await page.locator('.config-editor textarea').fill(workoutYaml.replace('workSeconds: 120', 'workSeconds: 2').replace('restSeconds: 5', 'restSeconds: 0').replace('repetitions: 2', 'repetitions: 1'))
  await page.getByRole('button', { name: 'Apply changes', exact: true }).click()
  await page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => !!video.srcObject)).toBeTruthy()
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject === null), { timeout: 8000 }).toBeTruthy()
})

test('counted reps survive pause and are logged to the correct phase on skip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.route('**/pose.worker-*.js', (route) => route.fulfill({ contentType: 'application/javascript', body: countingWorker }))
  const controls = page.locator('.timer-panel .control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  const reps = page.locator('.mobile-stats .rep-number')
  await expect(reps).toHaveText('2', { timeout: 12000 })
  await controls.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(reps).toHaveText('2')
  await controls.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(page.locator('.timer-panel__status-pill')).toContainText(/paused/i)
  await page.locator('.status-actions').getByRole('button', { name: 'Summary', exact: true }).click()
  const summary = page.getByRole('dialog', { name: 'Workout summary' })
  await expect(summary.locator('input[type="number"]').first()).toHaveValue('2')
  await expect(summary.getByText('Counter · 2 reps to review')).toBeVisible()
  await summary.getByRole('button',{name:'Confirm counted reps'}).first().click()
  await expect(summary.getByText('Counter · 2 reps to review')).toHaveCount(0)
  await expect(summary.locator('input[type="number"]').first()).toHaveValue('2')
})

async function navigateToWorkouts(page: any) {
  await page.getByRole('button', { name: 'Toggle navigation' }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Workouts', exact: true }).click()
  await expect(page).toHaveURL(/\/workouts$/)
}

async function returnToBigPicture(page: any) {
  await page.getByRole('button', { name: 'Toggle navigation' }).click()
  const navigation = page.getByRole('navigation', { name: 'Main navigation' })
  await navigation.locator('summary', { hasText: 'Train' }).click()
  await navigation.getByRole('link', { name: 'Big Picture', exact: true }).click()
  await expect(page).toHaveURL(/\/big-picture$/)
}

async function setVisible(page: any, visible: boolean) {
  await page.evaluate((visible: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: visible ? 'visible' : 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  }, visible)
}

const timerSeconds = async (page: any) => {
  const text = await page.locator('.timer-display__time').innerText()
  const [minutes, seconds] = text.trim().split(':').map(Number)
  return minutes * 60 + seconds
}

for (const fullscreen of [false, true]) {
  test(`full workout can be inspected without interrupting timer or camera${fullscreen ? ' in fullscreen' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await loadWorkout(page)
    await page.locator('.workout-editor > summary').click()
    await page.locator('.config-editor textarea').fill(workoutYaml + `  - label: Final round\n    sets:\n      - label: Final presses\n        workSeconds: 60\n        repetitions: 8\n        restSeconds: 10\n`)
    await page.getByRole('button', { name: 'Apply changes', exact: true }).click()
    await page.locator('.workout-editor > summary').click()
    const controls = page.locator('.control-bar')
    await controls.getByRole('button', { name: 'Start', exact: true }).click()
    await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => !!video.srcObject)).toBeTruthy()
    await page.locator('video').evaluate((video: HTMLVideoElement) => (window as any).__originalStream = video.srcObject)
    if (fullscreen) await page.getByRole('button', { name: 'Enter fullscreen' }).click()
    const before = await timerSeconds(page)
    await page.locator('.status-actions').getByRole('button', { name: 'Workout', exact: true }).click()
    const overview = page.getByRole('dialog', { name: 'Counter test' })
    await expect(overview).toBeVisible()
    await expect(overview.locator('[aria-current="step"]')).toContainText('Swings')
    await overview.locator('li').last().scrollIntoViewIfNeeded()
    await expect(overview.locator('li').last()).toContainText('Final presses')
    await expect(overview.locator('li').last()).toBeInViewport()
    await page.waitForTimeout(1200)
    expect(await timerSeconds(page)).toBeLessThan(before)
    await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject === (window as any).__originalStream)).toBeTruthy()
    await page.screenshot({ path: `/tmp/kb-workout-overview-${fullscreen ? 'fullscreen' : 'normal'}.png` })
    await overview.getByRole('button', { name: 'Back to workout', exact: true }).click()
    await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  })
}

test('running workout and counted reps survive app navigation with no workout query', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.route('**/pose.worker-*.js', (route) => route.fulfill({ contentType: 'application/javascript', body: countingWorker }))
  const controls = page.locator('.control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  const reps = page.locator('.mobile-stats .rep-number')
  await expect(reps).toHaveText('2', { timeout: 12000 })
  const before = await timerSeconds(page)
  await navigateToWorkouts(page)
  await page.waitForTimeout(1500)
  await returnToBigPicture(page)
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  expect(await timerSeconds(page)).toBeLessThan(before)
  expect(await timerSeconds(page)).toBeGreaterThan(before - 8)
  await expect(reps).toHaveText('2')
  await expect(reps).toHaveText('3', { timeout: 10000 })
})

test('paused workout survives reload and navigation without reopening camera or losing reps', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.route('**/pose.worker-*.js', (route) => route.fulfill({ contentType: 'application/javascript', body: countingWorker }))
  const controls = page.locator('.control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  const reps = page.locator('.mobile-stats .rep-number')
  await expect(reps).toHaveText('2', { timeout: 12000 })
  await controls.getByRole('button', { name: 'Pause', exact: true }).click()
  const before = await timerSeconds(page)
  await page.reload()
  await expect(controls.getByRole('button', { name: 'Resume', exact: true })).toBeVisible()
  await expect(reps).toHaveText('2')
  expect(await timerSeconds(page)).toBe(before)
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject)).toBeNull()
  await navigateToWorkouts(page)
  await returnToBigPicture(page)
  await expect(controls.getByRole('button', { name: 'Resume', exact: true })).toBeVisible()
  expect(await timerSeconds(page)).toBe(before)
  await expect(reps).toHaveText('2')
  await controls.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect(reps).toHaveText('3', { timeout: 10000 })
})

test('returning after a stalled inference recreates camera and worker, preserving reps', async ({ page }) => {
  test.setTimeout(40000)
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.route('**/pose.worker-*.js', (route) => route.fulfill({ contentType: 'application/javascript', body: countingWorker }))
  await page.evaluate(() => {
    const Original = window.Worker
    ;(window as any).__poseWorkers = []
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (String(url).includes('pose.worker')) (window as any).__poseWorkers.push(this)
      }
      postMessage(message: any, transfer: any) {
        if (message.type === 'frame' && (window as any).__stallInference) {
          message.image.close()
          ;(window as any).__blockedFrame = true
          return
        }
        super.postMessage(message, transfer)
      }
    } as typeof Worker
  })
  const controls = page.locator('.control-bar')
  const reps = page.locator('.mobile-stats .rep-number')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(reps).toHaveText('2', { timeout: 12000 })
  await page.evaluate(() => (window as any).__stallInference = true)
  await expect.poll(() => page.evaluate(() => (window as any).__blockedFrame)).toBeTruthy()
  const before = await timerSeconds(page)
  await page.locator('video').evaluate((video: HTMLVideoElement) => (window as any).__oldStream = video.srcObject)
  await setVisible(page, false)
  expect(await page.evaluate(() => (window as any).__oldStream.getVideoTracks()[0].readyState)).toBe('ended')
  // Longer than the old PoseClient timeout: an abandoned inference must not poison recovery.
  await page.waitForTimeout(5300)
  await page.evaluate(() => (window as any).__stallInference = false)
  await setVisible(page, true)
  await expect.poll(() => page.evaluate(() => (window as any).__poseWorkers.length)).toBe(2)
  await expect(reps).toHaveText('2')
  expect(await timerSeconds(page)).toBeLessThanOrEqual(before - 5)
  await expect(reps).toHaveText('3', { timeout: 10000 })
  await expect(page.getByText('Counter stopped responding.', { exact: false })).toHaveCount(0)
})

test('hidden paused session resumes capture only when explicitly resumed; stopped session stays stopped', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  const controls = page.locator('.control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => !!video.srcObject)).toBeTruthy()
  await controls.getByRole('button', { name: 'Pause', exact: true }).click()
  await setVisible(page, false)
  await setVisible(page, true)
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject)).toBeNull()
  await controls.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => !!video.srcObject)).toBeTruthy()
  await setVisible(page, false)
  await controls.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.locator('.confirm-modal').getByRole('button', { name: 'Stop', exact: true }).click()
  await setVisible(page, true)
  await expect(controls.getByRole('button', { name: 'Start', exact: true })).toBeVisible()
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject)).toBeNull()
  await page.reload()
  await expect(controls.getByRole('button', { name: 'Start', exact: true })).toBeVisible()
})

test('returning after a phase ends uses the current phase and leaves saved reps on their original phase', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  const controls = page.locator('.control-bar')
  await controls.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.locator('.timer-panel__phase')).toHaveText('Phase 1 / 3')
  await navigateToWorkouts(page)
  // Model a longer absence without making the browser suite wait two minutes.
  await page.evaluate(() => {
    const key = 'kb-active-workout-v1'
    const session = JSON.parse(sessionStorage.getItem(key)!)
    session.clock.elapsedMs = 127000
    session.clock.sampledAt = Date.now()
    session.reps = 17
    session.entries.find((entry: any) => entry.phaseIndex === 0).loggedReps = 17
    sessionStorage.setItem(key, JSON.stringify(session))
  })
  await returnToBigPicture(page)
  await expect(page.locator('.timer-panel__phase')).toHaveText('Phase 3 / 3')
  await expect(page.locator('.mobile-stats .rep-number')).toHaveText('0')
  expect(await timerSeconds(page)).toBeLessThanOrEqual(118)
  await page.locator('.status-actions').getByRole('button', { name: 'Summary', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Workout summary' }).locator('input[type="number"]').first()).toHaveValue('17')
})

test('timer catches up after actual browser lifecycle suspension', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => !!video.srcObject)).toBeTruthy()
  const before = await timerSeconds(page)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
  await new Promise((resolve) => setTimeout(resolve, 3200))
  await cdp.send('Page.setWebLifecycleState', { state: 'active' })
  await expect.poll(() => timerSeconds(page)).toBeLessThanOrEqual(before - 3)
  await cdp.detach()
})

test('invalid session checkpoint does not break startup', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => sessionStorage.setItem('kb-active-workout-v1', JSON.stringify({ version: 1, source: 'rounds: []', name: {}, clock: { elapsedMs: 'bad' } })))
  await loadWorkout(page)
  await expect(page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true })).toBeVisible()
  await expect(page.locator('.timer-panel__phase')).toHaveText('No phase active')
})

test('completion while browsing the fullscreen workout exposes the summary and clears the session', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.locator('.workout-editor > summary').click()
  await page.locator('.config-editor textarea').fill(workoutYaml.replace('workSeconds: 120', 'workSeconds: 3').replace('restSeconds: 5', 'restSeconds: 0').replace('repetitions: 2', 'repetitions: 1'))
  await page.getByRole('button', { name: 'Apply changes', exact: true }).click()
  await page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: 'Enter fullscreen' }).click()
  await page.locator('.status-actions').getByRole('button', { name: 'Workout', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Counter test' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Workout summary' })).toBeVisible({ timeout: 8000 })
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('kb-active-workout-v1'))).toBeNull()
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject)).toBeNull()
})

test('switching between training views preserves the active workout and reps', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWorkout(page)
  await page.route('**/pose.worker-*.js', (route) => route.fulfill({ contentType: 'application/javascript', body: countingWorker }))
  await page.locator('.control-bar').getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.locator('.mobile-stats .rep-number')).toHaveText('2', { timeout: 12000 })
  await page.locator('.control-bar').getByRole('button', { name: 'Pause', exact: true }).click()
  const before = await timerSeconds(page)
  for (const name of ['Timer', 'Rep Counter', 'Big Picture']) {
    await page.getByRole('button', { name: 'Toggle navigation' }).click()
    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    await nav.locator('summary', { hasText: 'Train' }).click()
    await nav.getByRole('link', { name, exact: true }).click()
  }
  await expect(page.locator('.control-bar').getByRole('button', { name: 'Resume', exact: true })).toBeVisible()
  expect(await timerSeconds(page)).toBe(before)
  await expect(page.locator('.mobile-stats .rep-number')).toHaveText('2')
})
