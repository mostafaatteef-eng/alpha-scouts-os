import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '/tmp/patterns';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5352/design/shots/patterns-harness.html', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const info = await page.evaluate(() => {
      const sheet = document.querySelector('.as-sheet');
      const b = sheet.getBoundingClientRect();
      const cs = getComputedStyle(sheet);
      return { sheet: `${Math.round(b.width)}x${Math.round(b.height)}`, radius: cs.borderStartStartRadius, transition: cs.transitionProperty };
    });
    console.log(width, JSON.stringify(info));
    await page.screenshot({ path: `${out}/patterns-${width}.png`, fullPage: true });
    await ctx.close();
  }
} finally { await browser.close(); }
