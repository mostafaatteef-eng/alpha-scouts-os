import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { formatCode, formatDate, formatMoneyMinor, formatNumber } from '../../src/core/format';

const ARABIC_INDIC = /[\u0660-\u0669]/;

describe('digits policy (owner decision: Western digits everywhere)', () => {
  it('formats numbers with Latin digits', () => {
    expect(formatNumber(1234)).toBe('1,234');
    expect(formatNumber(0)).toBe('0');
    expect(ARABIC_INDIC.test(formatNumber(9876))).toBe(false);
  });

  it('formats money in minor units with Latin digits', () => {
    // Intl separates the currency code from the amount with a non-breaking space.
    expect(formatMoneyMinor(125050).replace(/\u00a0/g, ' ')).toBe('EGP 1,250.50');
    expect(ARABIC_INDIC.test(formatMoneyMinor(125050))).toBe(false);
  });

  it('formats dates in Arabic words with Latin digits', () => {
    const value = formatDate('2026-12-26T10:00:00Z', 'ar');
    expect(ARABIC_INDIC.test(value)).toBe(false);
    expect(value).toMatch(/2026/);
  });

  it('normalises an identifier that arrives with Arabic-Indic digits', () => {
    expect(formatCode('AS-٠٠٠١')).toBe('AS-0001');
  });

  it('no source file or locale contains an Arabic-Indic digit', () => {
    const root = resolve(process.cwd());
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx|json|css)$/.test(entry)) continue;
        const text = readFileSync(full, 'utf8');
        text.split('\n').forEach((line, index) => {
          if (ARABIC_INDIC.test(line)) offenders.push(`${full.replace(root + '/', '')}:${index + 1}`);
        });
      }
    };
    walk(join(root, 'src'));
    walk(join(root, 'design-system'));
    expect(offenders).toEqual([]);
  });
});
