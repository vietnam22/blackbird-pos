import { defineConfig, devices } from '@playwright/test'

// Browser tests: `npm run test:e2e` (add `-- --headed` to watch them).
// They run their own server (port 3199) on a throwaway data folder and their own Vite
// (port 5199), so they never touch server/data or a running shop server.
export const TEST_DATA_DIR = 'tests/e2e/.data'

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  fullyParallel: false,
  timeout: 30_000,
  globalTimeout: 5 * 60_000, // never let a stuck run hang for minutes
  expect: { timeout: 5_000 },
  reporter: [['list']],
  globalSetup: './tests/e2e/global-setup.js',
  use: {
    baseURL: 'http://localhost:5199',
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    {
      command: 'node server/index.js',
      port: 3199,
      env: { PORT: '3199', POS_DATA_DIR: TEST_DATA_DIR, DISABLE_EMAIL: '1' },
      reuseExistingServer: false,
    },
    {
      command: 'npx vite --port 5199 --strictPort',
      port: 5199,
      env: { VITE_API_URL: 'http://localhost:3199/api' },
      reuseExistingServer: false,
    },
  ],
})
