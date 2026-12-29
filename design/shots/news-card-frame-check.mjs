#!/usr/bin/env node
/**
 * The news card's frame, measured on the live card with the new rules applied.
 *
 *   node design/shots/news-card-frame-check.mjs [url] [outDir]
 *
 * The live page is the only place the card exists with a real published image — a local build has no database, so the
 * news section is absent. This loads the live page, applies the candidate stylesheet over the live one, and measures
 * the card with three different source shapes: the real square poster, a portrait 3:4, and a panorama 2:1. The point of
 * the measurement is that the card's height must not move when the file's shape does.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const url = process.argv[2] ?? 'https://mostafaatteef-eng.github.io/alpha-scouts-os/';
const out = process.argv[3] ?? '/tmp/news-card';
mkdirSync(out, { recursive: true });

const CANDIDATE = `
  .lp-feature { align-items: start; }
  .lp-feature__media { position: relative; overflow: hidden; border-radius: var(--as-radius); background: var(--as-canvas-2); aspect-ratio: 1 / 1; }
  .lp-feature__media img { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; object-fit: cover; object-position: 50% 40%; }
`;

const browser = await chromium.launch();
try {
  for (const width of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(3000);

    const measure = async () =>
      page.evaluate(() => {
        const card = document.querySelector('.lp-feature');
        const media = card.querySelector('.lp-feature__media');
        const img = media.querySelector('img');
        const body = card.querySelector('.lp-feature__body');
        const r = (el) => el.getBoundingClientRect();
        return {
          card: `${Math.round(r(card).width)}x${Math.round(r(card).height)}`,
          frame: `${Math.round(r(media).width)}x${Math.round(r(media).height)}`,
          source: `${img.naturalWidth}x${img.naturalHeight}`,
          captionTop: Math.round(r(body).top - r(card).top),
          caption: `${Math.round(r(body).width)}x${Math.round(r(body).height)}`,
        };
      });

    const before = await measure();
    await page.addStyleTag({ content: CANDIDATE });
    await page.waitForTimeout(300);
    const after = await measure();
    console.log(`${width} before`, JSON.stringify(before));
    console.log(`${width} after `, JSON.stringify(after));

    // The same card with a portrait poster and with a panorama, to prove the height does not follow the file.
    for (const [label, w, h] of [['portrait', 900, 1200], ['panorama', 1600, 800]]) {
      await page.evaluate(
        ([width, height]) => {
          const img = document.querySelector('.lp-feature__media img');
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext('2d');
          const gradient = context.createLinearGradient(0, 0, width, height);
          gradient.addColorStop(0, '#0C5158');
          gradient.addColorStop(1, '#FBC854');
          context.fillStyle = gradient;
          context.fillRect(0, 0, width, height);
          img.src = canvas.toDataURL('image/jpeg', 0.8);
        },
        [w, h],
      );
      await page.waitForTimeout(500);
      console.log(`${width} ${label}`, JSON.stringify(await measure()));
    }

    // Restore the real poster for the screenshot the parent sees.
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2500);
    await page.addStyleTag({ content: CANDIDATE });
    await page.waitForTimeout(400);
    const card = await page.$('.lp-feature');
    if (card) await card.screenshot({ path: path.join(out, `news-card-${width}-after.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
}
