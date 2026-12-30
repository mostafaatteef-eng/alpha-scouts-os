import { describe, expect, it } from 'vitest';
import { backoffMilliseconds } from '../../supabase/functions/_shared/backoff';

/**
 * The cost of a failure, on both dimensions.
 *
 * These numbers are a policy, so they are pinned: a change here should be a decision, not an accident.
 */
describe('the wait a failed sign-in adds', () => {
  it('costs nothing before any failure', () => {
    expect(backoffMilliseconds(0, 0)).toBe(0);
  });

  it('doubles from one second', () => {
    expect(backoffMilliseconds(1, 0)).toBe(1000);
    expect(backoffMilliseconds(2, 0)).toBe(2000);
    expect(backoffMilliseconds(3, 0)).toBe(4000);
  });

  it('stops at the ceiling instead of growing without bound', () => {
    expect(backoffMilliseconds(4, 0)).toBe(8000);
    expect(backoffMilliseconds(40, 0)).toBe(8000);
  });

  it('counts the address as well as the identifier', () => {
    expect(backoffMilliseconds(0, 3)).toBe(4000);
    // One client spraying many accounts is the case the identifier count alone never sees.
    expect(backoffMilliseconds(0, 25)).toBe(30000);
    expect(backoffMilliseconds(1, 40)).toBe(30000);
  });

  it('never answers a negative or broken count with a negative wait', () => {
    expect(backoffMilliseconds(-5, -5)).toBe(0);
    expect(backoffMilliseconds(Number.NaN, Number.NaN)).toBe(0);
    expect(backoffMilliseconds(1.9, 0)).toBe(1000);
  });
});
