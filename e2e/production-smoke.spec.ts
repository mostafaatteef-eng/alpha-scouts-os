import { expect, test } from '@playwright/test';

/**
 * Runs after GitHub Pages deployment against the actual published production bundle.
 * These checks use fresh anonymous browser contexts and deliberately perform no sign-in,
 * form submission, database write, or mutation.
 */

const PROTECTED_ROUTES = [
  '/admin',
  '/admin/members',
  '/leader/attendance',
  '/member/profile',
  '/parent/fees',
] as const;

test('the published landing page and sign-in screen load with the expected Arabic layout', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('مجموعات ألفا الكشفية والإرشادية');

  const dimensions = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(dimensions.documentWidth, 'the published page should not scroll horizontally').toBeLessThanOrEqual(
    dimensions.viewportWidth + 1,
  );

  await page.goto('./#/login');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  await expect(page.getByLabel('رقم العضوية')).toBeVisible();
  await expect(page.getByLabel('كلمة المرور')).toBeVisible();
  // Signing in is not the only way out: the public page is one link away.
  await expect(page.getByTestId('back-home')).toBeVisible();
});

test('anonymous visitors are stopped at the session gate on every protected portal', async ({ page }) => {
  for (const route of PROTECTED_ROUTES) {
    await page.goto(`./#${route}`);
    const gate = page.getByTestId('sign-in-required');
    await expect(gate, `anonymous access to ${route} must show the sign-in gate`).toBeVisible({
      timeout: 30_000,
    });
    // Two ways out of the gate now: the way in, and the way home. Each must be there.
    await expect(gate.getByTestId('gate-back-home')).toBeVisible();
    await expect(gate.getByRole('link', { name: 'تسجيل الدخول' })).toBeVisible();
    // The shell is the session's, not the visitor's. This is the guard for the regression that came back once
    // already: a gate card drawn inside the administration menu. If the menu is on the page, this fails here
    // rather than on his screen.
    await expect(page.getByText('الإدارة والتنفيذيون')).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
  }
});
