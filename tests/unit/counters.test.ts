import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ar from '../../src/app/locales/ar.json';

/**
 * The counter that reaches i18next as a string.
 *
 * i18next picks the plural form from `count`, and only when it is a number. A string `count` does not fail: the key
 * exists, the screen renders, every other test passes — and an Arabic reader is shown the wrong form ("2 موعد" where
 * the dual belongs). That is why this is a source check and not a rendering check: the defect lives in the expression
 * that builds the options object, not in the words.
 *
 * Two rules:
 *   1. A `count` passed to `t()` must be a number, not something that renders a number — `formatNumber(...)`,
 *      `String(...)`, `.toString()`, a literal, a template.
 *   2. A key that has plural forms must be given its `count` in the call itself. A bare identifier or a spread hides
 *      where the count came from, and that is exactly how a server's string `count` slipped through once.
 *
 * What this cannot see: a key built at runtime (`t(`x.${code}`)`). Those are covered where they matter by the screen's
 * own test — the calendar's refusal sentence is asserted with a string count from the server and must still say
 * «موعدين».
 */

const SOURCES = ['src/app', 'src/core'];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** `t(...)` with its argument text, found by balancing parentheses so a nested call does not end it early. */
function calls(source: string, name: string): { at: number; args: string }[] {
  const found: { at: number; args: string }[] = [];
  const re = new RegExp(`(?<![\\w$.])${name}\\s*\\(`, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    const start = match.index + match[0].length;
    let depth = 1;
    let quote: string | null = null;
    let i = start;
    for (; i < source.length && depth > 0; i += 1) {
      const char = source[i];
      if (quote) {
        if (char === '\\') i += 1;
        else if (char === quote) quote = null;
        continue;
      }
      if (char === "'" || char === '"' || char === '`') quote = char;
      else if (char === '(') depth += 1;
      else if (char === ')') depth -= 1;
    }
    found.push({ at: match.index, args: source.slice(start, i - 1) });
  }
  return found;
}

/** The arguments split at top-level commas. */
function split(args: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = '';
  for (let i = 0; i < args.length; i += 1) {
    const char = args[i];
    if (quote) {
      current += char;
      if (char === '\\') { current += args[i + 1] ?? ''; i += 1; }
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if ('([{'.includes(char)) depth += 1;
    else if (')]}'.includes(char)) depth -= 1;
    if (char === ',' && depth === 0) { parts.push(current.trim()); current = ''; continue; }
    current += char;
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

/** The value of `count:` inside an options object, at its own depth. */
function countValue(options: string): string | null {
  const at = options.search(/(?<![\w$.])count\s*:/);
  if (at < 0) return null;
  const start = at + options.slice(at).indexOf(':') + 1;
  let depth = 0;
  let quote: string | null = null;
  let value = '';
  for (let i = start; i < options.length; i += 1) {
    const char = options[i];
    if (quote) {
      value += char;
      if (char === '\\') { value += options[i + 1] ?? ''; i += 1; }
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if ('([{'.includes(char)) depth += 1;
    else if (')]}'.includes(char)) { if (depth === 0) break; depth -= 1; }
    if (char === ',' && depth === 0) break;
    value += char;
  }
  return value.trim();
}

/** What the key resolves to, when the key is written out and not built at runtime. */
function literalKey(arg: string): string | null {
  const trimmed = arg.trim();
  const quoted = /^'([^']*)'$/.exec(trimmed) ?? /^"([^"]*)"$/.exec(trimmed);
  if (quoted) return quoted[1];
  const template = /^`([^`$]*)`$/.exec(trimmed);
  if (template) return template[1];
  return null;
}

function has(tree: unknown, path: string): boolean {
  return path.split('.').every((part) => {
    if (!tree || typeof tree !== 'object') return false;
    tree = (tree as Record<string, unknown>)[part];
    return tree !== undefined;
  });
}

const plural = (key: string) => has(ar, `${key}_two`) || has(ar, `${key}_few`);

/** Expressions that produce text, not a number. */
const TEXT = [
  { label: 'formatNumber(...)', re: /(?:^|[^\w$.])formatNumber\s*\(/ },
  { label: 'String(...)', re: /(?:^|[^\w$.])String\s*\(/ },
  { label: '.toString()', re: /\.toString\s*\(\s*\)/ },
  { label: 'a quoted string', re: /^\s*['"]/ },
  { label: 'a template string', re: /`/ },
];

describe('counters reach i18next as numbers', () => {
  const sources = SOURCES.flatMap((dir) => files(dir));

  it('finds the screens to check', () => {
    expect(sources.length).toBeGreaterThan(50);
  });

  it('never passes a string as `count`', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      const source = readFileSync(file, 'utf8');
      for (const call of calls(source, 't')) {
        const [, options] = split(call.args);
        if (!options || !options.startsWith('{')) continue;
        const value = countValue(options);
        if (value === null) continue;
        const text = TEXT.find((entry) => entry.re.test(value));
        if (text) offenders.push(`${file}: count is ${text.label} — ${value.replace(/\s+/g, ' ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('gives a plural key its count in the call itself', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      const source = readFileSync(file, 'utf8');
      for (const call of calls(source, 't')) {
        const [keyArg, options] = split(call.args);
        const key = literalKey(keyArg);
        if (!key || !plural(key)) continue;
        if (!options) { offenders.push(`${file}: ${key} has no count at all`); continue; }
        if (!options.startsWith('{')) { offenders.push(`${file}: ${key} is given an object it cannot see into (${options.slice(0, 40)})`); continue; }
        if (/\.\.\./.test(options)) { offenders.push(`${file}: ${key} spreads its count in (${options.slice(0, 40)})`); continue; }
        if (countValue(options) === null) offenders.push(`${file}: ${key} has plural forms but no count`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
