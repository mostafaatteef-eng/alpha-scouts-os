import { chromium } from 'playwright';
const label = process.argv[2] ?? '';
const out = process.argv[3] ?? '/tmp/gallery-harness.png';
const browser = await chromium.launch();
try {
  for (const width of [320, 390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5330/design/shots/gallery-ratio-harness.html', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    const measure = () => page.evaluate(() => ['landscape', 'portrait'].map((id) => {
      const img = document.getElementById(id);
      const b = img.getBoundingClientRect();
      return `${id}: ${Math.round(b.width)}x${Math.round(b.height)} (${(b.width / b.height).toFixed(2)}) natural ${img.naturalWidth}x${img.naturalHeight}`;
    }));
    console.log(`${width} before:`, JSON.stringify(await measure()));
    // the candidate rule
    await page.addStyleTag({ content: '.lp-gallery img { block-size: auto; }' });
    await page.waitForTimeout(300);
    console.log(`${width} after :`, JSON.stringify(await measure()));
    if (width === 390) await page.screenshot({ path: out, fullPage: true });
    await ctx.close();
  }
} finally { await browser.close(); }
