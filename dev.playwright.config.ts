import { defineConfig, devices } from '@playwright/test';

/**
 * Measuring a screen that only exists in a development build.
 *
 * `playwright.config.ts` serves the built `dist`, and the development preview routes are registered only under
 * `import.meta.env.DEV` — so no suite that runs against `dist` can ever see a preview screen. This config serves the app
 * with Vite and measures the screens that live there. Its specs are in `e2e-dev/`, outside the main config's `testDir`,
 * so the production-bundle suites never pick up a spec that needs a dev server.
 *
 * Run: npx playwright test -c dev.playwright.config.ts
 */
export default defineConfig({
  testDir: './e2e-dev',
  testMatch: /(m08-activity-cancel|badges-layout|permissions\.layout)\.spec\.ts/,
  fullyParallel: false,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4182' },
  webServer: {
    command: 'npx vite --port 4182 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4182',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: 'w320', use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 900 } } },
    { name: 'w390', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 900 } } },
    { name: 'w1440', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
});
