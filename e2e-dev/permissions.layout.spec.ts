import { expect, test, type Page } from '@playwright/test';

/**
 * The permissions screen, measured at the three widths that matter.
 *
 * Three checks, and each one exists because the other two passed while a defect was on screen:
 *
 *  * **the page does not scroll sideways** — `scrollWidth === innerWidth`. Necessary, and not sufficient: a table whose
 *    columns sit on top of each other fits the page perfectly.
 *  * **no cell of a row overlaps its neighbour** — the check that catches overlapping columns. It compares the
 *    rectangles of the direct children of each row, pairwise, and fails on any intersection with area in it.
 *  * **nothing is clipped inside a card** — a value cut by its own box is unreadable even when the box is inside the
 *    page, and `text-overflow: ellipsis` is the only accepted way to shorten one.
 *
 * It runs against the development harness: the real screen, fixed fixtures, no backend and no session.
 */

const HARNESS = '#/dev/preview/permissions';

async function open(page: Page) {
  await page.goto(HARNESS);
  await page.locator('.pm-page').waitFor();
  await page.locator('.pm-card').first().waitFor();
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('.pm-row, .pm-perm, .pm-audit__row')];
    const overlaps: string[] = [];
    for (const row of rows) {
      const cells = [...row.children]
        .map((cell) => ({ cell, rect: cell.getBoundingClientRect() }))
        .filter((entry) => entry.rect.width > 0 && entry.rect.height > 0);
      for (let i = 0; i < cells.length; i += 1) {
        for (let j = i + 1; j < cells.length; j += 1) {
          const a = cells[i].rect;
          const b = cells[j].rect;
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapX > 1 && overlapY > 1) {
            overlaps.push(
              `${row.className.split(' ')[0]}: "${(cells[i].cell.textContent ?? '').trim().slice(0, 18)}" ∩ "${(cells[j].cell.textContent ?? '').trim().slice(0, 18)}"`,
            );
          }
        }
      }
    }

    const escaping = [...document.querySelectorAll('.pm-card')].flatMap((card) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll('*')]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.width === 0) return false;
          return rect.right > box.right + 1 || rect.left < box.left - 1;
        })
        .map((element) => `${card.className.split(' ')[0]} > ${element.className || element.tagName}`)
        .slice(0, 5);
    });

    const clipped = [...document.querySelectorAll('.pm-card *')]
      .filter((element) => {
        const node = element as HTMLElement;
        if (node.children.length > 0 || !(node.textContent ?? '').trim()) return false;
        if (/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(node.tagName)) return false;
        if (getComputedStyle(node).textOverflow === 'ellipsis') return false;
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          const overflowX = getComputedStyle(parent).overflowX;
          if (overflowX === 'auto' || overflowX === 'scroll') return false;
        }
        return node.scrollWidth > node.clientWidth + 1;
      })
      .map((element) => `${element.className || element.tagName}: ${(element.textContent ?? '').trim().slice(0, 24)}`)
      .slice(0, 5);

    return {
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      bodyWidth: document.body.scrollWidth,
      overlaps,
      escaping,
      clipped,
      rows: rows.length,
      tabs: [...document.querySelectorAll('.pm-tab')].map((tab) => {
        const rect = tab.getBoundingClientRect();
        return { text: (tab.textContent ?? '').trim(), width: Math.round(rect.width), fits: rect.right <= window.innerWidth + 1 };
      }),
    };
  });
}

test('the permissions screen fits and its cells do not collide', async ({ page }) => {
  await open(page);
  const people = await measure(page);

  expect(people.pageWidth, 'the page does not scroll sideways').toBeLessThanOrEqual(people.viewportWidth);
  expect(people.rows, 'the fixtures drew rows to measure').toBeGreaterThan(5);
  expect(people.overlaps, 'no two cells of a row overlap').toEqual([]);
  expect(people.escaping, 'nothing is drawn outside its card').toEqual([]);
  expect(people.clipped, 'no value is cut by its own box').toEqual([]);
  expect(people.tabs.every((tab) => tab.fits), 'every tab is inside the viewport').toBe(true);

  // The same three checks on the other two panels: they are different shapes, and a rule proved on one panel is not a
  // rule about the screen.
  await page.getByRole('tab', { name: 'الجلسات' }).click();
  await page.locator('.pm-sessions').waitFor();
  const sessions = await measure(page);
  expect(sessions.pageWidth, 'the sessions panel does not scroll sideways').toBeLessThanOrEqual(sessions.viewportWidth);
  expect(sessions.overlaps, 'no two cells of a session row overlap').toEqual([]);
  expect(sessions.escaping, 'nothing is drawn outside its card on the sessions panel').toEqual([]);
  expect(sessions.clipped, 'no session value is cut').toEqual([]);

  await page.getByRole('tab', { name: 'عامل الأمان' }).click();
  await page.locator('.pm-security').waitFor();
  const security = await measure(page);
  expect(security.pageWidth, 'the security panel does not scroll sideways').toBeLessThanOrEqual(security.viewportWidth);
  expect(security.escaping, 'nothing is drawn outside its card on the security panel').toEqual([]);
  expect(security.clipped, 'no security value is cut').toEqual([]);
});

test('the decision form is usable at this width', async ({ page }) => {
  await open(page);
  const form = page.locator('.pm-forms');
  await expect(form).toBeVisible();

  // Every control is inside its card and inside the viewport: a select whose right edge is off-screen cannot be read.
  const controls = await page.evaluate(() => {
    const card = document.querySelector('.pm-forms') as HTMLElement;
    const box = card.getBoundingClientRect();
    return [...card.querySelectorAll('input, select, button')].map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName,
        insideCard: rect.right <= box.right + 1 && rect.left >= box.left - 1,
        insideViewport: rect.right <= window.innerWidth + 1 && rect.left >= -1,
        width: Math.round(rect.width),
      };
    });
  });

  expect(controls.length).toBeGreaterThan(3);
  expect(controls.filter((control) => !control.insideCard)).toEqual([]);
  expect(controls.filter((control) => !control.insideViewport)).toEqual([]);
  expect(controls.every((control) => control.width > 0), 'every control has a drawn width').toBe(true);
});
