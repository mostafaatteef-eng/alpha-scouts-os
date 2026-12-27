import { expect, test } from '@playwright/test';

/**
 * M14's three screens, measured at the three widths the project measures at (320, 390, 1440 — `playwright.layout.config.ts`).
 *
 * It runs against the development harness over fixed fixtures (`/dev/preview/<key>`), which is the only place a screen
 * that needs data can be looked at without a database and a session. The assertion is a measurement, not an eye:
 * nothing may scroll sideways, and every figure and label has to stay inside its own box.
 */
const SCREENS = [
  { key: 'expenses', title: 'المصروفات' },
  { key: 'expenses-suppliers', title: 'الموردين' },
  { key: 'expenses-budget', title: 'الموازنة مقابل الفعلي' },
] as const;

for (const screen of SCREENS) {
  test(`M14 ${screen.key}: no sideways scroll and the heading is drawn`, async ({ page }, testInfo) => {
    await page.goto(`/#/dev/preview/${screen.key}`);
    await expect(page.getByRole('heading', { name: screen.title })).toBeVisible();

    const measured = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScroll: document.body.scrollWidth,
    }));
    expect(measured.scrollWidth, JSON.stringify(measured)).toBeLessThanOrEqual(measured.innerWidth);
    expect(measured.bodyScroll, JSON.stringify(measured)).toBeLessThanOrEqual(measured.innerWidth);

    // Every table cell's content stays inside the cell it was given: a value that cannot wrap is how a card is pushed
    // past its container at 320.
    const overflowing = await page.evaluate(() => {
      const offenders: string[] = [];
      for (const cell of Array.from(document.querySelectorAll('.fn-table td, .fn-list__row, .fn-summary__value'))) {
        const element = cell as HTMLElement;
        if (element.scrollWidth > element.clientWidth + 1) offenders.push(`${element.className}: ${element.textContent?.slice(0, 40)}`);
      }
      return offenders;
    });
    expect(overflowing, JSON.stringify(overflowing)).toEqual([]);

    await page.screenshot({ path: testInfo.outputPath(`m14-${screen.key}.png`), fullPage: true });
  });
}
