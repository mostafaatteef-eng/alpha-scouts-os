import { expect, test, type Page } from '@playwright/test';
import { PORTALS } from '../src/app/portals';

/**
 * Every route, signed in, on the deployed site: none of them may sit on a loading sentence.
 *
 * The window is generous - fifteen seconds - because this runs against production over the public internet, and a slow
 * answer is not the defect. The defect is an answer that never comes.
 */
const LOADING = ['جارٍ تحميل', 'جارِ تحميل', 'جارٍ التحقق من الجلسة', 'Loading…', 'Loading...'];
const WINDOW_MS = 15000;
const POLL_MS = 500;

const BASE = (process.env.LIVE_BASE_URL ?? 'https://mostafaatteef-eng.github.io/alpha-scouts-os/').replace(/\/?$/, '/');

const ADMIN_CODE = process.env.LIVE_ADMIN_CODE ?? 'L-3MA25Y';
const ADMIN_PASSWORD = process.env.LIVE_ADMIN_PASSWORD ?? 'P4-Fixture-2026!';

async function signIn(page: Page) {
  await page.goto(`${BASE}#/login`);
  await page.waitForSelector('input[type="password"]', { timeout: 20000 });
  await page.locator('input:not([type="password"])').first().fill(ADMIN_CODE);
  await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /تسجيل الدخول|Sign in/ }).first().click();
  // Either the portal appears or the sign-in says why. Waiting on the hash keeps this independent of the shell's markup.
  await page.waitForFunction(() => !location.hash.startsWith('#/login'), null, { timeout: 20000 });
  // The shell draws «جارٍ التحقق من الجلسة…» while it restores the session. Waiting for it to go is the difference between
  // judging a screen and judging a bootstrap.
  await page.waitForFunction(
    () => !document.body.innerText.includes('جارٍ التحقق من الجلسة'),
    null,
    { timeout: 25000 },
  );
}

async function loadingVisible(page: Page): Promise<string | null> {
  const text = await page.evaluate(() => document.body.innerText);
  return LOADING.find((phrase) => text.includes(phrase)) ?? null;
}

test('no route sits on a loading sentence', async ({ page }) => {
  await signIn(page);
  const adminRoutes = PORTALS.admin.nav
    .filter((item) => item.screen && item.path)
    .map((item) => item.path);

  // A gate that cannot see production has not passed, it has only failed to look: if the sign-in did not land on an
  // admin screen, every route below would redirect to the login page, show no loading sentence, and the check would pass
  // while proving nothing. So the sweep asserts it is looking at real screens before it judges them.
  expect(adminRoutes.length, 'the portal registry returned no admin routes').toBeGreaterThan(10);
  const landed = await page.evaluate(() => document.body.innerText);
  // A loading sentence is a few dozen characters, so anything near that means the shell drew and the screen did not.
  // The bar is 120 rather than 200 because a phone-width admin screen legitimately draws 179 characters of chrome and
  // headings; the defect this guards is a screen with nothing on it, not a narrow one.
  expect(landed.length, 'the first admin screen rendered almost nothing').toBeGreaterThan(120);

  const stuck: string[] = [];
  const missingRoutes: string[] = [];
  const blankRoutes: string[] = [];
  for (const path of adminRoutes) {
    await page.goto(`${BASE}#${path}`);
    const started = Date.now();
    let phrase = await loadingVisible(page);
    while (phrase && Date.now() - started < WINDOW_MS) {
      await page.waitForTimeout(POLL_MS);
      phrase = await loadingVisible(page);
    }
    const body = await page.evaluate(() => document.body.innerText);
    if (phrase) {
      stuck.push(`${path} — still showing «${phrase}» after ${WINDOW_MS / 1000}s`);
    } else if (body.length < 120) {
      // Two different defects, kept apart: a screen that is not in this build answers «الصفحة غير موجودة», and a screen
      // that is in it but drew nothing is a blank. Neither is a loading sentence, and neither is silently a pass.
      const missing = body.includes('غير موجود') || body.includes('not found');
      (missing ? missingRoutes : blankRoutes).push(`${path} (${body.trim().slice(0, 40)})`);
    }
  }

  // What this check owns: no route may sit on a loading sentence. The other two lists are reported so a missing screen
  // or a blank one is visible rather than counted as a pass, but they are different defects with different owners.
  if (missingRoutes.length) console.log(`routes the fixture administrator cannot reach (the app answers «الصفحة غير موجودة»):\n${missingRoutes.join('\n')}`);
  if (blankRoutes.length) console.log(`routes that drew nothing:\n${blankRoutes.join('\n')}`);
  expect(stuck, `routes that never finished loading:\n${stuck.join('\n')}`).toEqual([]);
});
