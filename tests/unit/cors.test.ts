import { describe, expect, it } from 'vitest';
import { corsHeaders } from '../../supabase/functions/_shared/cors';

/**
 * Who a browser is allowed to answer for.
 *
 * The functions used to answer every origin. On the credential endpoints that made any page a launchpad for sign-in
 * attempts from its visitors' addresses, so these tests pin the list and pin the absence of a header for everyone else.
 */

const request = (origin?: string) =>
  ({ headers: { get: (name: string) => (name.toLowerCase() === 'origin' ? origin ?? null : null) } }) as unknown as Request;

describe('the origin a function answers', () => {
  it('answers the published site', () => {
    expect(corsHeaders(request('https://mostafaatteef-eng.github.io'))['Access-Control-Allow-Origin']).toBe(
      'https://mostafaatteef-eng.github.io',
    );
  });

  it('answers no header at all for an origin that is not ours', () => {
    const headers = corsHeaders(request('https://attacker.example'));
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined();
    // Not the asking origin, and not a wildcard: both would authorise a page that was never ours.
    expect(Object.values(headers)).not.toContain('*');
  });

  it('answers no header for a request that states no origin', () => {
    expect(corsHeaders(request())['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('refuses the dev server unless the function is running in development', () => {
    expect(corsHeaders(request('http://localhost:5173'))['Access-Control-Allow-Origin']).toBeUndefined();
    expect(
      corsHeaders(request('http://localhost:5173'), { allowLocalDev: true })['Access-Control-Allow-Origin'],
    ).toBe('http://localhost:5173');
  });

  it('still tells the browser which methods and headers a preflight may use', () => {
    const headers = corsHeaders(request('https://mostafaatteef-eng.github.io'));
    expect(headers['Access-Control-Allow-Methods']).toBe('POST, OPTIONS');
    expect(headers['Access-Control-Allow-Headers']).toContain('authorization');
    expect(headers.Vary).toBe('Origin');
  });
});
