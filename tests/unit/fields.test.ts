import { describe, expect, it } from 'vitest';
import {
  coerce,
  isFieldCode,
  isFieldType,
  problems,
  toFields,
  toPayload,
  type FieldDefinition,
} from '../../src/core/fields';

/**
 * The browser's half of the custom fields: the mapping between what the editor holds and what the server validates,
 * and the checks the editor does before a round trip. The rules that decide whether a value is acceptable are the
 * database's (0051, `db/scripts/verify-schema.mjs`); nothing here re-implements them.
 */
const base: FieldDefinition = {
  code: 'meeting_point',
  labelAr: 'نقطة التجمع',
  labelEn: 'Meeting point',
  type: 'text',
  required: true,
  enabled: true,
  options: [],
  sort: 10,
};

describe('activity field definitions', () => {
  it('accepts only the six types the server knows', () => {
    for (const type of ['text', 'number', 'select', 'boolean', 'date', 'file']) expect(isFieldType(type)).toBe(true);
    expect(isFieldType('colour')).toBe(false);
    expect(isFieldType(null)).toBe(false);
  });

  it('accepts a code the server will accept, and refuses the rest', () => {
    expect(isFieldCode('bus')).toBe(true);
    expect(isFieldCode('meeting_point_2')).toBe(true);
    for (const bad of ['Bus', '2bus', 'meeting point', 'bus-1', '']) expect(isFieldCode(bad)).toBe(false);
  });

  it('drops a definition it cannot read instead of guessing a type', () => {
    const fields = toFields([
      { code: 'ok', label_ar: 'سليم', type: 'text' },
      { code: 'no_label', type: 'text' },
      { code: 'bad_type', label_ar: 'نوع غلط', type: 'colour' },
      'not an object',
    ]);
    expect(fields.map((f) => f.code)).toEqual(['ok']);
    expect(fields[0].required).toBe(false);
    expect(fields[0].enabled).toBe(true);
  });

  it('sends options only for a select, because the server refuses them elsewhere', () => {
    const payload = toPayload([
      base,
      { ...base, code: 'level', type: 'select', options: ['beginner', 'advanced'] },
    ]);
    const items = payload.items as Record<string, unknown>[];
    expect(items[0]).not.toHaveProperty('options');
    expect(items[1].options).toEqual(['beginner', 'advanced']);
  });

  it('keeps a disabled field in the payload: it is disabled, not deleted', () => {
    const payload = toPayload([{ ...base, enabled: false }]);
    expect((payload.items as Record<string, unknown>[])[0]).toMatchObject({ code: 'meeting_point', enabled: false });
  });

  it('names the problems before the round trip', () => {
    const found = problems([
      { ...base, code: 'Bus' },
      { ...base, code: 'dup' },
      { ...base, code: 'dup' },
      { ...base, code: 'no_label', labelAr: '   ' },
      { ...base, code: 'level', type: 'select', options: [] },
    ]);
    expect(found.map((f) => f.key)).toEqual([
      'fields.errors.code',
      'fields.errors.duplicate',
      'fields.errors.label',
      'fields.errors.options',
    ]);
  });

  it('turns a control value into the type the field declares', () => {
    expect(coerce({ ...base, type: 'number' }, ' 12 ')).toBe(12);
    expect(coerce({ ...base, type: 'number' }, 'twelve')).toBe(null);
    expect(coerce({ ...base, type: 'number' }, '')).toBe(null);
    expect(coerce({ ...base, type: 'boolean' }, true)).toBe(true);
    expect(coerce({ ...base, type: 'boolean' }, 'true')).toBe(false);
    expect(coerce(base, '  البوابة  ')).toBe('البوابة');
    expect(coerce(base, '   ')).toBe(null);
  });
});
