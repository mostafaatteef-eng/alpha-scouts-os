import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '/tmp/moves';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5360/design/shots/moves-harness.html', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const m = await page.evaluate(() => ({
      numbers: document.querySelector('.as-numbers')?.getBoundingClientRect().height ?? null,
      step: document.querySelector('.as-step')?.getBoundingClientRect().height ?? null,
      measure: Math.round(document.querySelector('.as-measure')?.getBoundingClientRect().width ?? 0),
      long: Math.round(document.querySelector('.before p.long')?.getBoundingClientRect().width ?? 0),
    }));
    console.log(width, JSON.stringify(m));
    await page.screenshot({ path: `${out}/moves-${width}.png`, fullPage: true });
    await ctx.close();
  }
} finally { await browser.close(); }
