import { expect, test } from '@playwright/test';

/**
 * M17's screens, measured at 320, 390 and 1440 instead of looked at.
 *
 * The rule this serves: «لازم 320/390/1440 تعدّي بقياس (scrollWidth <= innerWidth)، مش بالعين». The health screens are
 * the ones where a mis-measurement costs most — the incident form is four fields and a text area, the coverage list is
 * a five-column table that has to become a card on a phone, and the record is a grid of text areas. Each of them was
 * green in the unit tests while a table could still have pushed the page sideways.
 *
 * It runs on the development preview (fixed fixtures, no backend), which is the only surface that can draw these
 * screens without a database and a session. `playwright.layout.config.ts` runs it at the three widths; the production
 * config ignores `*.layout.spec.ts` because the preview route does not exist in a shipped bundle.
 */
const SCREENS = [
  ['the incident register', '#/dev/preview/health-incidents'],
  ['the coverage alert', '#/dev/preview/health-coverage'],
  ['one member’s medical record', '#/dev/preview/member-health'],
] as const;

const measure = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const pageWidth = document.documentElement.scrollWidth;
    const viewportWidth = window.innerWidth;
    // Nothing inside a card may be drawn outside it: a value cut by the card's own edge is unreadable, and measuring
    // the page alone has missed exactly that before.
    const escaping = [...document.querySelectorAll('.hs-card')].flatMap((card) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll('*')]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.width === 0) return false;
          if (rect.right <= box.right + 1 && rect.left >= box.left - 1) return false;
          for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            const overflow = getComputedStyle(parent).overflowX;
            if (overflow === 'auto' || overflow === 'scroll') return false;
            if (parent === card) break;
          }
          return true;
        })
        .map((element) => `${(element.className || element.tagName).toString().split(' ')[0]}: ${(element.textContent ?? '').trim().slice(0, 24)}`);
    });
    const clipped = [...document.querySelectorAll('.hs-page *')]
      .filter((element) => {
        const node = element as HTMLElement;
        if (node.children.length > 0 || !(node.textContent ?? '').trim()) return false;
        if (/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(node.tagName)) return false;
        if (getComputedStyle(node).textOverflow === 'ellipsis') return false;
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          const overflow = getComputedStyle(parent).overflowX;
          if (overflow === 'auto' || overflow === 'scroll') return false;
        }
        return node.scrollWidth > node.clientWidth + 1;
      })
      .map((element) => `${(element.className || element.tagName).toString().split(' ')[0]}: ${(element.textContent ?? '').trim().slice(0, 24)}`);
    return { pageWidth, viewportWidth, escaping: escaping.slice(0, 6), clipped: clipped.slice(0, 6) };
  });

for (const [label, hash] of SCREENS) {
  test(`health: ${label} does not scroll sideways`, async ({ page }) => {
    await page.goto(hash);
    await page.locator('.hs-page').first().waitFor();
    const measured = await measure(page);
    expect(measured.pageWidth, `page ${measured.pageWidth} vs viewport ${measured.viewportWidth}`)
      .toBeLessThanOrEqual(measured.viewportWidth + 1);
    expect(measured.escaping).toEqual([]);
    expect(measured.clipped).toEqual([]);
  });
}
