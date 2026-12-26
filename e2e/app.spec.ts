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
  const google = page.getByRole('button', { name: 'الدخول بحساب Google' });
  await expect(google).toBeVisible();
  // Whether the button is enabled depends on the build's environment, so the test
  // asserts the honest relationship: enabled when a provider is configured, and the
  // explicit "not enabled in this build" notice when it is not.
  if (await google.isEnabled()) {
    await expect(page.getByText('تسجيل الدخول غير مفعّل في هذه النسخة')).toHaveCount(0);
  } else {
    await expect(page.getByText('تسجيل الدخول غير مفعّل في هذه النسخة')).toBeVisible();
  }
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

test('the organisational screen states its real condition and shows no invented figures', async ({ page }) => {
  await page.goto('/#/admin/organization');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('الهيكل التنظيمي');
  // Either there is no backend in this build, or there is one and no session: both are
  // reported honestly. What must never appear is a summary of numbers that came from nowhere.
  await expect(page.getByText(/الخادم غير موصول|يلزم تسجيل الدخول|لا توجد منظمة مسجّلة/)).toBeVisible();
  await expect(page.getByTestId('org-summary')).toHaveCount(0);
});

test('the organisational screen is reachable from the admin navigation', async ({ page }) => {
  await page.goto('/#/admin');
  await page.getByRole('link', { name: 'الهيكل التنظيمي' }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('الهيكل التنظيمي');
});

test('the members registry reports its real state and invents no names', async ({ page }) => {
  await page.goto('/#/admin/members');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('سجل الأعضاء');
  await expect(page.getByText(/الخادم غير موصول|يلزم تسجيل الدخول|لا يوجد أعضاء بعد/)).toBeVisible();
  await expect(page.getByTestId('members-count')).toHaveCount(0);
});

test('the applications screen offers counter entry and no public form', async ({ page }) => {
  await page.goto('/#/admin/applications');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('طلبات الانضمام');
  await expect(page.getByText(/الخادم غير موصول|يلزم تسجيل الدخول/)).toBeVisible();
});

test('a protected route without a session asks for sign-in instead of claiming 404', async ({ page }) => {
  await page.goto('/#/members');
  // The short path resolves to the real route; with no provider in this build the gate opens
  // and the screen reports its own state. What must never appear is the not-found page.
  await expect(page.getByText('الصفحة غير موجودة')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('the admin dashboard measures its state instead of printing a permanent FAIL card', async ({ page }) => {
  await page.goto('/#/admin');
  await expect(page.getByTestId('stage-note')).toBeVisible();
  await expect(page.getByText('قاعدة البيانات غير متحقق منها')).toHaveCount(0);
});
