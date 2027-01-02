import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ timezoneId: 'Europe/Warsaw' })

test('Builder and API publish identical YAML with the same profile, history and date', async ({ page }) => {
  const registered = await page.request.post('/api/auth/register', {
    data: { username: 'builder-' + randomUUID(), password: randomUUID() }
  })
  expect(registered.ok()).toBe(true)
  const key = await page.request.post('/api/api-tokens', { data: { name: 'builder' } })
  const headers = { authorization: 'Bearer ' + (await key.json()).token }
  const profile = {
    version: 1,
    since: '2026-03-01',
    progression: 'regular',
    singles: [12, 16, 20, 24],
    pairs: [16],
    equipment: ['band'],
    preferred: [],
    excluded: ['pull-up'],
    unavailableFormats: [],
    aliases: [],
    references: [],
    defaultKg: 16,
    minutes: 45,
    goal: 'mixed',
    scale: 'base',
    firstSide: 'right'
  }
  const saved = await page.request.put('/api/v1/wod-profile', {
    headers: { ...headers, 'If-None-Match': '*' },
    data: profile
  })
  expect(saved.ok()).toBe(true)
  const log = await page.request.post('/api/v1/completed-workouts', {
    headers,
    data: {
      started_at: Date.parse('2026-03-28T23:10:00Z'),
      title: 'Late practice',
      rpe: 9,
      sets: [{ set_label: 'Strict press', reps: 5, weight: 16 }]
    }
  })
  expect(log.status()).toBe(201)
  const day = '2026-03-30'
  const preview = await page.request.post('/api/v1/wod/preview', {
    headers,
    data: { day, time_zone: 'Europe/Warsaw' }
  })
  expect(preview.ok()).toBe(true)
  const { yaml_source } = await preview.json()
  await page.goto('/wod?day=' + day)
  await page.getByRole('button', { name: 'YAML', exact: true }).click()
  expect(await page.getByLabel('Workout YAML').inputValue()).toBe(yaml_source)
  const change = await page.request.patch('/api/v1/wod-profile', {
    headers: { ...headers, 'If-Match': saved.headers().etag },
    data: { minutes: 50 }
  })
  expect(change.ok()).toBe(true)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
  })
  await expect(page.getByText(/Training profile changed/)).toBeVisible()
  expect(await page.getByLabel('Workout YAML').inputValue()).toBe(yaml_source)
})

test('API preferences arrive on focus, preserve device keys and keep the live clock stable', async ({
  page
}) => {
  const registered = await page.request.post('/api/auth/register', {
    data: { username: 'sync-' + randomUUID(), password: randomUUID() }
  })
  expect(registered.ok()).toBe(true)
  const key = await page.request.post('/api/api-tokens', { data: { name: 'sync' } })
  expect(key.status()).toBe(201)
  const headers = { authorization: 'Bearer ' + (await key.json()).token }
  const preferences = async (layout: string) => {
    const current = await page.request.get('/api/v1/settings', { headers })
    const update = await page.request.patch('/api/v1/settings', {
      headers: { ...headers, 'If-Match': current.headers().etag },
      data: { settings: { timer: { bigPictureLayout: layout, audioEnabled: false } } }
    })
    expect(update.ok()).toBe(true)
  }
  await preferences('halves')
  const input = {
    day: '2027-01-03',
    time_zone: 'Europe/Warsaw',
    request: {
      minutes: 45,
      goal: 'mixed',
      focus: 'oalc',
      seed: 17,
      rack: { singles: [24], pairs: [24], equipment: ['band'] }
    }
  }
  const preview = await page.request.post('/api/v1/wod/preview', { headers, data: input })
  expect(preview.ok()).toBe(true)
  const { yaml_source, basis } = await preview.json()
  const plan = await page.request.post('/api/v1/planned-workouts', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { yaml_source, basis, planned_for: Date.parse('2027-01-03T11:00:00Z') }
  })
  expect(plan.status()).toBe(201)
  const { links } = await plan.json()
  await page.addInitScript(() => localStorage.setItem('gs_ai_timer_openai_key', 'test-only'))
  await page.goto(links.big_picture)
  const panel = page.locator('.timer-panel')
  const start = panel.getByRole('button', { name: 'Start', exact: true })
  const readLayout = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem('gs_ai_timer_settings_timer') ?? '{}').bigPictureLayout
    )
  const focus = () =>
    page.evaluate(() => {
      window.dispatchEvent(new Event('focus'))
    })
  await expect(start).toBeVisible()
  await expect.poll(readLayout).toBe('halves')
  await preferences('dial')
  await focus()
  await expect.poll(readLayout).toBe('dial')
  await start.click()
  const board = panel.locator('.bp-grid')
  await expect(board).toHaveAttribute('data-layout', 'dial')
  const gets: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/settings')) gets.push(req.url())
  })
  await preferences('score')
  await focus()
  await expect(board).toHaveAttribute('data-layout', 'dial')
  expect(await readLayout()).toBe('dial')
  expect(await page.evaluate(() => localStorage.getItem('gs_ai_timer_openai_key'))).toBe('test-only')
  expect(gets).toEqual([])
})
