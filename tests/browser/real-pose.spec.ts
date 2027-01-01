import { test, expect } from '@playwright/test'
// The full model must run from the local build even when third-party requests fail.
test('real detector initializes, consumes frames and recovers after backgrounding', async ({ page }) => {
  test.skip(process.env.KB_REAL_POSE !== '1', 'Set KB_REAL_POSE=1 for the real model smoke test')
  test.setTimeout(90000)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, route => route.abort())
  await page.addInitScript(() => {
    const Original = window.Worker
    ;(window as any).__poseResults = 0
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (String(url).includes('pose.worker')) this.addEventListener('message', ({ data }) => {
          if (data.type === 'poses') (window as any).__poseResults++
        })
      }
    } as typeof Worker
  })
  await page.goto('/counter')
  await page.locator('.diagnostics > summary').click()
  await page.locator('.controls').getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.locator('.camera-status').filter({ hasText: 'Preparing counter' })).toBeHidden({ timeout: 65000 })
  await expect(page.getByRole('button', { name: 'Retry camera', exact: true })).toHaveCount(0)
  await expect.poll(() => page.locator('.stats').first().innerText(), { timeout: 15000 }).toMatch(/webgpu|webgl|wasm/)
  await expect.poll(() => page.evaluate(() => (window as any).__poseResults), { timeout: 15000 }).toBeGreaterThan(3)
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject === null)).toBeTruthy()
  const before = await page.evaluate(() => (window as any).__poseResults)
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => !!video.srcObject)).toBeTruthy()
  await expect(page.locator('.camera-status').filter({ hasText: 'Preparing counter' })).toBeHidden({ timeout: 65000 })
  await expect.poll(() => page.evaluate(() => (window as any).__poseResults), { timeout: 15000 }).toBeGreaterThan(before + 3)
  await expect(page.getByRole('button', { name: 'Retry camera', exact: true })).toHaveCount(0)
})
