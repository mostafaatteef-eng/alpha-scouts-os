import { expect, test } from '@playwright/test';

/**
 * The guard in index.html, tested the way the failure actually happens: the HTML asks for a bundle file that is not
 * there, and the page has to recover itself without a loop.
 */
test.describe('a deploy that removes the bundle a cached page asks for', () => {
  test('reloads once with a cache-breaking parameter, then settles', async ({ page }) => {
    // The first load of the main module answers 404, exactly as it would after a deploy removed that file.
    let failedOnce = false;
    await page.route('**/assets/index-*.js', async (route) => {
      if (!failedOnce) {
        failedOnce = true;
        await route.fulfill({ status: 404, body: 'gone' });
        return;
      }
      await route.continue();
    });

    const navigations: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });

    await page.goto('/#/login');
    await expect(page.locator('form')).toBeVisible({ timeout: 20_000 });

    // One recovery: a navigation carrying the parameter, and no second one after it. The count includes the
    // initial about:blank and the browser reporting the replace twice, so the meaningful assertion is that exactly
    // one *distinct* URL carries the parameter.
    const recovered = [...new Set(navigations.filter((url) => url.includes('r=')))];
    expect(recovered.length, navigations.join(' | ')).toBe(1);
    expect(navigations.length, navigations.join(' | ')).toBeLessThanOrEqual(4);

    // And the marker is gone, so the next deploy can recover again.
    const marker = await page.evaluate(() => sessionStorage.getItem('asos:asset-reload'));
    expect(marker).toBeNull();
  });

  test('does not reload when everything loads', async ({ page }) => {
    const navigations: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });
    await page.goto('/#/login');
    await expect(page.locator('form')).toBeVisible({ timeout: 20_000 });
    expect(navigations.filter((url) => url.includes('r=')).length).toBe(0);
  });
});
