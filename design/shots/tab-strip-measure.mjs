/**
 * The area tab strip, measured at a phone width.
 *
 *   python3 -m http.server 5310 -d .        (from the repository root)
 *   node design/shots/tab-strip-measure.mjs "<label>" <out.png>
 *
 * The strip itself cannot be reached from the preview registry: it renders inside a layout route and hides the tabs the
 * account does not hold, so a preview shows the screen without the bar. This loads the real stylesheet and the real
 * fonts over the members bar's eight real labels — the widest bar in the product — and reports what a 390 screen does
 * with it: whether it overflows sideways, which tabs fall outside the bar, and how many rows it takes. The same file
 * is the harness the CSS is judged on.
 */
import { chromium } from '@playwright/test';
const label = process.argv[2] ?? '';
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ar-EG' });
  const page = await ctx.newPage();
  await page.goto('http://localhost:5310/design/shots/tab-strip-harness.html', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  const m = await page.$eval('.at-bar', (bar) => {
    const tabs = [...bar.querySelectorAll('.at-tab')];
    const barBox = bar.getBoundingClientRect();
    const cut = tabs.filter((tab) => {
      const box = tab.getBoundingClientRect();
      return box.right > barBox.right + 1 || box.left < barBox.left - 1;
    }).map((tab) => tab.textContent.trim());
    return {
      tabs: tabs.length,
      barWidth: Math.round(barBox.width),
      barHeight: Math.round(barBox.height),
      scrollWidth: bar.scrollWidth,
      clientWidth: bar.clientWidth,
      overflowsSideways: bar.scrollWidth > bar.clientWidth + 1,
      cutTabs: cut,
      rows: new Set(tabs.map((t) => Math.round(t.getBoundingClientRect().top))).size,
    };
  });
  console.log(label, JSON.stringify(m, null, 1));
  await page.screenshot({ path: process.argv[3] ?? '/tmp/strip.png', clip: { x: 0, y: 0, width: 390, height: 160 } });
} finally { await browser.close(); }
