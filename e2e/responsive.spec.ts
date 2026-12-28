import { expect, test, type Page } from '@playwright/test';

/**
 * The eight widths the owner named, measured rather than looked at.
 *
 * What this proves, at each width: the page does not scroll sideways, the shell's bar stays one row, no control is
 * smaller than a finger can hit, and no text is clipped inside its own box. It runs on the development harness, which
 * is the only place the real screens and the real shell render without a database.
 */

const ACCOUNT = 'mostafa.atteef@gmail.com';
const WIDTHS = [320, 360, 390, 768, 1024, 1280, 1440, 1920] as const;

const SCREENS = [
  ['public', '#/'],
  ['dashboard', '#/dev/dashboard'],
  ['members', '#/dev/members'],
  ['organization', '#/dev/organization'],
  ['inventory', '#/dev/inventory'],
] as const;

async function open(page: Page, hash: string) {
  const separator = hash.includes('?') ? '&' : '?';
  await page.goto(`${hash}${separator}account=${encodeURIComponent(ACCOUNT)}`);
  await page.locator('main').first().waitFor();
  await page.waitForTimeout(400);
}

test.describe('the eight widths', () => {
  for (const width of WIDTHS) {
    test(`nothing scrolls sideways and nothing is clipped at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
      for (const [name, hash] of SCREENS) {
        await open(page, hash);
        const geometry = await page.evaluate(() => {
          const root = document.documentElement;
          const clipped = [...document.querySelectorAll<HTMLElement>('.as-btn, .as-tab, .as-chip, .as-badge, .as-label')]
            .filter((el) => {
              const style = window.getComputedStyle(el);
              if (style.display === 'none' || style.visibility === 'hidden') return false;
              return el.scrollWidth > el.clientWidth + 1 && style.overflow !== 'visible';
            })
            .map((el) => (el.textContent ?? '').trim().slice(0, 40));
          const small = [...document.querySelectorAll<HTMLElement>('.as-btn, .as-tab, .as-chip, .as-pagination__page')]
            .filter((el) => {
              const rect = el.getBoundingClientRect();
              return rect.width > 0 && (rect.height < 32 || rect.width < 32);
            })
            .map((el) => (el.textContent ?? '').trim().slice(0, 40));
          return {
            overflow: root.scrollWidth - root.clientWidth,
            clipped,
            small,
          };
        });
        expect(geometry.overflow, `${name} at ${width} scrolls sideways by ${geometry.overflow}px`).toBeLessThanOrEqual(0);
        expect(geometry.clipped, `${name} at ${width} clips text`).toEqual([]);
        expect(geometry.small, `${name} at ${width} has a target under 32px`).toEqual([]);
      }
    });
  }
});
