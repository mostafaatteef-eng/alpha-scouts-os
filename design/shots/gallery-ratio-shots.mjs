#!/usr/bin/env node
/**
 * The gallery's picture box against a landscape source and a portrait one, at the three widths.
 *
 *   node design/shots/gallery-ratio-shots.mjs [outDir]
 *
 * The defect the owner saw was a landscape photo cropped into a portrait box on his phone. So the measurement is the
 * box, not the picture: it must be 4:3 at every width whatever shape the file is, and the second pass swaps a portrait
 * source into the same slot to prove the shape of the file does not move the box.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/gallery';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', '--port', '5221', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
for (let attempt = 0; attempt < 40; attempt += 1) {
  try { const res = await fetch('http://localhost:5221/'); if (res.ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 1000));
}

const browser = await chromium.launch();
try {
  for (const width of [320, 390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG', isMobile: width < 700, hasTouch: width < 700 });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5221/#/dev/preview/public', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1800);

    const measure = () => page.evaluate(() => {
      const img = document.querySelector('.lp-gallery img');
      if (!img) return null;
      const box = img.getBoundingClientRect();
      return { box: `${Math.round(box.width)}x${Math.round(box.height)}`, natural: `${img.naturalWidth}x${img.naturalHeight}`,
        ratio: (box.width / box.height).toFixed(2), fit: getComputedStyle(img).objectFit };
    });
    console.log(`${width} landscape`, JSON.stringify(await measure()));
    await page.locator('.lp-gallery').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, `gallery-${width}-landscape.png`) });

    // A portrait source in the same slot: the box must not move.
    await page.evaluate(() => {
      const img = document.querySelector('.lp-gallery img');
      const canvas = document.createElement('canvas');
      canvas.width = 900; canvas.height = 1600;
      const c = canvas.getContext('2d');
      const g = c.createLinearGradient(0, 0, 900, 1600);
      g.addColorStop(0, '#0C5158'); g.addColorStop(1, '#FBC854');
      c.fillStyle = g; c.fillRect(0, 0, 900, 1600);
      c.fillStyle = '#fff'; c.font = 'bold 90px sans-serif'; c.textAlign = 'center';
      c.fillText('صورة طولية', 450, 800);
      img.src = canvas.toDataURL('image/jpeg', 0.85);
    });
    await page.waitForTimeout(600);
    console.log(`${width} portrait `, JSON.stringify(await measure()));
    await page.screenshot({ path: path.join(out, `gallery-${width}-portrait.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
