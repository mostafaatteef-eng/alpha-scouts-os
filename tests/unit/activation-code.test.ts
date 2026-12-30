import { describe, expect, it } from 'vitest';
import { generateActivationCode, hashActivationCode, normaliseActivationCode } from '../../src/core/activation/code';
import { isWellFormed, verifyCode } from '../../supabase/functions/_shared/activation';

/**
 * The activation code is made in two places: the edge function for a member, the admin's browser for a
 * guardian (0312). A second copy of a rule drifts, and the way it drifts is silent — a code that looks
 * right and never activates. These checks pin the browser copy to the shared one.
 */
describe('the browser copy of the activation code', () => {
  it('makes a code the shared rules accept', () => {
    const code = generateActivationCode();
    expect(code).toHaveLength(8);
    expect(isWellFormed(code)).toBe(true);
  });

  it('hashes a code the shared module can verify', async () => {
    const code = generateActivationCode();
    const stored = await hashActivationCode(code);
    expect(await verifyCode(code, stored)).toBe(true);
    expect(await verifyCode('ZZZZZZZZ', stored)).toBe(false);
  });

  it('verifies a code typed the way a person types it: lower case, spaces, a dash', async () => {
    const code = generateActivationCode();
    const stored = await hashActivationCode(code);
    const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4).toLowerCase()}`;
    expect(await verifyCode(typed, stored)).toBe(true);
  });

  it('normalises the same way as the shared module', () => {
    expect(normaliseActivationCode(' ab-cd ef ')).toBe('ABCDEF');
  });
});
