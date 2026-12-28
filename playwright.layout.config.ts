import { defineConfig } from '@playwright/test';

/**
 * Layout checks on the application shell.
 *
 * The shell draws its header from a session and its menu from a server answer, so a production build with no backend
 * shows neither. These checks run against the development harness — the real `Layout`, the real screens, fixed
 * fixtures, an identity supplied in the URL — which is the only place the bars can be measured at 320 and 390 without
 * a database. They are separate from `playwright.config.ts`, which certifies the shipped build.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /(layout|responsive|a11y)\.spec\.ts/,
  // Outside the project: a run that writes into the tree puts its own screenshots where the dev server can pick them
  // up as source files, and a failed run then fails for the wrong reason.
  outputDir: '/tmp/pw-layout-results',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4175',
    // The system Chrome locally, the Chromium the workflow installs on a runner.
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'phone-320', use: { viewport: { width: 320, height: 568 } } },
    { name: 'phone-390', use: { viewport: { width: 390, height: 844 } } },
    { name: 'desktop-1440', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    // The first dev-server start on a cold CI runner optimises the dependency graph; 120s was not enough there.
    command: 'npx vite --host 127.0.0.1 --port 4175 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4175',
    reuseExistingServer: true,
    timeout: 300_000,
  },
});
