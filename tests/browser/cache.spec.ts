import { test, expect } from '@playwright/test'
test.use({ serviceWorkers: 'allow' })
test('audio and pose weights load only on demand and remain available offline', async ({ page, context }) => {
  await page.goto('/timer')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBeTruthy()
  const optionalCount = await page.evaluate(async () => {
    const names = await caches.keys()
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()))
    return requests.flat().filter(request => /\/voices\/.*\.mp3$|\/models\//.test(request.url)).length
  })
  expect(optionalCount).toBe(0)
  const paths = ['/voices/alloy/001.mp3', '/models/movenet-lightning-v4/model.json',
    '/models/movenet-lightning-v4/group1-shard1of2.bin', '/models/movenet-lightning-v4/group1-shard2of2.bin']
  const load = (path: string) => page.evaluate(async url => {
    const response = await fetch(url, { cache: 'reload' })
    return response.ok ? (await response.arrayBuffer()).byteLength : 0
  }, path)
  const bytes = await Promise.all(paths.map(load))
  expect(bytes.every(n => n > 0)).toBe(true)
  await expect.poll(() => page.evaluate(async urls => {
    const hits = await Promise.all(urls.map(url => caches.match(url)))
    return hits.every(Boolean)
  }, paths)).toBe(true)
  await context.setOffline(true)
  expect(await Promise.all(paths.map(load))).toEqual(bytes)
})
