#!/usr/bin/env node
/**
 * What a first visit actually costs.
 *
 *   node scripts/perf-measure.mjs <url> [label]
 *
 * One cold browser context, phone viewport, Arabic locale: no cache, no warm connection, the state a parent opens the
 * site in. Waits three seconds after `load` so late chunks and the fonts that arrive after the first paint are counted,
 * then reports the three numbers the payload work is judged on — requests, total bytes, and the font share — plus the
 * heaviest resources so the next change is chosen from evidence rather than from a guess.
 */
import { chromium } from '@playwright/test';

const url = process.argv[2];
const label = process.argv[3] ?? url;
if (!url) {
  console.error('usage: node scripts/perf-measure.mjs <url> [label]');
  process.exit(2);
}

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ar-EG' });
  const page = await ctx.newPage();
  const headerBytes = new Map();
  page.on('response', async (response) => {
    try {
      const headers = await response.allHeaders();
      const length = Number(headers['content-length'] ?? 0);
      if (length > 0) headerBytes.set(response.url(), length);
    } catch { /* a response that went away is not worth failing the measurement for */ }
  });

  const started = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  const loadMs = Date.now() - started;
  await page.waitForTimeout(3000);

  const entries = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((entry) => ({
      name: entry.name,
      type: entry.initiatorType,
      transfer: entry.transferSize,
      encoded: entry.encodedBodySize,
      decoded: entry.decodedBodySize,
    })),
  );

  const sizeOf = (entry) => {
    const fromHeaders = headerBytes.get(entry.name) ?? 0;
    // Cross-origin responses report transferSize 0 without Timing-Allow-Origin; the header is the honest fallback.
    return Math.max(entry.transfer, entry.encoded, fromHeaders);
  };
  const fontEntries = entries.filter((entry) => /\.woff2?($|\?)/.test(entry.name));
  const total = entries.reduce((sum, entry) => sum + sizeOf(entry), 0);
  const fonts = fontEntries.reduce((sum, entry) => sum + sizeOf(entry), 0);
  const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

  console.log(`\n${label}`);
  console.log(`  requests (after load) : ${entries.length + 1}`);
  console.log(`  transferred           : ${kb(total)}`);
  console.log(`  fonts                 : ${kb(fonts)} in ${fontEntries.length} files (${Math.round((fonts / total) * 100)}%)`);
  console.log(`  load event            : ${loadMs} ms`);
  console.log('  heaviest:');
  for (const entry of [...entries].sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, 8)) {
    console.log(`    ${kb(sizeOf(entry)).padStart(8)}  ${entry.type.padEnd(8)} ${entry.name.replace(url.replace(/\/$/, ''), '').slice(0, 90)}`);
  }
  console.log('  fonts:');
  for (const entry of fontEntries) {
    console.log(`    ${kb(sizeOf(entry)).padStart(8)}  ${entry.name.split('/').pop()}`);
  }
} finally {
  await browser.close();
}
