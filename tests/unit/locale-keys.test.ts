import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ar from '../../src/app/locales/ar.json';
import en from '../../src/app/locales/en.json';

/**
 * Every translation key the code asks for must exist in both locales.
 *
 * The gap this closes was live in production: `nav.group.stores` was rendered by the sidebar and missing from both
 * files, so the screen printed the key itself. `i18n.test.ts` compares the two locales with each other, and two
 * locales that are both missing a key compare equal — which is why the bug passed every check. This test compares the
 * locales against the code instead.
 *
 * What counts as a key: a literal passed to the translator — `t('nav.group.stores')` or a `labelKey: '...'` /
 * `messageKey: '...'` property — that is shaped like a dotted path whose first segment is a top-level key in `ar.json`.
 * Reading the call site rather than every quoted literal is what keeps permission codes (`members.view`, passed to
 * `hasPermission`) and file paths out of the check. Template keys built at runtime (`t(`roles.${code}`)`) are not
 * literals; they are covered by the tests of the screens that build them.
 */

const KEY_LIKE = /^[a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+$/;
const PLURAL_SUFFIXES = ['_zero', '_one', '_two', '_few', '_many', '_other'];

function keyPaths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

const base = (path: string) => {
  const suffix = PLURAL_SUFFIXES.find((candidate) => path.endsWith(candidate));
  return suffix ? path.slice(0, -suffix.length) : path;
};

const arKeys = new Set(keyPaths(ar).map(base));
const enKeys = new Set(keyPaths(en).map(base));
const topLevel = new Set(Object.keys(ar as Record<string, unknown>));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** Every literal the source passes to the translator: `t('key')` and `someKey: 'key'`. */
function usedKeys(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of sourceFiles('src')) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\bt\(\s*'([^'\\\n]+)'|\bt\(\s*"([^"\\\n]+)"|[A-Za-z]*Key:\s*'([^'\\\n]+)'|\bgroup:\s*'([^'\\\n]+)'/g)) {
      const literal = match[1] ?? match[2] ?? match[3] ?? match[4];
      if (!KEY_LIKE.test(literal)) continue;
      if (!topLevel.has(literal.split('.')[0])) continue;
      const where = found.get(literal) ?? [];
      where.push(file.replace(/^src\//, ''));
      found.set(literal, where);
    }
  }
  return found;
}

describe('translation keys used by the code', () => {
  const used = usedKeys();

  it('finds keys in the source at all (a silent zero would make every check below vacuous)', () => {
    expect(used.size).toBeGreaterThan(50);
  });

  it('every key the code asks for exists in Arabic', () => {
    const missing = [...used].filter(([key]) => !arKeys.has(base(key))).map(([key, files]) => `${key} (${files[0]})`);
    expect(missing).toEqual([]);
  });

  it('every key the code asks for exists in English', () => {
    const missing = [...used].filter(([key]) => !enKeys.has(base(key))).map(([key, files]) => `${key} (${files[0]})`);
    expect(missing).toEqual([]);
  });

  it('every sidebar group label the navigation names is a real key', () => {
    const groupKeys = [...used.keys()].filter((key) => key.startsWith('nav.group.'));
    expect(groupKeys.length).toBeGreaterThan(3);
    for (const key of groupKeys) {
      expect(arKeys.has(key), `ar ${key}`).toBe(true);
      expect(enKeys.has(key), `en ${key}`).toBe(true);
    }
  });
});
