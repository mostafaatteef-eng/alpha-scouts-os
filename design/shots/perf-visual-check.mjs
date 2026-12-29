import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = '/downloads/asos-phase01/perf';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [route, name, width, height] of [['/', 'public-home-390', 390, 844], ['/', 'public-home-1280', 1280, 900], ['/#/login', 'login-390', 390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const p = await ctx.newPage();
    await p.goto(`http://localhost:5300${route}`, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(1200);
    await p.screenshot({ path: `${out}/${name}.png`, fullPage: name.includes('home') });
    console.log('shot', name);
    await ctx.close();
  }
} finally { await browser.close(); }
