import { describe, expect, it } from 'vitest';
import { getProgrammeRepository, setProgrammeRepository } from '../../src/core/programme';

/**
 * The repository identity.
 *
 * `Progression` and `MemberProgress` call `getProgrammeRepository()` in the component body and put the result in a
 * `useCallback` dependency list. While the factory returned a new object on every call, those callbacks changed
 * identity on every render, the effect that reads the ladder ran again each time, set state, and the screen died of
 * React error #185 — measured on the live site on `/leader/awards` and `/member/progress`. This pins the fix at the
 * source: one configuration, one instance.
 */
describe('programme repository identity', () => {
  it('returns the same instance for the same configuration', () => {
    setProgrammeRepository(null);
    const first = getProgrammeRepository();
    expect(getProgrammeRepository()).toBe(first);
  });
});
