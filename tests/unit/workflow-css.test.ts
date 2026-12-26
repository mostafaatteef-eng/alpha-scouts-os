import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/**
 * The layout rules that keep the workflow table readable.
 *
 * This is a test of the stylesheet, not of a rendered page, because the defect it guards against cannot be seen in
 * jsdom: jsdom does no layout, so every element reports the same width and a truncated column looks fine. What can be
 * checked here is the rule that caused the truncation — `display: block` on a `<table>` — and the widths that stop a
 * column collapsing. The rendered measurement is taken in the browser and reported with the screenshots.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(here, '../../src/app/pages/workflow-settings.css'), 'utf8');

describe('workflow table layout', () => {
  it('never turns the table into a block, which is what made the columns collapse', () => {
    expect(css).not.toMatch(/\.wf-table\s*\{[^}]*display:\s*block/);
  });

  it('scrolls a wrapper, not the table', () => {
    expect(css).toMatch(/\.wf-table-wrap\s*\{[^}]*overflow-x:\s*auto/);
  });

  it('keeps the table wide enough for all six columns', () => {
    const min = css.match(/\.wf-table\s*\{[^}]*min-width:\s*(\d+)px/);
    expect(min).not.toBeNull();
    expect(Number(min![1])).toBeGreaterThanOrEqual(820);
  });

  it('gives every text column a minimum width, the first one included', () => {
    // The first column is the "from" select; it was the one left out, and it is the one that was cut on a phone.
    expect(css).toMatch(/nth-child\(1\)[^{]*\{[^}]*min-width:\s*156px/);
    expect(css).toMatch(/nth-child\(3\)[^{]*\{[^}]*min-width:\s*156px/);
    expect(css).toMatch(/nth-child\(4\)[^{]*\{[^}]*min-width:\s*200px/);
    expect(css).toMatch(/nth-child\(5\)[^{]*\{[^}]*min-width:\s*168px/);
  });

  it('replaces the table with cards below 700px, so nothing is read through a sideways scroll', () => {
    expect(css).toMatch(/@media \(max-width: 700px\)\s*\{[^}]*\.wf-table-wrap\s*\{\s*display:\s*none/);
    expect(css).toMatch(/@media \(max-width: 700px\)\s*\{[\s\S]*?\.wf-cards\s*\{\s*display:\s*flex/);
  });
});
