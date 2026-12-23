import { defineConfig, devices } from '@playwright/test';

/**
 * NEXUS Playwright config. Run from /frontend:
 *   npx playwright test -c tests/e2e/playwright.config.ts
 * Env: NEXUS_WEB_URL (default http://localhost:5173), NEXUS_API_URL (default http://localhost:8000)
 */
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['junit', { outputFile: 'playwright-report/junit.xml' }]]
    : [['list']],
  use: {
    baseURL: process.env.NEXUS_WEB_URL || 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@responsive/ },
  ],
});
