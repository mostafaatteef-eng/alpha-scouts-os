#!/usr/bin/env node
/**
 * The picture viewer at the three widths it has to hold at.
 *
 *   node design/shots/viewer-shots.mjs [outDir]
 *
 * Opens the public page over the preview's five seed publications, clicks the first gallery picture, and shoots the
 * dialog that opens — then switches category and shoots again. It also reports the dialog's box and whether the page
 * scrolls sideways at 320.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/viewer';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', '--port', '5213', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
for (let attempt = 0; attempt < 40; attempt += 1) {
  try { const res = await fetch('http://localhost:5213/'); if (res.ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 1000));
}

const browser = await chromium.launch();
try {
  for (const width of [320, 390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5213/#/dev/preview/public', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);

    const openers = await page.$$('.lp-gallery__open, .lp-feature__open');
    console.log(`${width}: ${openers.length} picture controls on the page`);
    if (openers.length === 0) { await ctx.close(); continue; }

    await openers[0].click();
    await page.waitForTimeout(700);
    const info = await page.evaluate(() => {
      const panel = document.querySelector('.iv-panel');
      if (!panel) return { open: false };
      const box = panel.getBoundingClientRect();
      return {
        open: true,
        box: `${Math.round(box.width)}x${Math.round(box.height)}`,
        tabs: [...document.querySelectorAll('.iv-tab')].map((tab) => tab.textContent?.trim()),
        count: document.querySelector('.iv-count')?.textContent?.trim() ?? null,
        pageScrollsSideways: document.documentElement.scrollWidth > window.innerWidth + 1,
        bodyLocked: document.body.style.overflow,
      };
    });
    console.log(`${width}:`, JSON.stringify(info));
    await page.screenshot({ path: path.join(out, `viewer-${width}.png`) });

    const tabs = await page.$$('.iv-tab');
    if (tabs.length > 1) {
      await tabs[tabs.length - 1].click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `viewer-${width}-tab2.png`) });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
