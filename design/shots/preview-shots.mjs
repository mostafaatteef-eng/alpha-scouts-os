#!/usr/bin/env node
/**
 * Screenshots a development preview screen at 1440 and 390, in Arabic.
 *
 *   node design/shots/preview-shots.mjs <preview-key> [outDir]
 *
 * It runs the dev server, because the preview registry exists only there — that is the point of it, and
 * `check-bundle` asserts the built bundle has no copy. The screens are the real components over the real fixtures.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const key = process.argv[2] ?? 'badges';
const out = process.argv[3] ?? '/tmp/preview-shots';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', '--port', '5199', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* already gone */ } };
process.on('exit', stop);

await new Promise((resolve) => setTimeout(resolve, 9000));

const browser = await chromium.launch();
try {
  for (const [name, width, height] of [[`${key}-1440`, 1440, 900], [`${key}-390`, 390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const p = await ctx.newPage();
    await p.goto(`http://localhost:5199/#/dev/preview/${key}`, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(1200);
    await p.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
    console.log(`rendered ${path.join(out, `${name}.png`)}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
