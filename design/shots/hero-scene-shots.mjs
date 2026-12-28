#!/usr/bin/env node
/**
 * The hero scene, proved: stills at a phone width and a desktop width, and a recording of the motion.
 *
 *   node design/shots/hero-scene-shots.mjs [outDir]
 *
 * It serves the production build, shoots the scene element itself at 390 and 1280, and records nine seconds of the
 * same element at 1280 so the animation can be seen rather than taken on trust.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/hero-scene';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', '4193', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* already gone */ } };
process.on('exit', stop);
await new Promise((resolve) => setTimeout(resolve, 4000));

const browser = await chromium.launch();
try {
  for (const width of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 3, locale: 'ar-EG' });
    const p = await ctx.newPage();
    await p.goto('http://localhost:4193/#/', { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(1200);
    const scene = await p.waitForSelector('.lp-scene', { timeout: 20000 });
    await scene.scrollIntoViewIfNeeded();
    await p.waitForTimeout(500);
    await scene.screenshot({ path: path.join(out, `scene-${width}.png`) });
    console.log(`still ${width}`);
    await ctx.close();
  }

  const ctx = await browser.newContext({
    viewport: { width: 760, height: 620 },
    deviceScaleFactor: 2,
    locale: 'ar-EG',
    recordVideo: { dir: out, size: { width: 760, height: 620 } },
  });
  const p = await ctx.newPage();
  await p.goto('http://localhost:4193/#/', { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  const scene = await p.waitForSelector('.lp-scene', { timeout: 20000 });
  await scene.scrollIntoViewIfNeeded();
  await p.waitForTimeout(9000);
  await ctx.close();
  console.log('recording written');
} finally {
  await browser.close();
  stop();
}
