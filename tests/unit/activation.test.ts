import { describe, expect, it } from 'vitest';
import {
  ALPHABET,
  CODE_LENGTH,
  constantTimeEqual,
  generateCode,
  isWellFormed,
  normaliseCode,
} from '../../supabase/functions/_shared/activation';

/**
 * The activation code's own rules. The database half (states, expiry, one live code, the age floor)
 * is covered by `db/scripts/verify-schema.mjs`; this file covers the pure part the edge function uses.
 */
describe('activation codes', () => {
  it('generates a code of the required length from the safe alphabet', () => {
    const code = generateCode();
    expect(code).toHaveLength(CODE_LENGTH);
    for (const ch of code) expect(ALPHABET).toContain(ch);
  });

  it('never produces a character that can be misread on paper', () => {
    for (const banned of ['0', 'O', '1', 'I', 'L']) {
      expect(ALPHABET).not.toContain(banned);
    }
    // and the generator never emits one, over a sample large enough to catch a mapping mistake
    const sample = Array.from({ length: 200 }, () => generateCode()).join('');
    for (const banned of ['0', 'O', '1', 'I', 'L']) {
      expect(sample).not.toContain(banned);
    }
  });

  it('does not repeat itself', () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateCode()));
    expect(codes.size).toBe(500);
  });

  it('refuses to generate a code shorter than the minimum', () => {
    expect(() => generateCode(6)).toThrow();
  });

  it('normalises what a person typed without mapping one character to another', () => {
    expect(normaliseCode(' ab3d-ef gh ')).toBe('AB3DEFGH');
    // O is not turned into 0, and l is not turned into 1: those characters are simply not valid
    expect(normaliseCode('o0l1')).toBe('O0L1');
  });

  it('accepts a well formed code and refuses anything else', () => {
    expect(isWellFormed('ABCD2345')).toBe(true);
    expect(isWellFormed('abcd 2345')).toBe(true);
    expect(isWellFormed('ABCD234')).toBe(false); // too short
    expect(isWellFormed('ABCD23456')).toBe(false); // too long
    expect(isWellFormed('ABCD234O')).toBe(false); // a banned character
    expect(isWellFormed('')).toBe(false);
  });

  it('compares in constant time and still answers correctly', () => {
    expect(constantTimeEqual('ABCD2345', 'ABCD2345')).toBe(true);
    expect(constantTimeEqual('ABCD2345', 'ABCD2346')).toBe(false);
    expect(constantTimeEqual('ABCD2345', 'ABCD234')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
    expect(constantTimeEqual('A', '')).toBe(false);
  });
});
