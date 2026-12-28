#!/usr/bin/env node
/**
 * The four badge pages that need the owner's eyes, shot from the real screen.
 *
 *   node design/shots/badge-review-shots.mjs [outDir]
 *
 * It runs the dev server, because the review fixtures live in the preview registry, opens the badges screen, picks each
 * review member, opens every requirements panel, and shoots each badge card on its own at 390 plus the whole screen at
 * 1280. The text in the cards is the guides' own text, copied from the seed migrations — nothing is reworded here.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? '/tmp/badge-review';
mkdirSync(out, { recursive: true });

const server = spawn('npx', ['vite', '--port', '5201', '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* already gone */ } };
process.on('exit', stop);
await new Promise((resolve) => setTimeout(resolve, 9000));

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ar-EG' });
  const p = await ctx.newPage();
  await p.goto('http://localhost:5201/#/dev/preview/badges', { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1500);

  for (const member of ['نور', 'آدم']) {
    await p.getByRole('button', { name: new RegExp(member) }).first().click();
    await p.waitForTimeout(700);
    for (const summary of await p.$$('.bd-badge__summary')) await summary.click();
    await p.waitForTimeout(400);
    const cards = await p.$$('.bd-badge');
    for (const card of cards) {
      const name = (await card.$eval('.bd-badge__name', (el) => el.textContent?.trim() ?? '')).replace(/\s+/g, '-');
      await card.screenshot({ path: path.join(out, `badge-${name}.png`) });
      console.log(`shot ${name}`);
    }
  }

  await ctx.close();

  const wide = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2, locale: 'ar-EG' });
  const w = await wide.newPage();
  await w.goto('http://localhost:5201/#/dev/preview/badges', { waitUntil: 'load' });
  await w.evaluate(() => document.fonts.ready);
  await w.waitForTimeout(1200);
  await w.getByRole('button', { name: /آدم/ }).first().click();
  await w.waitForTimeout(700);
  for (const summary of await w.$$('.bd-badge__summary')) await summary.click();
  await w.waitForTimeout(400);
  await w.screenshot({ path: path.join(out, 'badges-review-1280.png'), fullPage: true });
  console.log('shot 1280');
  await wide.close();
} finally {
  await browser.close();
  stop();
}
