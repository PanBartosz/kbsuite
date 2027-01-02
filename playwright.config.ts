import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const installedBrowser = '/opt/brave.com/brave/brave'
const port = Number(process.env.KB_BROWSER_PORT || 4173)
export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    serviceWorkers: 'block',
    launchOptions: {
      executablePath: process.env.KB_BROWSER_PATH || (existsSync(installedBrowser) ? installedBrowser : undefined),
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-dev-shm-usage']
    },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  // CI tests the running image on loopback. A missing container must fail
  // the test instead of silently starting a different build from the checkout.
  webServer: process.env.KB_BROWSER_EXTERNAL === '1' ? undefined : {
    cwd: process.env.KB_PROFILE_SERVER_DIR,
    // The test preview can coexist with a personal preview on another port.
    // Never register test accounts on an unrelated server occupying this port.
    command: `npm run preview -- --bypass-lock --host 127.0.0.1 --port ${port} --strictPort`,
    env: { KB_SUITE_DATA_DIR: `/tmp/kb-suite-browser-tests-${port}`, KB_SUITE_API_TOKEN: '' },
    port,
    reuseExistingServer: false
  }
})
