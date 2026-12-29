import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The news card's frame owns its ratio, and the image cannot change the card's height.
 *
 * It did not, and the live page showed it: the ratio sat on the image while the markup passed `height={1080}`, so a
 * square 1080×1080 poster was cropped into a 545×1080 portrait frame, the card grew to 1118px, and the caption hung in
 * the middle of an empty column. A specified height beats `aspect-ratio`, so the ratio has to live on the frame and the
 * image has to be absolutely filled inside it. This is the ratchet: the shape of an uploaded file never moves the layout.
 */
const CSS = readFileSync(join(process.cwd(), 'src/app/pages/public-home.css'), 'utf8');
const rule = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(CSS);
  expect(match, selector).not.toBeNull();
  return match?.[1] ?? '';
};

describe('the news card frame', () => {
  it('puts the ratio on the frame, not on the image', () => {
    expect(rule('.lp-feature__media')).toMatch(/aspect-ratio:\s*1\s*\/\s*1/);
    expect(rule('.lp-feature__media img')).not.toMatch(/aspect-ratio/);
  });

  it('fills the frame with the image, cropped rather than squashed, with a stated focus', () => {
    const img = rule('.lp-feature__media img');
    expect(img).toMatch(/position:\s*absolute/);
    expect(img).toMatch(/object-fit:\s*cover/);
    expect(img).toMatch(/object-position:\s*50%\s*40%/);
    expect(img).toMatch(/block-size:\s*100%/);
  });

  it('starts the caption at the top of the frame instead of centring it in the card', () => {
    expect(rule('.lp-feature')).toMatch(/align-items:\s*start/);
  });
});
