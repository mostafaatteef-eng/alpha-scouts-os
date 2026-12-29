#!/usr/bin/env node
/**
 * Three screens at the three widths the owner judges by, before and after a token change.
 *
 *   node design/shots/token-audit-shots.mjs <outDir> <suffix>
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/token-audit';
const suffix = process.argv[3] ?? '';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', '--port', '5212', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
for (let attempt = 0; attempt < 40; attempt += 1) {
  try { const res = await fetch('http://localhost:5212/'); if (res.ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 1000));
}

const screens = [
  ['/', 'public-home'],
  ['/dev/preview/members', 'members'],
  ['/dev/preview/member-portal', 'member-portal'],
];
const widths = [320, 390, 1440];

const browser = await chromium.launch();
try {
  for (const [route, name] of screens) {
    for (const width of widths) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1, locale: 'ar-EG' });
      const page = await ctx.newPage();
      await page.goto(`http://localhost:5212/#${route}`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1200);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      console.log(`${name} ${width}: horizontal overflow ${overflow}`);
      // Animations are frozen in the capture: the hero's smoke drifts, and two captures of the same CSS would differ.
      await page.screenshot({ path: path.join(out, `${name}-${width}${suffix}.png`), fullPage: false, animations: 'disabled' });
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  stop();
}
