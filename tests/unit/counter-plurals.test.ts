import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import ar from '../../src/app/locales/ar.json';
import en from '../../src/app/locales/en.json';

/**
 * Every counter in the product speaks Arabic properly.
 *
 * Arabic has six plural forms, and a sentence with a number in it is wrong for five of them unless each is written:
 * «من ٥ اجتماع» is not Arabic, «من ٥ اجتماعات» is. The rule is one function, not one sentence per screen — so this test
 * looks for any key that interpolates `{{count}}` and requires the six CLDR forms beside it, in both locales.
 */
const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

function leaves(node: unknown, path = ''): [string, unknown][] {
  if (node && typeof node === 'object') {
    return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => leaves(value, path ? `${path}.${key}` : key));
  }
  return [[path, node]];
}

/**
 * Counters that still write one sentence for six forms. The list only shrinks: a new counter that does this fails, and
 * an entry that is fixed must leave the list. It reaches zero when every counter in the product speaks Arabic.
 */
const KNOWN = [
  'org.positions.pending',
  'activities.subtitleWithCount',
  'activities.calendar.more',
  'dashboard.stages.meta',
  'dashboard.todo.applications',
  'dashboard.todo.drafts',
  'config.history.count',
  'roles.impact.moreHolders',
  'roles.matrix.selected',
  'roles.confirm.body',
  'roles.count',
  'fields.fieldCount',
  'fields.versionCount',
  'workflow.edgeCount',
  'workflow.versionCount',
  'centre.meetingCount',
  'centre.register.memberCount',
  'centre.register.recordedCount',
  'centre.register.pendingCount',
  'centre.register.writtenCount',
  'centre.register.correctedCount',
  'centre.register.dirtyCount',
  'import.rowCount',
  'import.validCount',
  'import.invalidCount',
  'import.batchRows',
];

describe('counters', () => {
  const counters = (locale: Record<string, unknown>) =>
    leaves(locale).filter(([key, value]) => typeof value === 'string' && value.includes('{{count}}') && !/_(\w+)$/.test(key.split('.').pop() ?? ''));

  it('every sentence with {{count}} has the six Arabic plural forms', () => {
    for (const [locale, data] of [['ar', ar], ['en', en]] as const) {
      for (const [key] of counters(data as unknown as Record<string, unknown>)) {
        if (KNOWN.includes(key)) continue;
        for (const form of FORMS) {
          const withForm = `${key}_${form}`;
          const exists = leaves(data as unknown as Record<string, unknown>).some(([path]) => path === withForm);
          expect(exists, `${locale}: ${withForm}`).toBe(true);
        }
      }
    }
  });

  it('the base key exists as well, for a caller that passes no count', () => {
    for (const [locale, data] of [['ar', ar], ['en', en]] as const) {
      for (const [key] of counters(data as unknown as Record<string, unknown>)) {
        expect(leaves(data as unknown as Record<string, unknown>).some(([path]) => path === key), `${locale}: ${key}`).toBe(true);
      }
    }
  });
});

/**
 * A counter spelled with its own placeholder name is a counter that never met the plural function.
 *
 * «{{pending}} ساعة» and «{{hours}} ساعة» read as counters and are written as if they were numbers with a word glued on:
 * they render «10 ساعة» where Arabic wants «10 ساعات». The plural function is reached through `{{count}}`, so a quantity
 * placeholder with any other name is either a mistake or a value that is being quoted rather than counted — and quoting
 * is rare enough to name one by one here. This list only shrinks.
 */
const QUANTITY_NAMES = ['pending', 'hours', 'members', 'guardians', 'meetings', 'activities', 'days', 'minutes', 'sessions', 'rows'];

/** Placeholders that carry a quantity but are not counters, with the reason each is allowed. */
const QUOTED_QUANTITY = new Set([
  // «عدد الساعات «{{hours}}» مش رقم» — the value is quoted back to the person, not counted with a noun.
  'service.problem.hours_invalid',
  'service.problem.hours_not_positive',
]);

describe('quantity placeholders', () => {
  it('a quantity is spelled {{count}} unless it is a value being quoted', () => {
    const offenders: string[] = [];
    for (const [locale, data] of [['ar', ar], ['en', en]] as const) {
      for (const [key, value] of leaves(data as unknown as Record<string, unknown>)) {
        if (typeof value !== 'string') continue;
        if (QUOTED_QUANTITY.has(key)) continue;
        for (const match of value.matchAll(/\{\{(\w+)\}\}/g)) {
          if (QUANTITY_NAMES.includes(match[1])) offenders.push(`${locale}:${key} uses {{${match[1]}}}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

/**
 * A count handed over as a string is a count the plural rule never sees.
 *
 * i18next decides the Arabic form from the number it is given. `{ count: '5' }` — a value that arrived from an input
 * field, a URL parameter or a JSON payload and was never turned back into a number — renders the `other` form with a
 * string where a number belongs, and «5 ساعة» reaches the screen with every plural form present and correct. This is
 * the defect that walks past a test which only looks for the forms, so it is checked at the source.
 */
describe('counts handed to the plural function', () => {
  const sources = () => {
    const root = 'src';
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) files.push(full);
      }
    };
    walk(root);
    return files;
  };

  it('a count is a number, never a string', () => {
    const offenders: string[] = [];
    for (const file of sources()) {
      const text = readFileSync(file, 'utf8');
      // `count: '5'`, `count: "5"`, and the template form `count: `${n}``.
      for (const match of text.matchAll(/count:\s*(['"`])([^'"`]*)\1/g)) offenders.push(`${file}: count: ${match[1]}${match[2]}${match[1]}`);
    }
    expect(offenders).toEqual([]);
  });
});
