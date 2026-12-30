import { describe, expect, it } from 'vitest';
import { activationPayload, looksLikePhone } from '../../src/core/activation';

/**
 * Which identifier the activation page sends.
 *
 * The edge function separates a scout's membership number from a guardian's phone by the field name alone: it reads
 * `guardian_phone` and otherwise falls back to `membership_number`. The page used to send `membership_number` for both,
 * so a guardian's code was answered as a wrong membership number — the guardian portal was unreachable even though the
 * function's guardian branch was written and correct.
 */
describe('the activation identifier', () => {
  it('reads a membership number as a membership number', () => {
    expect(looksLikePhone('AS-1001')).toBe(false);
    expect(looksLikePhone('P4-MEMBER-01')).toBe(false);
    expect(looksLikePhone('L-RHZ96R')).toBe(false);
  });

  it('reads a phone as a phone, however a person types it', () => {
    expect(looksLikePhone('01012345678')).toBe(true);
    expect(looksLikePhone('+20 101 234 5678')).toBe(true);
    expect(looksLikePhone('+201012345678')).toBe(true);
    expect(looksLikePhone(' 0101 234 5678 ')).toBe(true);
  });

  it('refuses anything too short to be either', () => {
    expect(looksLikePhone('')).toBe(false);
    expect(looksLikePhone('12345')).toBe(false);
    expect(looksLikePhone('AS')).toBe(false);
  });

  it('sends exactly one identifier, under the name the function reads', () => {
    const member = activationPayload({ membershipNumber: ' AS-1001 ', code: ' ABCD-EFGH ', password: 'secret1' });
    expect(member).toEqual({ membership_number: 'AS-1001', code: 'ABCD-EFGH', password: 'secret1' });
    expect(member.guardian_phone).toBeUndefined();

    const guardian = activationPayload({ membershipNumber: '+20 101 234 5678', code: 'ABCDEFGH', password: 'secret1' });
    expect(guardian).toEqual({ guardian_phone: '+20 101 234 5678', code: 'ABCDEFGH', password: 'secret1' });
    expect(guardian.membership_number).toBeUndefined();
  });
});
