import { defineConfig } from '@playwright/test';

/**
 * The check that looks at the deployed site the way a person does.
 *
 * Two screens sat on «جارٍ تحميل السجل…» for the owner while every gate was green: the unit suite renders components with
 * a stub repository, and a stub never hangs. This configuration runs against the published site, signs in with the
 * fixture administrator, walks every route in the portal registry, and fails any route that is still showing a loading
 * sentence after a bounded wait. A screen that waits forever tells the reader their data is still coming; it is worse
 * than one that says «مفيش».
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /live-loading\.spec\.ts/,
  outputDir: '/tmp/pw-live-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.LIVE_BASE_URL ?? 'https://mostafaatteef-eng.github.io/alpha-scouts-os/',
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'live-desktop', use: { viewport: { width: 1440, height: 900 } } }],
});
