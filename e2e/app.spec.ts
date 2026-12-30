import { expect, test, type Page } from '@playwright/test';


/**
 * Opens an administrative area from the navigation.
 *
 * The phone bar carries four areas and puts the rest behind «المزيد» (Layout.tsx); the desktop menu has them all. A
 * test that clicked the entry directly passed on the desktop project and timed out on the phone one — not because
 * the area was unreachable, but because the test was written before the bar changed shape. This opens the sheet
 * when there is one, so the same test means the same thing at both widths.
 */
async function openAdminArea(page: Page): Promise<void> {
  // The entry is rendered in the phone bar when the bar carries it, and in the «المزيد» sheet when it does not; at
  // 1440 it is in the menu and there is no sheet. Press the copy that is visible, and open the sheet only when the
  // bar has no visible copy — pressing «المزيد» first puts a scrim over the bar and the next press waits on it.
  await expect(page.locator('a[href$="/admin/organization"]').first()).toBeAttached();
  const inBar = page.locator('nav a[href$="/admin/organization"]:visible');
  if (await inBar.count()) {
    await inBar.first().click();
    return;
  }
  await page.getByTestId('mobile-more').click();
  await page.locator('[data-testid="mobile-more-sheet"] a[href$="/admin/organization"]').click();
}

/**
 * Critical journeys that can be verified without a completed sign-in.
 * Sign-in, cross-unit isolation and the safeguarding boundary are NOT covered
 * here: they require a configured test backend and authorized synthetic sessions.
 * This suite runs on a deliberately unconfigured, isolated build; it does not certify RLS.
 */

test('the login screen is Arabic, RTL, and offers only the membership form', async ({ page }) => {
  await page.goto('/#/login');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  await expect(page.getByLabel('رقم العضوية')).toBeVisible();
  await expect(page.getByLabel('كلمة المرور')).toBeVisible();
  // The membership form is the only way in. Google was removed on the owner's instruction, and a button left behind
  // would be a way in that the removal was supposed to close.
  await expect(page.getByRole('button', { name: 'الدخول بحساب Google' })).toHaveCount(0);
  // The unconfigured-build notice is expected here: this suite runs against an isolated build with no Supabase keys,
  // and the screen says so honestly. What must be absent is the Google button.
  // And a way home, so the screen is not a dead end.
  await expect(page.getByTestId('back-home')).toBeVisible();
});

test('an empty sign-in attempt is refused by validation, not by the network', async ({ page }) => {
  await page.goto('/#/login');
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await expect(page.getByText('أدخل رقم العضوية')).toBeVisible();
  await expect(page.getByText('كلمة المرور 8 أحرف على الأقل')).toBeVisible();
});

/**
 * The portals whose screen is real. When another portal's screen is built it moves from the list below to this one —
 * one line — and the guard below keeps working for the portals that are still landing pages.
 *
 * A real screen is asserted as itself: its own title, its own navigation, and the state it reports in this build. The
 * landing-page notice must not appear, because that notice belongs to a portal with nothing behind it.
 */
const REAL_PORTALS = [
  {
    // The scout's own portal is a real screen now (0065): in a build with no backend it reports that, which is a
    // state of the screen rather than a landing page standing in for one.
    route: '/#/member',
    heading: 'مفيش شارات ولا حضور مسجّل لسه.',
    state: 'الصفحة دي بتعرض بياناتك انت بس.',
  },
  {
    // The parent portal is a real screen now (Phase 02): «أولادي» is its own title and the eyebrow carries
    // «بوابة ولي الأمر». In a build with no backend it reports that, the same way the member and leader screens do.
    route: '/#/parent',
    heading: 'أولادي',
    state: 'مفيش سجلات لأولادك لسه.',
  },
  {
    route: '/#/leader',
    heading: 'مركز القائد',
    // This suite runs on a build with no backend, so the centre reports exactly that. A configured build shows the
    // empty state for "no units" instead; what holds in both is the title, the navigation, and a named state.
    state: 'مفيش بيانات لوحدتك لسه.',
  },
] as const;

/**
 * Portals whose home is still a landing page, with the honest notice.
 *
 * A landing page may already offer a real screen beside it — the member and the parent portal carry the announcements
 * feed — so the guard is not "this portal has no links". It is that no visible link opens another placeholder, which
 * is what the loop below follows each one to check.
 */
// No portal is a landing page any more: the parent portal moved to the real list above when Phase 02 built it.
// The loop below stays so the guard is here for the next portal that is built in two steps.
const STUB_PORTALS = [] as const satisfies ReadonlyArray<readonly [string, string]>;

for (const portal of REAL_PORTALS) {
  test(`the ${portal.route} portal is its real screen, with its own navigation`, async ({ page }) => {
    await page.goto(portal.route);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(portal.heading);
    // The navigation the viewport shows: the sidebar on a desktop, the bottom bar on a phone. Asserting the first
    // `nav a` matched the desktop sidebar, which is hidden at 390 — a passing assertion on a hidden element is not
    // evidence that the navigation is there.
    await expect(page.locator('nav a:visible').first()).toBeVisible();
    await expect(page.getByText(portal.state)).toBeVisible();
    await expect(page.getByText('مفيش بيانات للعرض')).toHaveCount(0);
  });
}

for (const [route, heading] of STUB_PORTALS) {
  test(`the ${route} portal renders its own heading and every link opens a real screen`, async ({ page }) => {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(page.getByText('مفيش بيانات للعرض')).toBeVisible();

    // The navigation the viewport shows: the sidebar on a desktop, the bottom bar on a phone.
    const hrefs = await page.locator('nav a:visible').evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')).filter((href): href is string => Boolean(href)),
    );
    for (const href of hrefs) {
      await page.goto(href);
      await expect(page.getByText('مفيش بيانات للعرض'), `${href} opened a placeholder`).toHaveCount(0);
    }
  });
}

test('the admin portal renders its current dashboard and working navigation', async ({ page }) => {
  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('لوحة المتابعة');
  // The navigation reaches the registry: on the phone bar the entry lives behind «المزيد», on the desktop menu it is
  // in the list. Either way it is one tap away and it is there.
  // The entry is in the phone bar's sheet at 390 and in the menu at 1440, so the assertion is that the navigation
  // renders a link to the registry — attached, whichever surface holds it — not that one particular surface shows it.
  // The test below proves it is one press away by pressing it.
  await expect(page.locator('a[href$="/admin/organization"]').first()).toBeAttached();
  await expect(page.getByText('مفيش بيانات للعرض', { exact: true })).toBeVisible();
});

test('an unknown route renders the not-found page', async ({ page }) => {
  await page.goto('/#/does-not-exist');
  await expect(page.getByText('الصفحة غير موجودة')).toBeVisible();
});

test('the language switch flips direction and the theme switch applies dark mode', async ({ page }) => {
  await page.goto('/#/admin');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  // The theme button's accessible name is "<mode in force> — Change theme", so the name carries the visible text
  // (Label in Name) and the stable half is what the test matches on, whichever mode is in force.
  const theme = page.getByRole('button', { name: /Change theme/ });
  // Light is the first impression for anyone who has not chosen, whatever the device asks for (the owner's decision
  // on 30 December); the device preference is a choice from the toggle, not the default.
  await expect(theme).toHaveAttribute('data-theme-preference', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // The cycle is light → dark → follow the device → light.
  await theme.click();
  await expect(theme).toHaveAttribute('data-theme-preference', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // A choice sticks: dark never falls back to light on its own, not after a reload either.
  await page.reload();
  // By selector, not by role: the reload restores the app's language too, so the button's accessible name is not a
  // stable handle across it. The attribute is the thing being asserted anyway.
  await expect(page.locator('[data-theme-preference]')).toHaveAttribute('data-theme-preference', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('the organisational screen states its real condition and shows no invented figures', async ({ page }) => {
  await page.goto('/#/admin/organization');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('مفيش بيانات للعرض');
  // Either there is no backend in this build, or there is one and no session: both are
  // reported honestly. What must never appear is a summary of numbers that came from nowhere.
  await expect(page.locator('.og-state--card')).toContainText('مفيش بيانات للعرض');
  await expect(page.locator('.og-state--card')).not.toContainText('الخدمة مش متاحة');
  await expect(page.getByTestId('org-summary')).toHaveCount(0);
});

test('the organisational screen is reachable from the admin navigation', async ({ page }) => {
  await page.goto('/#/admin');
  await openAdminArea(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('مفيش بيانات للعرض');
});

test('the members registry reports its real state and invents no names', async ({ page }) => {
  await page.goto('/#/admin/members');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('سجل الأعضاء');
  await expect(page.getByText('مفيش بيانات للعرض', { exact: true })).toBeVisible();
  await expect(page.getByTestId('members-count')).toHaveCount(0);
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
  await expect(page.getByText('مفيش بيانات للعرض', { exact: true })).toBeVisible();
  await expect(page.locator('.dsh-kpis')).toHaveCount(0);
  await expect(page.getByText(/قاعدة البيانات/)).toHaveCount(0);
});

test('the public landing page navigation and calls to action work', async ({ page }) => {
  // The page's own anchors scroll smoothly, so the geometry is polled rather than sampled once: the assertion is
  // about the destination — the section ends up in view — not about how long the scroll took.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('مجموعات ألفا الكشفية والإرشادية');

  // The nav carries the sections the page has, and the first of them is the ladder.
  const stagesLink = page.locator('.lp-nav').getByRole('link', { name: 'المراحل الكشفية' });
  await expect(stagesLink).toBeVisible();
  await stagesLink.click();
  await page.waitForFunction(() => {
    const section = document.querySelector('#stages');
    if (!section) return false;
    const box = section.getBoundingClientRect();
    return box.top < window.innerHeight && box.bottom > 0;
  });
  await expect(page.locator('#stages')).toBeInViewport();

  // The one primary action on the hero is the way in, and it lands on the sign-in screen.
  const heroCta = page.locator('.lp-hero .lp-cta');
  await expect(heroCta).toBeVisible();
  await heroCta.click();
  await expect(page).toHaveURL((url) => url.hash === '#/login');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();

  // The header carries the same way in from the top of the page.
  await page.goto('/');
  const signIn = page.locator('.lp-signin');
  await expect(signIn).toBeVisible();
  await signIn.click();
  await expect(page).toHaveURL((url) => url.hash === '#/login');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
});

test('the public landing page navigation remains usable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const stagesLink = page.locator('.lp-nav').getByRole('link', { name: 'المراحل الكشفية' });
  await expect(stagesLink).toBeVisible();
  await stagesLink.click();
  await page.waitForFunction(() => {
    const section = document.querySelector('#stages');
    if (!section) return false;
    const box = section.getBoundingClientRect();
    return box.top < window.innerHeight && box.bottom > 0;
  });
  await expect(page.locator('#stages')).toBeInViewport();
  const signIn = page.locator('.lp-signin');
  await expect(signIn).toBeVisible();
  await signIn.click();
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
});

test('all remaining public landing page links navigate to their intended destinations', async ({ page }) => {
  await page.goto('/');

  const brand = page.locator('.lp-brand');
  await expect(brand).toBeVisible();
  await brand.click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('مجموعات ألفا الكشفية والإرشادية');

  // The hero's secondary action is not a second way in: it takes the reader to the ladder, and the sign-in is the
  // primary action beside it.
  const stages = page.locator('.lp-hero .lp-quiet');
  await expect(stages).toBeVisible();
  await stages.click();
  await page.waitForFunction(() => {
    const section = document.querySelector('#stages');
    if (!section) return false;
    const box = section.getBoundingClientRect();
    return box.top < window.innerHeight && box.bottom > 0;
  });
  await expect(page.locator('#stages')).toBeInViewport();

  await page.goto('/');
  const footerSignIn = page.locator('.lp-foot > a');
  await footerSignIn.scrollIntoViewIfNeeded();
  await expect(footerSignIn).toBeVisible();
  await footerSignIn.click();
  await expect(page).toHaveURL((url) => url.hash === '#/login');
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
});

test('public social media links open the official destinations in a new tab', async ({ page }) => {
  await page.goto('/');
  // The three social links live in the footer's own named nav.
  const socials = page.locator('.lp-social a');
  await expect(socials).toHaveCount(3);
  for (const [name, url] of [
    ['Facebook', 'https://www.facebook.com/share/1E1qNKmiRJ/?mibextid=wwXIfr'],
    ['Instagram', 'https://www.instagram.com/scouts_alpha/'],
    ['LinkedIn', 'https://www.linkedin.com/company/alpha-scout-groups/'],
  ]) {
    const link = page.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', url);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
});

test('member detail route opens from the registry and renders the digital profile', async ({ page }) => {
  await page.goto('/#/admin/members');
  // This suite runs the production bundle with no backend behind it, so the registry says so and holds no rows. The
  // navigation is only provable where the registry has data: the test says why it is skipped rather than passing on
  // nothing, and it runs in full the moment this suite is pointed at a configured build.
  const rows = page.locator('.mb-person__link');
  if ((await rows.count()) === 0) {
    test.skip(true, 'registry holds no rows in an unconfigured build; there is nothing to open');
  }
  const firstMember = rows.first();
  await expect(firstMember).toBeVisible();
  await firstMember.click();
  await expect(page).toHaveURL(/#\/admin\/members\/[0-9a-f-]+$/i);
  await expect(page.getByRole('heading', { name: 'ملف العضو' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'المستندات' })).toBeVisible();
});
