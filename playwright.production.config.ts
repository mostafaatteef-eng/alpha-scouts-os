import { defineConfig, devices } from '@playwright/test';

/**
 * Smoke tests against the public GitHub Pages URL after the deploy job succeeds.
 * No local web server or production credentials are used in this job.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /production-smoke\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: true,
  retries: 1,
  timeout: 90_000,
  reporter: [['list'], ['html', { outputFolder: '/tmp/asos-production-smoke-report', open: 'never' }]],
  outputDir: '/tmp/asos-production-smoke-results',
  use: {
    baseURL: process.env.ASOS_PRODUCTION_URL ?? 'https://mostafaatteef-eng.github.io/alpha-scouts-os/',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    navigationTimeout: 30_000,
  },
  projects: [
    { name: 'production-desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'production-mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
  ],
});
