import { describe, expect, it, vi } from 'vitest';

/**
 * The public page's read asks for published rows, whatever session is asking.
 *
 * Measured on the live page on 29 Dec: the same URL drew four pictures for a visitor and six for a staff
 * session, because the read leaned on row level security and the staff policy returns every row. The
 * public read now states the filter itself, so the two sessions get the same set. RLS stays as the second
 * line of defence; this test is the first.
 */
const calls: string[] = [];

const builder = () => {
  const chain: Record<string, unknown> = {};
  const record = (name: string) => (...args: unknown[]) => {
    calls.push(`${name}(${args.join(',')})`);
    return chain;
  };
  for (const name of ['select', 'eq', 'order', 'limit']) chain[name] = record(name);
  chain.then = (resolve: (value: { data: unknown[]; error: null }) => void) => resolve({ data: [], error: null });
  return chain;
};

vi.mock('../../src/core/supabase/client', () => ({
  getSupabaseClient: () => ({ from: () => builder() }),
}));

const { SupabaseMediaRepository } = await import('../../src/core/media');

const env = { VITE_SUPABASE_URL: 'https://example.supabase.co' } as never;

describe('the public media read', () => {
  it('asks for published rows only, so a staff session cannot widen it', async () => {
    calls.length = 0;
    const repo = new SupabaseMediaRepository(env);
    const result = await repo.loadPublic();
    expect(result.ok).toBe(true);
    expect(calls).toContain('eq(status,published)');
  });
});
