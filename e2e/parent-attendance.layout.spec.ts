import { expect, test, type Page } from '@playwright/test';

/**
 * The parent's attendance screen, measured rather than looked at.
 *
 * `scrollWidth === innerWidth` is not enough: a row whose cells overlap draws inside the viewport, scrolls nowhere, and
 * is unreadable — that is how a column overlap reached production once already. So every row is measured as a set of
 * rectangles and any two cells that intersect fail, at 320, 390 and 1440.
 *
 * The screen is opened on the development harness (`#/dev/parent-attendance`), which draws the real component over
 * fixed fixtures: the shipped build has no session, and a screen that cannot be looked at is a screen whose defects are
 * found by a parent instead of by us.
 */

const ACCOUNT = 'mostafa.atteef@gmail.com';

async function open(page: Page) {
  await page.goto(`#/dev/parent-attendance?account=${encodeURIComponent(ACCOUNT)}`);
  await page.locator('.pa-page').waitFor();
  await page.locator('.pa-child').first().waitFor();
  // The account arrives through the provider's asynchronous getAccount(); measuring before it lands reads a shell
  // without an identity, which is not the screen under test.
  await page.locator('.as-account').waitFor({ state: 'attached' });
}

/** Every pair of cells in a row, as rectangles, plus the page and the card they live in. */
const geometry = (page: Page) =>
  page.evaluate(() => {
    const rects = (selector: string) =>
      [...document.querySelectorAll(selector)].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      });

    const overlaps = (a: { right: number; x: number; bottom: number; y: number }, b: { right: number; x: number; bottom: number; y: number }) =>
      a.x < b.right - 0.5 && b.x < a.right - 0.5 && a.y < b.bottom - 0.5 && b.y < a.bottom - 0.5;

    const pairsInside = (selector: string) => {
      const boxes = rects(selector);
      const clashes: number[][] = [];
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          if (overlaps(boxes[i], boxes[j])) clashes.push([i, j]);
        }
      }
      return { count: boxes.length, clashes };
    };

    // A card is a boundary: nothing inside it may be drawn outside it.
    const escaping = [...document.querySelectorAll('.pa-child')].flatMap((card, index) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll('*')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return false;
          return r.left < box.left - 0.5 || r.right > box.right + 0.5;
        })
        .map((el) => `${index}:${(el as HTMLElement).className || el.tagName}`);
    });

    return {
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      facts: pairsInside('.pa-child:first-child .pa-fact'),
      headCells: pairsInside('.pa-child:first-child .pa-child__head > *'),
      meetings: pairsInside('.pa-meeting'),
      escaping,
    };
  });

test('the parent attendance screen fits, and no row cell overlaps another', async ({ page }) => {
  await open(page);
  const g = await geometry(page);

  expect(g.pageWidth, 'the page must not scroll sideways').toBeLessThanOrEqual(g.viewportWidth + 1);
  expect(g.facts.clashes, 'two fact cells overlap').toEqual([]);
  expect(g.headCells.clashes, 'the name and the rate overlap').toEqual([]);
  expect(g.meetings.clashes, 'two meeting cells overlap').toEqual([]);
  expect(g.escaping, 'content is drawn outside its card').toEqual([]);
  expect(g.facts.count).toBe(3);
});

test('opening a child keeps the meeting rows inside the card', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /شوف الاجتماعات|Show meetings/ }).nth(1).click();
  await page.locator('.pa-meeting').first().waitFor();
  const g = await geometry(page);
  expect(g.pageWidth).toBeLessThanOrEqual(g.viewportWidth + 1);
  expect(g.meetings.clashes).toEqual([]);
  expect(g.escaping).toEqual([]);
});

test('the unknown rate is drawn as a dash, not as a zero', async ({ page }) => {
  await open(page);
  // The third fixture child's unit has held no meeting: the screen must not tell a parent the child never attends.
  await expect(page.locator('.pa-rate.is-unknown')).toHaveText('—');
  await expect(page.locator('.pa-child').nth(2)).toContainText('مافيش اجتماعات لسه');
});
