import { afterEach, describe, expect, it } from 'vitest';
import {
  FALLBACK_ACTIVITY_TYPES,
  UnconfiguredConfigRepository,
  getConfigRepository,
  interpretConfigValue,
  readItems,
  setConfigRepository,
  withStoredKind,
  type ConfigItem,
} from '../../src/core/config';

const published = {
  items: [
    { code: 'camp', label_ar: 'معسكر', label_en: 'Camp', sort: 20, enabled: true },
    { code: 'trip', label_ar: 'رحلة', label_en: 'Trip', sort: 10, enabled: true },
    { code: 'other', label_ar: 'أخرى', sort: 30, enabled: false },
  ],
};

afterEach(() => setConfigRepository(null));

describe('reading a published payload', () => {
  it('keeps the order the organisation set, not the order the rows arrived in', () => {
    expect(readItems(published).map((item) => item.code)).toEqual(['trip', 'camp', 'other']);
  });

  it('keeps a disabled item: disabled is a decision, not a malformed row', () => {
    const other = readItems(published).find((item) => item.code === 'other');
    expect(other).toEqual({ code: 'other', labelAr: 'أخرى', labelEn: null, sort: 30, enabled: false });
  });

  it('drops a row with no code or no Arabic label instead of rendering a broken one', () => {
    const items = readItems({
      items: [
        { label_ar: 'بلا كود' },
        { code: 'no_label', label_en: 'No label' },
        { code: '', label_ar: 'كود فاضي' },
        null,
        'trip',
        { code: 'ok', label_ar: 'تمام' },
      ],
    });
    expect(items.map((item) => item.code)).toEqual(['ok']);
    expect(items[0].sort).toBe(100);
    expect(items[0].enabled).toBe(true);
  });

  it('treats anything that is not a list as no list', () => {
    expect(readItems(null)).toEqual([]);
    expect(readItems({ items: 'nope' })).toEqual([]);
    expect(readItems({ items: { code: 'trip' } })).toEqual([]);
  });
});

describe('what a config_value result means on screen', () => {
  it('null is "nothing published", not a failure', () => {
    const read = interpretConfigValue({ error: null, data: null });
    expect(read.source).toBe('not_published');
    expect(read.items).toEqual(FALLBACK_ACTIVITY_TYPES);
  });

  it('a failed call is its own state, with its own sentence', () => {
    expect(interpretConfigValue({ error: { code: '500' }, data: null }).source).toBe('error');
  });

  it('a published payload with nothing usable is not a list anyone can choose from', () => {
    expect(interpretConfigValue({ error: null, data: { items: [] } }).source).toBe('not_published');
  });

  it('a real payload is published, and is the only case that is', () => {
    const read = interpretConfigValue({ error: null, data: published });
    expect(read.source).toBe('published');
    expect(read.items.map((item) => item.code)).toEqual(['trip', 'camp', 'other']);
  });

  it('the fallback list is the six types the product ships with, in one order', () => {
    expect(FALLBACK_ACTIVITY_TYPES.map((item) => item.code)).toEqual([
      'trip', 'camp', 'meeting', 'service', 'training', 'other',
    ]);
    expect(FALLBACK_ACTIVITY_TYPES.every((item) => item.labelAr.trim() !== '' && item.enabled)).toBe(true);
  });
});

describe('the list a draft may choose from', () => {
  const items: ConfigItem[] = [
    { code: 'trip', labelAr: 'رحلة', labelEn: 'Trip', sort: 10, enabled: true },
    { code: 'camp', labelAr: 'معسكر', labelEn: 'Camp', sort: 20, enabled: false },
  ];

  it('hides a disabled kind from a new choice', () => {
    expect(withStoredKind(items, '').map((item) => item.code)).toEqual(['trip']);
  });

  it('keeps a disabled kind that the draft already holds, so a save does not rewrite it', () => {
    expect(withStoredKind(items, 'camp').map((item) => item.code)).toEqual(['trip', 'camp']);
  });

  it('keeps a kind the organisation dropped from the list entirely, as itself', () => {
    const visible = withStoredKind(items, 'workshop');
    expect(visible.map((item) => item.code)).toEqual(['trip', 'workshop']);
    expect(visible[1]).toMatchObject({ labelAr: 'workshop', enabled: true });
  });
});

describe('a build with no database', () => {
  it('says so instead of pretending the list is the organisation\'s', async () => {
    const repo = new UnconfiguredConfigRepository();
    const read = await repo.activityTypes();
    expect(read.source).toBe('not_configured');
    expect(read.items).toEqual(FALLBACK_ACTIVITY_TYPES);
  });

  it('refuses to propose rather than queueing something nowhere', async () => {
    const result = await new UnconfiguredConfigRepository().propose('activity', 'activity_types', [], 'reason');
    expect(result).toEqual({ ok: false, reason: 'not_configured', message: 'config.writes.notConfigured' });
  });

  it('the seam replaces the repository, and clearing it builds the real one again', async () => {
    const fake = new UnconfiguredConfigRepository();
    setConfigRepository(fake);
    expect(getConfigRepository()).toBe(fake);
    setConfigRepository(null);
    const built = getConfigRepository();
    expect(built).not.toBe(fake);
    // Whatever it is, it answers with a state rather than throwing: a screen always has something to show.
    expect(['published', 'not_published', 'error', 'not_configured']).toContain((await built.activityTypes()).source);
  });
});
