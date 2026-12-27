import { expect, test, type Page } from '@playwright/test';

/**
 * M08 — the cancellation dialog, measured at 320, 390 and 1440.
 *
 * Three things are checked, and each of them is a defect this repository has already shipped once:
 *   1. the page does not scroll sideways (`scrollWidth <= innerWidth`);
 *   2. no two cells of the fact grid overlap, and no two action buttons overlap — a rectangle intersection check, because
 *      `scrollWidth == innerWidth` passes happily while two columns sit on top of each other;
 *   3. no cell's text is wider than its own box, which is how an Arabic amount or a long English label gets clipped.
 *
 * The harness is the development preview (`#/dev/preview/activity-cancel`), so the numbers on screen are the fixture's
 * and the run needs `npm run dev`, not `dist`.
 */

const WIDTHS = [320, 390, 1440] as const;

const rects = (page: Page, selector: string) =>
  page.$$eval(selector, (nodes) => nodes.map((n) => {
    const r = (n as HTMLElement).getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }));

const overlaps = (a: { left: number; top: number; right: number; bottom: number },
                  b: { left: number; top: number; right: number; bottom: number }) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

for (const width of WIDTHS) {
 for (const lang of ['ar', 'en'] as const) {
  test(`the cancellation dialog holds at ${width} (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`#/dev/preview/activity-cancel?lang=${lang}`);
    await page.waitForFunction((l) => document.documentElement.lang === l, lang);
    await page.locator('.atv-modal__panel').waitFor();

    // 1. no sideways scroll
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth, `page scrolls sideways at ${width}`).toBeLessThanOrEqual(overflow.innerWidth);

    // 2. no two fact cells, and no two action buttons, share a pixel
    const cells = await rects(page, '.atv-modal__facts > div');
    expect(cells.length, 'the fact grid has its four cells').toBe(4);
    for (let i = 0; i < cells.length; i += 1) {
      for (let j = i + 1; j < cells.length; j += 1) {
        expect(overlaps(cells[i], cells[j]), `fact cells ${i} and ${j} overlap at ${width}`).toBe(false);
      }
    }
    const buttons = await rects(page, '.atv-modal__actions > button');
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < buttons.length; i += 1) {
      for (let j = i + 1; j < buttons.length; j += 1) {
        expect(overlaps(buttons[i], buttons[j]), `action buttons ${i} and ${j} overlap at ${width}`).toBe(false);
      }
    }

    // 3. nothing is clipped inside its own box
    const clipped = await page.$$eval('.atv-modal__facts dd, .atv-modal__actions > button, .atv-modal__title',
      (nodes) => nodes
        .filter((n) => (n as HTMLElement).scrollWidth > (n as HTMLElement).clientWidth + 1)
        .map((n) => (n as HTMLElement).className + ':' + (n as HTMLElement).textContent));
    expect(clipped, `clipped text at ${width}: ${clipped.join(' | ')}`).toEqual([]);

    await page.screenshot({ path: `/downloads/m08-cancel-${width}-${lang}.png`, fullPage: true });
  });
 }
}
