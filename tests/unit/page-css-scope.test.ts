import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A page's stylesheet does not style another component's elements.
 *
 * A rule like `.mf-field input { padding: … }` looks scoped and is not: it reaches inside every component rendered in
 * that card. That is how the shared date field's 22px boxes lost their width — the page's padding and border ate them,
 * and the year showed as `20`. The fix is a class the page owns, and this test is what stops the pattern returning: no
 * rule in `src/app/pages/*.css` may end in a bare `input`, `select`, `textarea` or `button`.
 */
const PAGES = join(process.cwd(), 'src/app/pages');
const BARE = /(^|[\s>+~(,])(input|select|textarea|button)(?![\w-])/;

function rules(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return withoutComments
    .split('}')
    .map((block) => block.split('{')[0] ?? '')
    .flatMap((selector) => selector.split(','))
    .map((selector) => selector.trim())
    .filter(Boolean)
    .filter((selector) => !selector.startsWith('@') && !selector.startsWith(':') && !selector.startsWith('from') && !selector.startsWith('to'));
}

/**
 * The rules that already end in a bare element. Each one is a page styling its own control, and the list only shrinks:
 * a new violation fails the test, and an entry that is fixed must be removed here. It reaches zero when every page rule
 * carries a class of its own, which is the state the date field needed and did not get.
 */
const KNOWN = [
  'activation.css: .ac-table__check input',
  'activities.css: .atv-seg button:focus-visible',
  'activities.css: .atv-seg button',
  'activities.css: .atv-seg button[aria-pressed="true"]',
  'activities.css: .atv-cal__nav button',
  'activities.css: .atv-cal__nav button:hover',
  'activity-fields.css: .af-input input',
  'activity-fields.css: .af-input select',
  'activity-form.css: .af-rail__item button',
  'activity-form.css: .af-rail__item button:hover',
  'activity-form.css: .af-rail__item button:focus-visible',
  'activity-form.css: .af-rail__item.is-now button',
  'activity-form.css: .af-rail__item.is-now button::before',
  'configuration.css: .cf-row__field input',
  'configuration.css: .cf-row__field input:focus-visible',
  'configuration.css: .cf-row__field input.is-locked',
  'configuration.css: .cf-reason textarea',
  'configuration.css: .cf-reason input',
  'leader-centre.css: .lc-input input',
  'member-import.css: .mi-mode input',
  'member-import.css: .mi-file input',
  'roles.css: .rl-field input',
  'roles.css: .rl-field select',
  'roles.css: .rl-field input.is-locked',
  'roles.css: .rl-matrix__head select',
  'roles.css: .rl-perm input',
  'roles.css: .rl-sim__controls select',
  'workflow-settings.css: .wf-table select',
  'workflow-settings.css: .wf-table input',
  'workflow-settings.css: .wf-switch input',
  'workflow-settings.css: .wf-input input',
];

describe('page stylesheets', () => {
  it('never end a selector in a bare element', () => {
    const offenders: string[] = [];
    for (const name of readdirSync(PAGES).filter((file) => file.endsWith('.css'))) {
      const css = readFileSync(join(PAGES, name), 'utf8');
      for (const selector of rules(css)) {
        // Only the last compound decides what is being styled: `.mf-field input` styles a bare input.
        const last = selector.split(/[\s>+~]+/).filter(Boolean).pop() ?? '';
        if (BARE.test(` ${last}`)) offenders.push(`${name}: ${selector}`);
      }
    }
    // A ratchet: nothing new, and nothing left on the list that has been fixed.
    expect(offenders.filter((entry) => !KNOWN.includes(entry))).toEqual([]);
    expect(KNOWN.filter((entry) => !offenders.includes(entry))).toEqual([]);
  });
});
