#!/usr/bin/env node
/**
 * The first paint: the loader as it appears before the bundle runs, and gone once the app has mounted.
 *
 *   node design/shots/boot-screen-shots.mjs [outDir]
 *
 * Two passes per width. The first blocks every script, which is exactly the state a slow connection is in while the
 * bundle is still downloading — that is the picture. The second loads normally and checks the loader has been replaced.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/boot';
mkdirSync(out, { recursive: true });

const server = spawn;
import { spawn } from 'node:child_process';
const vite = spawn('npx', ['vite', '--port', '5217', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { vite.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
for (let attempt = 0; attempt < 40; attempt += 1) {
  try { const res = await fetch('http://localhost:5217/'); if (res.ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 1000));
}

const browser = await chromium.launch();
try {
  for (const width of [320, 390, 1440]) {
    const blocked = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    await blocked.route('**/*.{js,tsx,ts}', (route) => route.abort());
    const page = await blocked.newPage();
    await page.goto('http://localhost:5217/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    const state = await page.evaluate(() => {
      const boot = document.querySelector('#boot');
      if (!boot) return { present: false };
      const box = boot.getBoundingClientRect();
      return { present: true, covers: `${Math.round(box.width)}x${Math.round(box.height)}`, text: boot.textContent?.trim() };
    });
    console.log(`${width} before the bundle:`, JSON.stringify(state));
    await page.screenshot({ path: path.join(out, `boot-${width}.png`) });
    await blocked.close();

    const normal = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ar-EG' });
    const mounted = await normal.newPage();
    await mounted.goto('http://localhost:5217/', { waitUntil: 'load' });
    await mounted.waitForTimeout(2500);
    console.log(`${width} after mount: loader gone`, !(await mounted.evaluate(() => Boolean(document.querySelector('#boot')))));
    await normal.close();
  }
} finally {
  await browser.close();
  stop();
}
