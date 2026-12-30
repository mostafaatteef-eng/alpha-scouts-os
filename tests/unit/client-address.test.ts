import { describe, expect, it } from 'vitest';
import { clientAddress } from '../../supabase/functions/_shared/request-address';

/**
 * Which address a public function records and counts.
 *
 * The first entry of `x-forwarded-for` is written by the caller. Reading it made every address-keyed decision optional,
 * so these tests assert the caller's entries are never the answer.
 */

const request = (headers: Record<string, string>) =>
  ({ headers: { get: (name: string) => headers[name.toLowerCase()] ?? null } }) as unknown as Request;

describe('the caller address a public function reads', () => {
  it('ignores an entry the caller put in front of the chain', () => {
    const req = request({ 'x-forwarded-for': '1.2.3.4, 203.0.113.9' });
    expect(clientAddress(req)).toBe('203.0.113.9');
  });

  it('ignores a chain of entries the caller wrote', () => {
    const req = request({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 198.51.100.7' });
    expect(clientAddress(req)).toBe('198.51.100.7');
  });

  it('reads a single hop', () => {
    expect(clientAddress(request({ 'x-forwarded-for': '203.0.113.9' }))).toBe('203.0.113.9');
  });

  it('prefers the address Cloudflare sets and overwrites', () => {
    const req = request({ 'cf-connecting-ip': '198.51.100.4', 'x-forwarded-for': '1.2.3.4, 203.0.113.9' });
    expect(clientAddress(req)).toBe('198.51.100.4');
  });

  it('reads x-real-ip only when there is no forwarded chain', () => {
    expect(clientAddress(request({ 'x-real-ip': '192.0.2.7' }))).toBe('192.0.2.7');
  });

  it('answers null when the request carries no address at all', () => {
    expect(clientAddress(request({}))).toBeNull();
  });

  it('does not return an empty hop', () => {
    expect(clientAddress(request({ 'x-forwarded-for': '  ,  ' }))).toBeNull();
  });
});
