import { describe, expect, it } from 'vitest';
import ar from '../../src/app/locales/ar.json';
import en from '../../src/app/locales/en.json';
import { directionFor } from '../../src/app/i18n';

function keyPaths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('localisation', () => {
  it('Arabic is the default direction and is RTL', () => {
    expect(directionFor('ar')).toBe('rtl');
  });

  it('English is LTR', () => {
    expect(directionFor('en')).toBe('ltr');
  });

  it('both locales define exactly the same keys', () => {
    const arKeys = keyPaths(ar).sort();
    const enKeys = keyPaths(en).sort();
    expect(enKeys).toEqual(arKeys);
  });

  it('no Arabic locale value is empty', () => {
    for (const path of keyPaths(ar)) {
      const value = path.split('.').reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], ar);
      expect(typeof value, path).toBe('string');
      expect((value as string).trim(), path).not.toBe('');
    }
  });
});
