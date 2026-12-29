import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Colour, radius and spacing live in `design-system/tokens.css`, and nowhere else.
 *
 * The owner's palette is one table. When a screen writes its own hex it drifts: the same warning cream existed as
 * `#fdf1d8` in 28 files while the token said `#fbeed6`, and the same near-black teal as `#5b6b6b` against a token of
 * `#556460`. Those are invisible one at a time and unmanageable together — changing the palette would not have reached
 * them. This is a ratchet, not a wall: the count may only go down, and each pass moves a family of literals into a token
 * and lowers the number here.
 */
const LITERAL = /(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\))/g;

/**
 * The baseline is measured, never typed: `node scripts/measure-token-literals.mjs --write` records the count and the
 * commit it was taken on. The first version of this test carried a literal measured on a branch, and it read 209 where
 * main read 405 — the gate failed for the wrong reason on its first run.
 */
const BASELINE = JSON.parse(readFileSync(join(process.cwd(), 'tests/unit/tokens-leak.baseline.json'), 'utf8')) as {
  literals: number;
  measuredOn: string;
};

const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });

describe('the token layer', () => {
  const files = cssFiles(join(process.cwd(), 'src'));

  it('does not define custom properties outside the design system', () => {
    const offenders = files.filter((file) => /^\s*--[a-z0-9-]+\s*:/m.test(readFileSync(file, 'utf8')));
    expect(offenders.map((file) => file.replace(process.cwd() + '/', ''))).toEqual([]);
  });

  it('keeps the count of hard-coded colour values at or below the recorded ceiling', () => {
    const counts = files.map((file) => [file, (readFileSync(file, 'utf8').match(LITERAL) ?? []).length] as const);
    const total = counts.reduce((sum, [, n]) => sum + n, 0);
    expect(
      total,
      `hard-coded colour values: ${total}, baseline ${BASELINE.literals} measured at ${BASELINE.measuredOn}. ` +
        'If this went up, a stylesheet added a literal and should use a token. If it went down, record the new number ' +
        'with `node scripts/measure-token-literals.mjs --write`.',
    ).toBeLessThanOrEqual(BASELINE.literals);
  });
});
