import { expect, test } from '@playwright/test';

/**
 * Critical journeys that can be verified without a completed sign-in.
 * Sign-in, cross-unit isolation and the safeguarding boundary are NOT covered
 * here: they need a live database and a real session, and they are covered by
 * the database-level suite (69 checks) until the remote project is migrated.
 */

test('the login screen is Arabic, RTL, and offers Google', async ({ page }) => {
  await page.goto('/#/login');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  await expect(page.getByLabel('رقم العضوية')).toBeVisible();
  await expect(page.getByLabel('كلمة المرور')).toBeVisible();
  await expect(page.getByRole('button', { name: 'الدخول بحساب Google' })).toBeEnabled();
});

test('an empty sign-in attempt is refused by validation, not by the network', async ({ page }) => {
  await page.goto('/#/login');
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await expect(page.getByText('أدخل رقم العضوية')).toBeVisible();
  await expect(page.getByText('كلمة المرور ٨ أحرف على الأقل')).toBeVisible();
});

for (const [route, heading] of [
  ['/#/admin', 'الإدارة والتنفيذيون'],
  ['/#/leader', 'بوابة القائد'],
  ['/#/member', 'بوابة العضو'],
  ['/#/parent', 'بوابة الوالدين'],
] as const) {
  test(`the ${route} portal renders its own heading and navigation`, async ({ page }) => {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(page.getByRole('navigation')).toBeVisible();
    await expect(page.getByText('لم يتم توصيل الخادم بعد')).toBeVisible();
  });
}

test('an unknown route renders the not-found page', async ({ page }) => {
  await page.goto('/#/does-not-exist');
  await expect(page.getByText('الصفحة غير موجودة')).toBeVisible();
});

test('the language switch flips direction and the theme switch applies dark mode', async ({ page }) => {
  await page.goto('/#/admin');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
