import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The font payload does not grow back.
 *
 * A first visit was fetching eight web fonts — 400/500/600/700 of IBM Plex Sans Arabic, Arabic and Latin subsets of
 * each — 254 KB, 38% of everything the page pulled, on the mobile data the parents and scouts actually use. Body text
 * is 400 and headings and labels are 600; the other two weights were fetched on every visit and moved nothing. This
 * test is the ratchet: two weights, every file a face points at exists, and no third-party font host is asked.
 */
const FONTS_CSS = readFileSync(join(process.cwd(), 'design-system/fonts.css'), 'utf8');

describe('the font payload', () => {
  it('declares two weights for the Arabic face, not four', () => {
    const plex = FONTS_CSS.split('@font-face')
      .filter((block) => block.includes('IBM Plex Sans Arabic'))
      .map((block) => /font-weight:\s*([^;]+);/.exec(block)?.[1].trim() ?? '')
      .filter(Boolean);
    expect(new Set(plex)).toEqual(new Set(['400', '600']));
  });

  it('points every face at a file that is in the repository', () => {
    const urls = [...FONTS_CSS.matchAll(/url\("\.\/([^"]+)"\)/g)].map((match) => match[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(existsSync(join(process.cwd(), 'design-system', url)), url).toBe(true);
    }
  });

  it('asks no third-party host for a font', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
  });
});
