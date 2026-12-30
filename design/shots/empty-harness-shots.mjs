import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '/tmp/empty';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5340/design/shots/empty-states-harness.html', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    const sizes = await page.$$eval('.es', (els) => els.map((el) => `${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`));
    console.log(`${width}:`, JSON.stringify(sizes));
    await page.screenshot({ path: `${out}/empty-states-${width}.png`, fullPage: true });
    await ctx.close();
  }
} finally { await browser.close(); }
