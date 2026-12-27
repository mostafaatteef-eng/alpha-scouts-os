import { expect, test } from '@playwright/test';

/**
 * M18's four screens, measured at the three widths the product promises.
 *
 * Temporary verification spec (not part of the M18 delta): the previews draw the real screens over fixed transport, so
 * the widths, the sideways scroll and the "capacity not known" statement can be checked without a database.
 */
const SCREENS = [
  ['trips', '#/dev/preview/trips'],
  ['trip-participants', '#/dev/preview/trip-participants'],
  ['vehicles', '#/dev/preview/vehicles'],
  ['transport-routes', '#/dev/preview/transport-routes'],
] as const;

for (const [name, path] of SCREENS) {
  test(`${name}: no sideways scroll and nothing cut at this width`, async ({ page }, testInfo) => {
    await page.goto(path);
    await page.locator('.tr-page').waitFor();

    const width = page.viewportSize()!.width;
    const measure = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      // every element that overflows its own box horizontally, named for the report
      overflowing: [...document.querySelectorAll('.tr-page *')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className}`),
    }));

    await page.screenshot({ path: `/tmp/m18-${name}-${width}.png`, fullPage: true });
    testInfo.attach(`m18-${name}-${width}`, { path: `/tmp/m18-${name}-${width}.png`, contentType: 'image/png' });

    expect(measure.scrollWidth, `sideways scroll: ${JSON.stringify(measure)}`).toBeLessThanOrEqual(measure.innerWidth);
    expect(measure.overflowing, `cut inside their box: ${JSON.stringify(measure.overflowing)}`).toEqual([]);
  });
}

test('trips: the trip with no vehicle says the capacity is not known, and prints no zero', async ({ page }) => {
  await page.goto('#/dev/preview/trips');
  const row = page.locator('tr', { hasText: 'رحلة اليوم الواحد' }).first();
  await expect(row.getByText('السعة مش معروفة')).toBeVisible();
  await expect(row.locator('.tr-num').last()).not.toContainText('0 من');
});

test('routes: the stop time and the stop name do not touch', async ({ page }) => {
  await page.goto('#/dev/preview/transport-routes');
  await page.locator('.tr-stops-list').first().waitFor();
  const gap = await page.evaluate(() => {
    const li = document.querySelector('.tr-stops-list li') as HTMLElement;
    const [time, name] = [...li.querySelectorAll('span')] as HTMLElement[];
    const a = time.getBoundingClientRect();
    const b = name.getBoundingClientRect();
    return Math.round(Math.min(Math.abs(a.left - b.right), Math.abs(b.left - a.right)));
  });
  expect(gap, `gap between the clock time and the stop name was ${gap}px`).toBeGreaterThanOrEqual(4);
});
