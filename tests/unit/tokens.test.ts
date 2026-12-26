import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderTokensCss } from '../../scripts/build-tokens.mjs';

// jsdom gives import.meta.url an http scheme, so resolve from the project root.
const css = readFileSync(resolve(process.cwd(), 'design-system/tokens.css'), 'utf8');

function token(name: string): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!match?.[1]) throw new Error(`token --${name} not found in tokens.css`);
  return match[1];
}

/** WCAG 2.x relative luminance + contrast ratio. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

describe('brand palette contrast (WCAG 2.2 AA)', () => {
  it('body text on paper passes AA for normal text', () => {
    expect(contrast(token('as-ink'), token('as-paper'))).toBeGreaterThanOrEqual(4.5);
  });

  it('primary text on paper passes AA', () => {
    expect(contrast(token('as-primary'), token('as-paper'))).toBeGreaterThanOrEqual(4.5);
  });

  it('white text on the primary button passes AA', () => {
    expect(contrast(token('as-on-primary'), token('as-primary'))).toBeGreaterThanOrEqual(4.5);
  });

  it('gold is NOT usable as small text on paper — this is why --as-gold-ink exists', () => {
    expect(contrast(token('as-gold'), token('as-paper'))).toBeLessThan(4.5);
  });

  it('gold-ink on paper passes AA', () => {
    expect(contrast(token('as-gold-ink'), token('as-paper'))).toBeGreaterThanOrEqual(4.5);
  });

  it('gold-ink on the gold-soft surface passes AA', () => {
    expect(contrast(token('as-gold-ink'), token('as-gold-soft'))).toBeGreaterThanOrEqual(4.5);
  });

  it('danger text on its soft surface passes AA', () => {
    expect(contrast(token('as-danger'), token('as-danger-soft'))).toBeGreaterThanOrEqual(4.5);
  });
});


describe('token source of truth', () => {
  it('tokens.css is exactly what tokens.json generates', () => {
    const spec = JSON.parse(readFileSync(resolve(process.cwd(), 'design-system/tokens.json'), 'utf8'));
    const generated = readFileSync(resolve(process.cwd(), 'design-system/tokens.css'), 'utf8');
    expect(generated).toBe(renderTokensCss(spec));
  });

  it('the confirmed palette is the one in the source file', () => {
    const spec = JSON.parse(readFileSync(resolve(process.cwd(), 'design-system/tokens.json'), 'utf8'));
    const light = spec.body.find((item: { selector?: string }) => item.selector === ':root');
    const value = (name: string) =>
      light.entries.find((entry: { name?: string }) => entry.name === name)?.value;
    expect(value('--as-primary')).toBe('#0c5158');
    expect(value('--as-gold')).toBe('#fbc854');
    expect(value('--as-paper')).toBe('#e5ddd5');
  });
});
