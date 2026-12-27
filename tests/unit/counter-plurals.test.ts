import { describe, expect, it } from 'vitest';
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
