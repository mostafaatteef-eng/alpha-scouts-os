#!/usr/bin/env node
/**
 * The stage journey, shot from the real screen over the curriculum's ladder.
 *
 *   node design/shots/stage-journey-shots.mjs [outDir]
 *
 * Runs the dev server (the ladder fixture lives in the preview registry), opens the journey at a phone width and at a
 * desktop width, and shoots the whole screen at each. The cards and the path carry the guides' own values.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/stage-journey';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', '--port', '5202', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* already gone */ } };
process.on('exit', stop);
// Wait for the dev server to answer rather than guessing a delay: a cold start after a build can take a while.
for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    const res = await fetch('http://localhost:5202/');
    if (res.ok) break;
  } catch { /* not up yet */ }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

const browser = await chromium.launch();
try {
  for (const [width, height, scale, name] of [[390, 844, 3, 'stage-journey-390'], [1280, 1000, 2, 'stage-journey-1280']]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'ar-EG' });
    const p = await ctx.newPage();
    await p.goto('http://localhost:5202/#/dev/preview/stage-journey', { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
    console.log(`shot ${name}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
