import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * A progress bar fills from the writing direction's start edge.
 *
 * A width on a block child looked correct in English and filled **from the left** in Arabic — the bar said «2 of 3» and
 * drew it backwards in the language the product is used in. jsdom has no layout, so the check is on the rule itself:
 * the track is a flex row (whose start edge follows `direction`), and neither the track nor the fill names a physical
 * side. Naming one is how the bug comes back.
 */
const FILES = ['src/app/pages/progression.css', 'src/app/pages/member-progress.css'];

function rule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} is missing`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}

describe('progress bars follow the writing direction', () => {
  for (const file of FILES) {
    const css = readFileSync(file, 'utf8');
    const prefix = file.includes('member-progress') ? '.mg' : '.pg';

    it(`${prefix}: the track is a flex row, so its start edge is the direction's`, () => {
      expect(rule(css, `${prefix}-req__track`)).toMatch(/display:\s*flex/);
    });

    it(`${prefix}: neither the track nor the fill names a physical side`, () => {
      for (const selector of [`${prefix}-req__track`, `${prefix}-req__fill`]) {
        const body = rule(css, selector);
        for (const forbidden of ['left', 'right', 'float', 'position: absolute', 'direction: ltr']) {
          expect(body.includes(forbidden), `${selector} names ${forbidden}`).toBe(false);
        }
      }
    });

    it(`${prefix}: the fill is sized by width only, inside the track`, () => {
      expect(rule(css, `${prefix}-req__fill`)).toMatch(/height:\s*100%/);
    });
  }
});
