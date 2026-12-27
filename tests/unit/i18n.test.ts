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

const PLURAL_SUFFIXES = ['_zero', '_one', '_two', '_few', '_many', '_other'];

/** The key paths without the plural suffix, so two locales with different plural systems still compare equal. */
function baseKeys(paths: string[]): string[] {
  return [...new Set(paths.map((path) => {
    const suffix = PLURAL_SUFFIXES.find((candidate) => path.endsWith(candidate));
    return suffix ? path.slice(0, -suffix.length) : path;
  }))];
}

describe('localisation', () => {
  it('Arabic is the default direction and is RTL', () => {
    expect(directionFor('ar')).toBe('rtl');
  });

  it('English is LTR', () => {
    expect(directionFor('en')).toBe('ltr');
  });

  it('both locales define the same keys, and the plural forms are each locale\'s own', () => {
    // Plural suffixes are CLDR, not translation: Arabic has six forms, English has three, and neither is a gap in the
    // other. What must match is the base key — a counter that exists in one language and not the other is a missing
    // translation, and that is what this catches.
    const arKeys = baseKeys(keyPaths(ar)).sort();
    const enKeys = baseKeys(keyPaths(en)).sort();
    expect(enKeys).toEqual(arKeys);
  });

  it('no key exists in one locale and not the other, in either direction', () => {
    // The base-key test above forgives a plural form the other language does not use. That forgiveness hid 48 keys:
    // sixteen Arabic counters carried `_two`, `_few` and `_many` while English carried neither, so a screen that
    // asked for `centre.meetingCount_few` in English printed the key itself. A leaf that exists in one file and not
    // the other is now a failure, and the message names it.
    const arLeaves = keyPaths(ar).sort();
    const enLeaves = keyPaths(en).sort();
    const onlyAr = arLeaves.filter((key) => !enLeaves.includes(key));
    const onlyEn = enLeaves.filter((key) => !arLeaves.includes(key));
    expect({ onlyAr, onlyEn }).toEqual({ onlyAr: [], onlyEn: [] });
  });

  it('every plural form belongs to a base key that exists in both locales', () => {
    for (const [locale, tree] of [['ar', ar], ['en', en]] as const) {
      const keys = keyPaths(tree);
      for (const key of keys) {
        const suffix = PLURAL_SUFFIXES.find((candidate) => key.endsWith(candidate));
        if (!suffix) continue;
        const base = key.slice(0, -suffix.length);
        expect(keys, `${locale}: ${key} has no base key`).toContain(base);
      }
    }
  });

  it('Arabic carries all six plural forms for its counters, and English carries one and other', () => {
    const counters = ['centre.meetingCount', 'workflow.edgeCount', 'workflow.versionCount',
      'fields.fieldCount', 'fields.versionCount', 'roles.count',
      // The register's counters: how many members, how many recorded, how many left, what the server wrote,
      // what it corrected, and how many changes are still unsaved.
      'centre.register.memberCount', 'centre.register.recordedCount', 'centre.register.pendingCount',
      'centre.register.writtenCount', 'centre.register.correctedCount', 'centre.register.dirtyCount',
      // The register's attendance rate, and the service hours a leader records: both are counters, both pluralise.
      'centre.register.rate', 'service.hoursCount',
      // The calendar's "+N more" in a month cell, and the number of moments a save would clash with.
      'calendar.moreCount', 'calendar.problem.conflict',
      // The messaging counters: the four totals in the header, the row count, the per-row unread label and the receipts.
      'messaging.summary.unread', 'messaging.summary.conversations', 'messaging.summary.unreadConversations',
      'messaging.summary.broadcast', 'messaging.list.count', 'messaging.list.unreadLabel',
      'messaging.thread.readBy'];
    const has = (tree: unknown, path: string) =>
      path.split('.').reduce<unknown>((acc, part) => (acc as Record<string, unknown> | undefined)?.[part], tree) !== undefined;
    for (const counter of counters) {
      for (const suffix of PLURAL_SUFFIXES) expect(has(ar, counter + suffix), `ar ${counter}${suffix}`).toBe(true);
      for (const suffix of ['_zero', '_one', '_other']) expect(has(en, counter + suffix), `en ${counter}${suffix}`).toBe(true);
    }
  });

  it('English says "one meeting", not "1 meetings"', () => {
    expect(en.centre.meetingCount_one).toBe('One meeting');
    expect(en.centre.meetingCount_other).toBe('{{count}} meetings');
    expect(en.centre.meetingCount_zero).toBe('No meetings');
  });

  it('no Arabic locale value is empty', () => {
    for (const path of keyPaths(ar)) {
      const value = path.split('.').reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], ar);
      expect(typeof value, path).toBe('string');
      expect((value as string).trim(), path).not.toBe('');
    }
  });
});
