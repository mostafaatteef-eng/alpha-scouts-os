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

  it('never issues the same code twice, and every code is well formed', () => {
    // A collision is the failure that matters: one code opening two accounts. 100 is small enough to
    // run on every build and large enough that a broken generator (a counter, a fixed string, a
    // seeded constant) shows up immediately.
    const codes = Array.from({ length: 100 }, () => generateCode());
    expect(new Set(codes).size).toBe(100);
    for (const code of codes) {
      expect(code).toHaveLength(CODE_LENGTH);
      expect(isWellFormed(code)).toBe(true);
    }
  });

  it('draws from the whole alphabet, not a corner of it', () => {
    // Every symbol the sheet can print must be reachable; a generator that only ever produces the
    // first few characters would still pass a uniqueness check while shrinking the space.
    const seen = new Set(generateCode(2000).split(''));
    for (const ch of ALPHABET) expect(seen.has(ch)).toBe(true);
  });
});
