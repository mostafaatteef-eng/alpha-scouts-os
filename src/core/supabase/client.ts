import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthEnv } from '../auth/env';

/**
 * One Supabase client for the whole application, keyed by the URL and anon key.
 *
 * The anon key is public by design (Vite inlines it into the bundle); row level
 * security is the boundary. The service role key never appears in this codebase.
 */
let cached: { key: string; client: SupabaseClient } | null = null;

export function getSupabaseClient(env: AuthEnv): SupabaseClient {
  if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
    throw new Error('getSupabaseClient requires a URL and an anon key');
  }
  const key = `${env.VITE_SUPABASE_URL}|${env.VITE_SUPABASE_ANON_KEY}`;
  if (cached?.key === key) return cached.client;
  const client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // The application uses a hash router. The implicit flow returns its tokens in
      // the URL fragment (#access_token=...), which the router would read as a route.
      // PKCE returns a ?code= query parameter instead, so the two never collide.
      flowType: 'pkce',
    },
  });
  cached = { key, client };
  return client;
}

/** Test seam: drop the memoized client. */
export function resetSupabaseClient(): void {
  cached = null;
}
