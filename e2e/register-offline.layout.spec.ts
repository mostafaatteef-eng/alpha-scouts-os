import { expect, test, type Page } from '@playwright/test';

/**
 * The waiting bar: a register the server has not confirmed.
 *
 * This state only exists after a failed save, which is exactly why it needs a measurement — it is drawn on a phone, in
 * a camp, by a person who needs to know whether the register is safe. It must not push the save bar off the screen, and
 * its own row must not overlap.
 */

const ACCOUNT = 'mostafa.atteef@gmail.com';

async function queueARegister(page: Page) {
  await page.goto(`#/dev/register-offline?meeting=m-1&account=${encodeURIComponent(ACCOUNT)}`);
  await page.locator('.rg-row').first().waitFor();
  await page.locator('.as-account').waitFor({ state: 'attached' });
  // One member marked present, then saved into a network that never answers.
  await page.locator('.rg-seg__btn', { hasText: 'حاضر' }).first().click();
  await page.locator('.rg-savebar__save').click();
  await page.locator('.rg-pending').waitFor();
}

const geometry = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.rg-pending') as HTMLElement;
    const rect = bar.getBoundingClientRect();
    const inner = [...bar.querySelectorAll('*')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((el) => el.getBoundingClientRect());
    const escaping = inner.filter((r) => r.left < rect.left - 0.5 || r.right > rect.right + 0.5).length;
    const save = document.querySelector('.rg-savebar') as HTMLElement | null;
    return {
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      barWidth: Math.round(rect.width),
      barRight: Math.round(rect.right),
      escaping,
      saveVisible: save ? save.getBoundingClientRect().height > 0 : false,
      // The one sentence that must never be on this screen.
      claimsSaved: /تم الحفظ على السيرفر/.test(document.body.textContent ?? ''),
      saysWaiting: /الكشف محفوظ على الجهاز/.test(document.body.textContent ?? ''),
    };
  });

test('a register the server never answered is shown as waiting, inside its box, with the save bar still reachable', async ({ page }) => {
  await queueARegister(page);
  const g = await geometry(page);

  expect(g.saysWaiting, 'the waiting bar must say the register is on the device').toBe(true);
  expect(g.claimsSaved, 'the screen must never claim the server has it').toBe(false);
  expect(g.pageWidth).toBeLessThanOrEqual(g.viewportWidth + 1);
  expect(g.escaping, 'content drawn outside the waiting bar').toBe(0);
  expect(g.saveVisible, 'the save bar must still be on the screen').toBe(true);
  expect(g.barWidth).toBeGreaterThan(120);
});
