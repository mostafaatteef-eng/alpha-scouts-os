import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end configuration.
 *
 * Uses the system Chrome (`channel: 'chrome'`) rather than a downloaded
 * browser: the build environment already has Chrome 159, and downloading a
 * second copy costs time and disk for no benefit.
 */
export default defineConfig({
  testDir: './e2e',
  // The layout spec measures the shell's bars with an identity supplied by the development harness. The shipped
  // build has no account, so the identity element is never drawn there. It runs in the same CI step, right after
  // this one, through playwright.layout.config.ts (`npm run test:layout` chains both), at 320, 390 and 1440: this
  // ignore moves the check to where it can actually measure, it does not drop it.
  testIgnore: [/layout\.spec\.ts/, /production-smoke\.spec\.ts/],
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4174',
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // The identity assertion in `layout.spec.ts` reads `.as-account__id`, which the shell draws from a review account
  // that exists only in a development build (`Layout.tsx`: `import.meta.env.DEV`). Against the production bundle the
  // element is correctly absent, so that one test proves nothing here — it runs, 45/45, in `playwright.layout.config.ts`
  // against the harness that supplies the identity. Everything else in the file runs in both configurations.
  grepInvert: /the identity is readable or gone/,
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    // A plain static server serves the built dist without Vite's command lock,
    // which two concurrent preview runs can trip over.
    command: 'python3 -m http.server 4174 --directory dist',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
