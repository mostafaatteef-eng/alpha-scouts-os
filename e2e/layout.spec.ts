import { expect, test, type Page } from '@playwright/test';

/**
 * The shell's two bars, measured instead of looked at.
 *
 * The defect this covers was live on the published site: at 390 the account bar wrapped onto a second line and the
 * bottom bar cut its last item, and every existing check passed because none of them measured a bar. These do, on the
 * development harness where the shell draws a real identity.
 */

const ACCOUNT = 'mostafa.atteef@gmail.com';

const SCREENS = [
  ['structure', '#/dev/organization'],
  ['members', '#/dev/members'],
  ['inventory', '#/dev/inventory'],
  ['library', '#/dev/library'],
  ['announcements', '#/dev/announcements'],
  ['dashboard', '#/dev/dashboard'],
] as const;

async function open(page: Page, hash: string) {
  await page.goto(`${hash}?account=${encodeURIComponent(ACCOUNT)}`);
  await page.locator('.as-topbar').waitFor();
  // The shell paints from stored preferences on the first frame, but the account arrives through the provider's
  // asynchronous getAccount(): measuring before it lands reads a bar with no identity in it.
  await page.locator('.as-account').waitFor({ state: 'attached' });
}

const geometry = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.as-topbar') as HTMLElement;
    const children = [...bar.children]
      .filter((el) => (el as HTMLElement).getBoundingClientRect().width > 0)
      .map((el) => el.getBoundingClientRect());
    const centres = children.map((rect) => Math.round(rect.top + rect.height / 2));
    const barRect = bar.getBoundingClientRect();
    const identity = document.querySelector('.as-account__id') as HTMLElement | null;
    const mobile = document.querySelector('.as-mobilebar') as HTMLElement;
    const links = [...mobile.querySelectorAll('a')].map((a) => ({
      text: (a.textContent ?? '').trim(),
      scrollWidth: a.scrollWidth,
      clientWidth: a.clientWidth,
    }));
    return {
      barHeight: Math.round(barRect.height),
      rowSpread: Math.max(...centres) - Math.min(...centres),
      childrenInsideBar: children.every((rect) => rect.top >= barRect.top - 1 && rect.bottom <= barRect.bottom + 1),
      identity: identity
        ? { visible: getComputedStyle(identity).display !== 'none', truncated: identity.scrollWidth > identity.clientWidth + 1 }
        : null,
      identityLines: identity
        ? Math.round(identity.getBoundingClientRect().height / parseFloat(getComputedStyle(identity).lineHeight || '16'))
        : 0,
      identityInsideBar: identity
        ? identity.getBoundingClientRect().right <= barRect.right + 1 && identity.getBoundingClientRect().left >= barRect.left - 1
        : false,
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      mobileScroll: { scrollWidth: mobile.scrollWidth, clientWidth: mobile.clientWidth },
      clippedLabels: links.filter((link) => link.scrollWidth > link.clientWidth + 1).map((link) => link.text),
      // Every value inside a card has to fit the box it was given. A value cut in half is unreadable, and the first
      // version of these checks measured the page and the bottom bar but never a value inside a card.
      // A card is a boundary: nothing inside it may be drawn outside it. This is the assertion the inventory card
      // needed — the values were cut by the card's own edge, not by their own box, so measuring a value against
      // itself found nothing.
      escapingFromCard: [...document.querySelectorAll('[class*="card"]')].flatMap((card) => {
        const box = card.getBoundingClientRect();
        return [...card.querySelectorAll('*')].filter((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0) return false;
          if (rect.right <= box.right + 1 && rect.left >= box.left - 1) return false;
          // A card that scrolls on purpose is a boundary too: what it holds is reachable by scrolling it, and the
          // separate check below makes that scroll an explicit fact instead of a silent pass.
          for (let parent = el.parentElement; parent; parent = parent.parentElement) {
            const overflowX = getComputedStyle(parent).overflowX;
            if (overflowX === 'auto' || overflowX === 'scroll') return false;
            if (parent === card) break;
          }
          return true;
        }).map((el) => `${card.className.split(' ')[0]} > ${el.className || el.tagName}: "${(el.textContent ?? '').trim().slice(0, 20)}"`);
      }).slice(0, 6),
      // A card whose content is wider than the card hides something behind a scroll. That is allowed for a data
      // table, but never silently: the test below scrolls it and proves the last column can be brought into view.
      scrollingCards: [...document.querySelectorAll('[class*="card"]')]
        .filter((card) => card.scrollWidth > card.clientWidth + 1)
        .map((card) => ({
          card: (card.className || '').split(' ')[0],
          scrollWidth: card.scrollWidth,
          clientWidth: card.clientWidth,
          overflowX: getComputedStyle(card).overflowX,
        })),
      clippedValues: [...document.querySelectorAll('[class*="card"] *')]
        .filter((el) => {
          const node = el as HTMLElement;
          if (node.children.length > 0 || !(node.textContent ?? '').trim()) return false;
          if (/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(node.tagName)) return false;
          if (getComputedStyle(node).textOverflow === 'ellipsis') return false;
          // Inside a container that scrolls on purpose, a wide value is reachable rather than lost.
          for (let parent = node.parentElement; parent; parent = parent.parentElement) {
            const overflowX = getComputedStyle(parent).overflowX;
            if (overflowX === 'auto' || overflowX === 'scroll') return false;
          }
          return node.scrollWidth > node.clientWidth + 1;
        })
        .map((el) => `${el.className || el.tagName}: ${(el.textContent ?? '').trim().slice(0, 24)}`)
        .slice(0, 6),
      items: links.length,
    };
  });

for (const [name, hash] of SCREENS) {
  test(`the account bar is one row and stays inside it on ${name}`, async ({ page }) => {
    await open(page, hash);
    const g = await geometry(page);

    // One row: every child shares a centre line, and the bar is a single fixed height rather than however many lines
    // its contents needed.
    expect(g.rowSpread, 'every child of the header shares one centre line').toBeLessThanOrEqual(6);
    expect(g.barHeight, 'the header is one row tall').toBeLessThanOrEqual(64);
    expect(g.childrenInsideBar, 'nothing in the header overflows the bar vertically').toBe(true);

    // The bar never pushes the page sideways. This is the assertion that fails when a long identity is allowed to set
    // the width of the header.
    expect(g.pageWidth, 'the page does not scroll horizontally').toBeLessThanOrEqual(g.viewportWidth);
  });

  test(`the bottom bar never cuts an item on ${name}`, async ({ page }) => {
    await open(page, hash);
    const g = await geometry(page);

    expect(g.items, 'the bottom bar carries the portal menu').toBeGreaterThan(0);
    expect(g.clippedLabels, 'no label is cut inside its own box').toEqual([]);
    expect(g.clippedValues, 'no value is cut inside its card').toEqual([]);
    expect(g.escapingFromCard, 'nothing is drawn outside the card that holds it').toEqual([]);

    // Content wider than its card is only honest if the card says so and the last column can be reached.
    for (const card of g.scrollingCards) {
      expect(card.overflowX, `${card.card} scrolls instead of clipping`).toMatch(/auto|scroll/);
      const reached = await page.evaluate((className) => {
        const el = [...document.querySelectorAll('[class*="card"]')].find((c) => (c.className || '').split(' ')[0] === className);
        if (!el) return null;
        const cells = [...el.querySelectorAll('thead th')].filter((th) => getComputedStyle(th).display !== 'none');
        const last = cells[cells.length - 1];
        if (!last) return null;
        last.scrollIntoView({ inline: 'center', block: 'nearest' });
        const rect = last.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return { right: Math.round(rect.right), boxRight: Math.round(box.right), left: Math.round(rect.left), boxLeft: Math.round(box.left) };
      }, card.card);
      expect(reached, `${card.card} holds a reachable last column`).not.toBeNull();
      expect(reached.left, `${card.card}: the last column starts inside the card`).toBeGreaterThanOrEqual(reached.boxLeft - 1);
      expect(reached.right, `${card.card}: the last column ends inside the card`).toBeLessThanOrEqual(reached.boxRight + 1);
    }

    // If the bar does not fit, it scrolls — and the last destination can be brought fully into view, which is what
    // "scrolls instead of cutting" means when it is measured.
    if (g.mobileScroll.scrollWidth > g.mobileScroll.clientWidth) {
      // Brought into view the way a person would: the item is asked for, and it arrives whole. Measuring scrollLeft
      // directly would encode the direction, and in an RTL bar it counts the other way.
      const lastVisible = await page.evaluate(() => {
        const mobile = document.querySelector('.as-mobilebar') as HTMLElement;
        const links = [...mobile.querySelectorAll('a')];
        const last = links[links.length - 1];
        last.scrollIntoView({ inline: 'center', block: 'nearest' });
        const rect = last.getBoundingClientRect();
        const box = mobile.getBoundingClientRect();
        return { left: Math.round(rect.left), right: Math.round(rect.right), boxLeft: Math.round(box.left), boxRight: Math.round(box.right) };
      });
      expect(lastVisible.left, 'the last item starts inside the bar').toBeGreaterThanOrEqual(lastVisible.boxLeft - 1);
      expect(lastVisible.right, 'the last item ends inside the bar').toBeLessThanOrEqual(lastVisible.boxRight + 1);
    }
  });

  test(`every destination the account has is reachable from the phone menu on ${name}`, async ({ page }) => {
    const width = page.viewportSize()?.width ?? 0;
    test.skip(width >= 1024, 'the phone bar is not drawn above 1024');
    await open(page, hash);

    // What the account can reach, as the desktop sidebar draws it. This is the list the phone must not shorten.
    const sidebar = await page.evaluate(() =>
      [...document.querySelectorAll('.as-sidebar a')].map((a) => (a.textContent ?? '').trim()).filter(Boolean),
    );
    const bar = await page.evaluate(() =>
      [...document.querySelectorAll('.as-mobilebar a')].map((a) => (a.textContent ?? '').trim()).filter(Boolean),
    );
    let sheet: string[] = [];
    const more = page.getByTestId('mobile-more');
    if (await more.count()) {
      await more.click();
      await page.getByTestId('mobile-more-sheet').waitFor();
      sheet = await page.evaluate(() =>
        [...document.querySelectorAll('#as-more-sheet a')].map((a) => (a.textContent ?? '').trim()).filter(Boolean),
      );
    }
    const reachable = [...bar, ...sheet];
    const missing = sidebar.filter((label) => !reachable.some((text) => text.includes(label)));
    expect(missing, `destinations with no way in on a ${width}px screen`).toEqual([]);

    // The sheet is inside the screen, and the page never gains a sideways scroll because of it.
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth).toBeLessThanOrEqual(width);

    // And its last card is either fully on the screen or announced by a fade. A list clipped at the edge with no sign of
    // more reads as a list that ended — the same failure as a destination past the edge of the bar, one layer in.
    if (await page.getByTestId('mobile-more-sheet').count()) {
      const sheetState = await page.evaluate(() => {
        const sheet = document.querySelector('#as-more-sheet') as HTMLElement;
        const cards = [...sheet.querySelectorAll('a')];
        const last = cards[cards.length - 1].getBoundingClientRect();
        return {
          scrollable: sheet.scrollHeight > sheet.clientHeight + 1,
          fade: !!sheet.querySelector('.as-sheet__fade'),
          lastBottom: Math.round(last.bottom),
          viewport: window.innerHeight,
        };
      });
      // Scrolled to the end, the last card is inside the viewport.
      await page.evaluate(() => {
        const sheet = document.querySelector('#as-more-sheet') as HTMLElement;
        sheet.scrollTop = sheet.scrollHeight;
      });
      const endState = await page.evaluate(() => {
        const sheet = document.querySelector('#as-more-sheet') as HTMLElement;
        const cards = [...sheet.querySelectorAll('a')];
        const last = cards[cards.length - 1].getBoundingClientRect();
        return { lastBottom: Math.round(last.bottom), viewport: window.innerHeight };
      });
      expect(endState.lastBottom, 'the last card is on the screen at the end of the sheet').toBeLessThanOrEqual(endState.viewport);
      // A sheet that scrolls says so; one that fits needs no fade.
      expect(sheetState.fade, 'the fade appears exactly when there is more below').toBe(sheetState.scrollable);
      if (!sheetState.scrollable) {
        expect(sheetState.lastBottom, 'a sheet that fits shows its last card whole').toBeLessThanOrEqual(sheetState.viewport);
      }
    }
  });

  test(`the identity is readable or gone, never squeezed on ${name}`, async ({ page }) => {
    await open(page, hash);
    const g = await geometry(page);
    expect(g.identity).not.toBeNull();
    const narrow = g.viewportWidth < 380;
    if (narrow) {
      // Under 380 the address leaves the bar rather than showing three characters of itself.
      expect(g.identity?.visible, 'the address is out of the bar at 320').toBe(false);
    } else {
      expect(g.identity?.visible, 'the address stays in the bar above 380').toBe(true);
      // It is shortened rather than wrapped or allowed to set the width: one line, inside the bar, and an ellipsis
      // wherever the address is longer than the room it has.
      expect(g.identityLines, 'the address is a single line').toBe(1);
      expect(g.identityInsideBar, 'the address ends inside the bar').toBe(true);
    }
  });
}


test('dashboard preview explains missing meetings and keeps Arabic chart labels on the right', async ({ page }) => {
  await page.goto('/#/dev/preview/dashboard?empty=1');
  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();
  await expect(page.locator('.dsh-empty-state').first().getByText(/لم يُعثر على اجتماعات سابقة مرتبطة بوحدات تضم أعضاء نشطين/)).toBeVisible();

  await page.goto('/#/dev/preview/dashboard');
  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();
  const chart = page.locator('.dsh-chart--stages');
  const categoryAxis = chart.locator('.recharts-yAxis').first();
  await expect(categoryAxis).toBeVisible();
  const [chartBox, axisBox] = await Promise.all([chart.boundingBox(), categoryAxis.boundingBox()]);
  expect(chartBox).not.toBeNull();
  expect(axisBox).not.toBeNull();
  expect(axisBox!.x + axisBox!.width / 2).toBeGreaterThan(chartBox!.x + chartBox!.width / 2);
  await expect(page.getByText(/سعة الوحدات، وليست سعة الأنشطة/)).toBeVisible();
});
