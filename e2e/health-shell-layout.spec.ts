import { expect, test, type Page } from '@playwright/test';

/**
 * The health screens **inside the real shell**, at 320, 390 and 1440.
 *
 * `health-layout.spec.ts` measures the screens on the preview surface, which has no header and no phone bar. This one
 * opens the same screens inside `Layout` through the development harness (`#/dev/health…?account=…`), so the two things
 * the owner named are measured with the screen: the header stays one row, and the phone's bar does not cut its last
 * destination. The identity comes from the harness, because a shipped build has no account.
 */
const ACCOUNT = 'mostafa.atteef@gmail.com';

const SCREENS = [
  ['the incident register', '#/dev/health'],
  ['the coverage alert', '#/dev/health-coverage'],
  ['one member’s medical record', '#/dev/health-record'],
] as const;

async function open(page: Page, hash: string) {
  await page.goto(`${hash}?account=${encodeURIComponent(ACCOUNT)}`);
  await page.locator('.as-topbar').waitFor();
  await page.locator('.as-account').waitFor({ state: 'attached' });
  await page.locator('.hs-page').first().waitFor();
}

const measure = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.as-topbar') as HTMLElement;
    const children = [...bar.children]
      .filter((element) => (element as HTMLElement).getBoundingClientRect().width > 0)
      .map((element) => element.getBoundingClientRect());
    const centres = children.map((rect) => Math.round(rect.top + rect.height / 2));
    const mobile = document.querySelector('.as-mobilebar') as HTMLElement | null;
    const links = mobile ? [...mobile.querySelectorAll('a')].map((anchor) => ({
      text: (anchor.textContent ?? '').trim(),
      clipped: anchor.scrollWidth > anchor.clientWidth + 1,
    })) : [];
    return {
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      rowSpread: children.length > 1 ? Math.max(...centres) - Math.min(...centres) : 0,
      clippedBarLabels: links.filter((link) => link.clipped).map((link) => link.text),
      mobileBarCut: mobile ? mobile.scrollWidth > mobile.clientWidth + 1 : false,
    };
  });

for (const [label, hash] of SCREENS) {
  test(`health in the shell: ${label}`, async ({ page }) => {
    await open(page, hash);
    const measured = await measure(page);
    expect(measured.pageWidth, `page ${measured.pageWidth} vs viewport ${measured.viewportWidth}`)
      .toBeLessThanOrEqual(measured.viewportWidth + 1);
    // One row: every child of the header sits on the same vertical centre.
    expect(measured.rowSpread, 'header wrapped onto a second row').toBeLessThanOrEqual(2);
    expect(measured.clippedBarLabels).toEqual([]);
    expect(measured.mobileBarCut, 'the phone bar scrolls, so a destination is off the edge').toBe(false);
  });
}
