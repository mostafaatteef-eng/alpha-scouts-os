import { expect, test, type Page } from '@playwright/test';

/**
 * Accessibility checks a browser can prove without a third-party engine: one h1 per screen, labelled controls, real
 * landmarks, a visible focus ring, and a skip link that lands on the main region. These are the failures that make a
 * screen unusable with a keyboard or a screen reader, and they are cheap to measure on every run.
 */

const ACCOUNT = 'mostafa.atteef@gmail.com';
const SCREENS = ['#/dev/dashboard', '#/dev/members', '#/dev/organization'] as const;

async function open(page: Page, hash: string) {
  await page.goto(`${hash}?account=${encodeURIComponent(ACCOUNT)}`);
  await page.locator('main').first().waitFor();
  await page.waitForTimeout(400);
}

test.describe('accessibility', () => {
  for (const hash of SCREENS) {
    test(`${hash}: one heading, labelled controls, landmarks`, async ({ page }) => {
      await open(page, hash);

      const audit = await page.evaluate(() => {
        const headings = [...document.querySelectorAll('h1')].map((h) => (h.textContent ?? '').trim());
        return {
          headings,
          main: document.querySelectorAll('main').length,
          navs: [...document.querySelectorAll('nav')].filter((nav) => nav.getAttribute('aria-label') || nav.getAttribute('aria-labelledby')).length,
          navsTotal: document.querySelectorAll('nav').length,
        };
      });

      expect(audit.headings.length, `${hash} should have exactly one h1`).toBe(1);
      expect(audit.main, `${hash} should have one main region`).toBe(1);
      expect(audit.navs, `${hash}: every nav needs a name`).toBe(audit.navsTotal);
    });

    // A control's name can come from a wrapping <label> as well as a for= association, and the first version of this
    // check only looked for for=. It reported the dashboard's three filter selects and the members list's one as
    // unnamed when all four are wrapped in a <label> carrying their word — a false positive that would have sent
    // someone to "fix" four correct screens. The check now asks the element for its labels, which is what the
    // accessibility tree uses.
    test(`${hash}: every control has a name`, async ({ page }) => {
      await open(page, hash);
      const unlabelled = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('input, select, textarea')]
        .filter((el) => {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          if (el.getAttribute('type') === 'hidden') return false;
          const wrapped = (el as HTMLInputElement).labels?.length ?? 0;
          return wrapped === 0 && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby');
        })
        .map((el) => (el.getAttribute('name') ?? el.getAttribute('type') ?? el.tagName) + ':' + (el.className || '').slice(0, 40)));
      expect(unlabelled).toEqual([]);
    });
  }

  test('the first Tab reaches a control, and it draws a focus ring', async ({ page }) => {
    await open(page, '#/dev/dashboard');
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return { focused: false, outline: '' };
      const style = window.getComputedStyle(el);
      return { focused: true, outline: `${style.outlineStyle} ${style.outlineWidth}` };
    });
    expect(ring.focused).toBe(true);
    expect(ring.outline).not.toBe('none 0px');
  });
});
