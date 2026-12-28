#!/usr/bin/env node
/**
 * Screenshots the public page at 390 and 1440, in Arabic, from the built app.
 *
 *   node design/shots/public-shots.mjs [outDir]
 *
 * It runs `vite preview` against `dist`, so the page is the one the build produces — not a mock and not the dev server.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/public-shots';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', '4188', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* already gone */ } };
process.on('exit', stop);

await new Promise((resolve) => setTimeout(resolve, 3500));

const browser = await chromium.launch();
try {
  for (const [name, width, height] of [['public-1440', 1440, 900], ['public-390', 390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const p = await ctx.newPage();
    await p.goto('http://localhost:4188/#/', { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
    console.log(`rendered ${path.join(out, `${name}.png`)}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
