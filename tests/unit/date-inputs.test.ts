import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * No screen draws its own date input.
 *
 * `<input type="date">` and `<input type="datetime-local">` are drawn by the browser in the browser's language, not the
 * page's: `lang` is ignored for them. An Arabic screen therefore showed `mm/dd/yyyy`, and the fix was a component
 * (`DateField`). This test is what stops a second one appearing: a new screen either uses the component or fails here.
 */
const ROOT = join(process.cwd(), 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe('date inputs', () => {
  it('are drawn by DateField, not by the browser', () => {
    const offenders = files(ROOT)
      .filter((path) => path.endsWith('.tsx'))
      .filter((path) => /type=["'](date|datetime-local|time|month|week)["']/.test(readFileSync(path, 'utf8')))
      .map((path) => path.slice(ROOT.length + 1));
    expect(offenders).toEqual([]);
  });
});
