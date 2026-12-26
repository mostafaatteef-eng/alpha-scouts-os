import { describe, expect, it } from 'vitest';
import { EMPTY_PARTS, clean, fromParts, step, toParts } from '../../src/core/format/date-field';

/**
 * The date field's rules: the same value `datetime-local` carries, in five parts a person can type.
 */
describe('date field', () => {
  it('splits a stored value into the parts a person reads', () => {
    expect(toParts('2027-03-05T16:30')).toEqual({ day: '05', month: '03', year: '2027', hour: '16', minute: '30' });
  });

  it('puts the parts back together as the value the rest of the product expects', () => {
    expect(fromParts({ day: '05', month: '03', year: '2027', hour: '16', minute: '30' })).toBe('2027-03-05T16:30');
  });

  it('defaults the time to midnight when only a date was typed', () => {
    expect(fromParts({ ...EMPTY_PARTS, day: '5', month: '3', year: '2027' })).toBe('2027-03-05T00:00');
  });

  it('refuses a day that does not exist in that month', () => {
    expect(fromParts({ ...EMPTY_PARTS, day: '31', month: '02', year: '2027' })).toBeNull();
    expect(fromParts({ ...EMPTY_PARTS, day: '29', month: '02', year: '2028' })).toBe('2028-02-29T00:00');
  });

  it('refuses a value it cannot read instead of guessing', () => {
    expect(toParts('')).toEqual(EMPTY_PARTS);
    expect(toParts('05/03/2027')).toEqual(EMPTY_PARTS);
    expect(fromParts({ ...EMPTY_PARTS, day: '', month: '3', year: '2027' })).toBeNull();
    expect(fromParts({ ...EMPTY_PARTS, day: '3', month: '13', year: '2027' })).toBeNull();
    expect(fromParts({ ...EMPTY_PARTS, day: '3', month: '3', year: '27' })).toBeNull();
  });

  it('clips typing to what the part can hold rather than rejecting it', () => {
    expect(clean('day', '4a')).toBe('4');
    expect(clean('day', '123')).toBe('12');
    expect(clean('year', '20271')).toBe('2027');
    expect(clean('month', 'x')).toBe('');
  });

  it('steps a part inside its range and wraps', () => {
    expect(step('hour', '23', 1)).toBe('00');
    expect(step('hour', '00', -1)).toBe('23');
    expect(step('month', '12', 1)).toBe('01');
    expect(step('year', '2027', 1)).toBe('2028');
  });
});
