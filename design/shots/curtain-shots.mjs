#!/usr/bin/env node
/**
 * The language curtain at the three widths, plus proof that it actually covers the switch in the running app.
 *
 *   node design/shots/curtain-shots.mjs [outDir]
 *
 * The overlay lasts a few hundred milliseconds in the product, so the stills come from the review screen where it is
 * held open. The last part drives the real toggle in the signed-in shell and samples whether the veil is on screen
 * immediately after the click.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/curtain';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', '--port', '5215', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
for (let attempt = 0; attempt < 40; attempt += 1) {
  try { const res = await fetch('http://localhost:5215/'); if (res.ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 1000));
}

const browser = await chromium.launch();
try {
  for (const width of [320, 390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5215/#/dev/preview/language-curtain', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(900);
    const info = await page.evaluate(() => {
      const veil = document.querySelector('.lc-veil');
      if (!veil) return { present: false };
      const box = veil.getBoundingClientRect();
      return { present: true, covers: `${Math.round(box.width)}x${Math.round(box.height)}`, viewport: `${window.innerWidth}x${window.innerHeight}` };
    });
    console.log(`${width}:`, JSON.stringify(info));
    await page.screenshot({ path: path.join(out, `curtain-${width}.png`) });
    await ctx.close();
  }

  // The real switch: the veil must be up before the strings change.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG' });
  const page = await ctx.newPage();
  await page.goto('http://localhost:5215/#/dev/signed-in/admin', { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  const toggle = await page.$('[aria-label*="English"], [title*="English"], .as-lang');
  if (toggle) {
    await toggle.click();
    const seen = await page.evaluate(() => Boolean(document.querySelector('.lc-veil')));
    console.log('veil on screen right after the click:', seen);
    await page.waitForTimeout(600);
    console.log('veil gone after the switch:', !(await page.evaluate(() => Boolean(document.querySelector('.lc-veil')))));
  } else {
    console.log('language toggle not found in the signed-in shell');
  }
  await ctx.close();
} finally {
  await browser.close();
  stop();
}
