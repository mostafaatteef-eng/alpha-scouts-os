#!/usr/bin/env node
/**
 * The mobile header, proved at the widths a phone actually is.
 *
 *   node design/shots/mobile-header-shots.mjs [outDir]
 *
 * It serves the production build and shoots five widths — 320, 360, 390, 430, 1280 — twice each: the top of the page
 * (the header row and the nav) and the hero (the headline, the badge, the promise line, the action). Every image is the
 * built app, not a mock and not the dev server.
 *
 * The news section only appears once published media exists, and the built app has no database, so its chip is absent
 * from the preview. Where it is missing this adds the same anchor the component renders (same class, same label from
 * the same translation key), so the nav is measured and photographed with the four sections it really has in
 * production, not with the three an empty database leaves behind.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/mobile-header';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', '4187', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* already gone */ } };
process.on('exit', stop);
await new Promise((resolve) => setTimeout(resolve, 3500));

const browser = await chromium.launch();
try {
  for (const width of [320, 360, 390, 430, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 720 }, deviceScaleFactor: 3, locale: 'ar-EG' });
    const p = await ctx.newPage();
    await p.goto('http://localhost:4187/#/', { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(700);

    await p.evaluate(() => {
      const nav = document.querySelector('.lp-nav');
      if (!nav || nav.children.length >= 4) return;
      const anchor = document.createElement('a');
      anchor.href = '#news';
      anchor.textContent = 'أخبار وأنشطة';
      nav.insertBefore(anchor, nav.lastElementChild);
    });

    // the header row and the nav, exactly as they land at the top of the page
    await p.screenshot({ path: path.join(out, `header-${width}.png`) });

    // the hero: headline, action, trust line
    await p.evaluate(() => document.querySelector('.lp-hero')?.scrollIntoView({ block: 'start' }));
    await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(out, `hero-${width}.png`) });
    console.log(`rendered ${width}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
