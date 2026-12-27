import { expect, test, type Page } from '@playwright/test';

/**
 * The promotion panel, measured at 320, 390 and 1440.
 *
 * Two defects made this file necessary, and both were invisible to every check the project had:
 *
 *  * a column that overlapped the column beside it — the page did not scroll sideways, so `scrollWidth == innerWidth`
 *    was satisfied while two cells were drawn on top of each other. The check below is therefore **rectangle
 *    intersection between cells of one row**, not a page-width comparison;
 *  * a control that was present, inside the viewport and covered by something else. The submit button is asked what
 *    element is actually at its centre.
 *
 * It runs in `playwright.layout.config.ts` (the file name matches its `layout.spec.ts` pattern) because the panel is
 * judged over the development harness's fixed rows, and the harness exists only in a development build.
 */

const HARNESS = '#/dev/preview/stage-advance';

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

async function open(page: Page) {
  await page.goto(HARNESS);
  await page.locator('.sa').waitFor();
  await page.locator('.sa__facts').waitFor();
}

const rects = (page: Page, selector: string): Promise<Rect[]> =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .filter((el) => (el as HTMLElement).getBoundingClientRect().width > 0)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
        }),
    selector,
  );

/** Any two rectangles that share a pixel of area. Touching edges are not an overlap. */
function overlaps(a: Rect, b: Rect): boolean {
  const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return x > 1 && y > 1;
}

function firstOverlap(list: Rect[]): string | null {
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (overlaps(list[i], list[j])) {
        return `#${i} ${JSON.stringify(list[i])} overlaps #${j} ${JSON.stringify(list[j])}`;
      }
    }
  }
  return null;
}

test('the facts and the history do not draw over each other, and the page does not scroll sideways', async ({ page }) => {
  await open(page);

  const facts = await rects(page, '.sa__fact');
  expect(facts.length, 'the three facts are drawn').toBeGreaterThanOrEqual(3);
  expect(firstOverlap(facts), 'no two fact cells overlap').toBeNull();

  const moves = await rects(page, '.sa__move');
  expect(moves.length, 'both recorded moves are drawn').toBe(2);
  expect(firstOverlap(moves), 'no two move rows overlap').toBeNull();

  const factsInsideCard = await page.evaluate(() => {
    const card = document.querySelector('.pg-card') as HTMLElement;
    const box = card.getBoundingClientRect();
    return [...document.querySelectorAll('.sa__fact, .sa__move')].every((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= box.left - 1 && r.right <= box.right + 1;
    });
  });
  expect(factsInsideCard, 'every cell stays inside the card that holds it').toBe(true);

  const width = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(width.page, `the page scrolls sideways (${width.page} > ${width.viewport})`).toBeLessThanOrEqual(width.viewport + 1);
});

test('the form\'s own fields do not collide at any width', async ({ page }) => {
  await open(page);
  const fields = await rects(page, '.sa__form > *');
  expect(fields.length, 'unit, date, reason and the action are all drawn').toBeGreaterThanOrEqual(4);
  expect(firstOverlap(fields), 'no two form controls overlap').toBeNull();

  // A value cut inside its own box reads as a truncated number, which is how «40 من 4» would reach the owner.
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.sa__fact dd, .sa__moveMeta, .sa__movePath, .sa__moveReason')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => (el.textContent ?? '').trim().slice(0, 40)),
  );
  expect(clipped, 'no value is cut inside its own box').toEqual([]);
});

test('the button that performs the move is the thing at its own centre', async ({ page }) => {
  await open(page);
  const submit = page.locator('.sa__actions button');
  await expect(submit).toBeVisible();
  await expect(submit).toBeDisabled();

  // Typing a reason is what enables it: the panel does not send a move without one.
  await page.locator('.sa__textarea').fill('إتمام السن مع بداية العام');
  await expect(submit).toBeEnabled();

  const hit = await submit.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return {
      insideViewport: r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0 && r.bottom <= window.innerHeight + 1,
      covered: !(top === el || el.contains(top)),
      topTag: top ? `${top.tagName}.${(top as HTMLElement).className}` : 'none',
    };
  });
  expect(hit.insideViewport, 'the button is inside the viewport').toBe(true);
  expect(hit.covered, `the button is covered by ${hit.topTag}`).toBe(false);
});

test('a refusal is shown as a sentence with the server\'s numbers, not as a code', async ({ page }) => {
  await open(page);
  await page.locator('.sa__textarea').fill('إتمام السن مع بداية العام');
  await page.locator('.sa__actions button').click();
  const problem = page.locator('.sa__problem');
  await expect(problem).toBeVisible();
  await expect(problem).toContainText('التاريخ في المستقبل');
  // The harness answers with the same refusal the server would send for a future date, and the sentence names the
  // reason a person can act on. A raw code on the screen is the failure this asserts against.
  await expect(problem).not.toContainText('effective_on_future');
});
