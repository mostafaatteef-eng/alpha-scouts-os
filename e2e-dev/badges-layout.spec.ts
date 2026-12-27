import { expect, test, type Page } from '@playwright/test';

/**
 * The badge screen, measured instead of looked at.
 *
 * `scrollWidth === innerWidth` is not enough, and this file exists because of what that check let through elsewhere: a
 * column that overlapped its neighbour passed every width assertion, and the owner found it in a screenshot. So the
 * checks below compare the rectangles of the cells inside one row, and of the buttons inside one action bar, and fail
 * on any intersection that is not a shared edge.
 *
 * The screen is the widest thing in the product: 89 badges in a stage, a row per badge with a chip, a date, a due day
 * and up to four buttons, and an approval queue whose row has four cells. It runs at 320, 390 and 1440 from the
 * development harness, which is the only place a screen with fixtures can be opened without a backend.
 */

const SCREENS = [
  ['badges-320', 320, 568],
  ['badges-390', 390, 844],
  ['badges-1440', 1440, 900],
] as const;

async function open(page: Page) {
  await page.goto('#/dev/preview/badges');
  await page.locator('.bd-badge').first().waitFor();
}

/** Rectangles of the given selector's children, and every pair that overlaps by more than a shared edge. */
const overlaps = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const host = document.querySelector(sel) as HTMLElement | null;
    if (!host) return { found: false, pairs: [] as string[] };
    const cells = [...host.children]
      .map((el) => ({ label: (el.textContent ?? '').trim().slice(0, 24), rect: el.getBoundingClientRect() }))
      .filter((cell) => cell.rect.width > 0 && cell.rect.height > 0);
    const pairs: string[] = [];
    for (let i = 0; i < cells.length; i += 1) {
      for (let j = i + 1; j < cells.length; j += 1) {
        const a = cells[i].rect;
        const b = cells[j].rect;
        const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        // A shared edge (width or height of zero) is not an overlap; anything more than a pixel in both is.
        if (width > 1 && height > 1) pairs.push(`${cells[i].label} × ${cells[j].label} (${Math.round(width)}×${Math.round(height)})`);
      }
    }
    return { found: true, pairs };
  }, selector);

const sideways = (page: Page) =>
  page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScroll: document.body.scrollWidth,
  }));

for (const [name, width, height] of SCREENS) {
  test(`the badge screen at ${width}: nothing overlaps and nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);

    const measure = await sideways(page);
    expect(measure.scrollWidth, JSON.stringify(measure)).toBeLessThanOrEqual(measure.innerWidth + 1);
    expect(measure.bodyScroll, JSON.stringify(measure)).toBeLessThanOrEqual(measure.innerWidth + 1);

    // The ledger: the counts, one badge row's head, and the row's action bar.
    const counts = await overlaps(page, '.bd-counts');
    expect(counts.found).toBe(true);
    expect(counts.pairs).toEqual([]);

    const actions = await overlaps(page, '.bd-badge__actions');
    expect(actions.found).toBe(true);
    expect(actions.pairs).toEqual([]);

    const head = await overlaps(page, '.bd-badge__head');
    expect(head.pairs).toEqual([]);

    await page.screenshot({ path: `/downloads/m06-${name}-ledger.png`, fullPage: true });

    // The queue: one row, four cells, and two buttons.
    await page.getByRole('tab', { name: /طابور الاعتماد/ }).click();
    await page.locator('.bd-qrow').first().waitFor();
    const queueRow = await overlaps(page, '.bd-qrow');
    expect(queueRow.found).toBe(true);
    expect(queueRow.pairs).toEqual([]);
    const queueButtons = await overlaps(page, '.bd-qrow__do');
    expect(queueButtons.pairs).toEqual([]);
    const afterQueue = await sideways(page);
    expect(afterQueue.scrollWidth, JSON.stringify(afterQueue)).toBeLessThanOrEqual(afterQueue.innerWidth + 1);

    await page.screenshot({ path: `/downloads/m06-${name}-queue.png`, fullPage: true });
  });
}
