import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthEnv } from '../auth/env';

/**
 * One Supabase client for the whole application, keyed by the URL and anon key.
 *
 * The anon key is public by design (Vite inlines it into the bundle); row level
 * security is the boundary. The service role key never appears in this codebase.
 */
let cached: { key: string; client: SupabaseClient } | null = null;
/** Test seam: a client installed here is returned instead of building one from the environment. */
let override: SupabaseClient | null = null;

export function getSupabaseClient(env: AuthEnv): SupabaseClient {
  if (override) return override;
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
      // The default lock is the Web Locks API, and two reads racing on one screen wait on each other instead of
      // answering. This client serves one tab, so the lock only has to serialise within the tab, which the single
      // JS thread already does.
      lock: (_name, _acquireTimeout, run) => run(),
    },
  });
  cached = { key, client };
  return client;
}

/** Test seam: drop the memoized client. */
export function resetSupabaseClient(): void {
  cached = null;
  override = null;
}

/** Test seam: answer every call with this client, so an orchestration can be checked without a network. */
export function setSupabaseClient(client: SupabaseClient | null): void {
  override = client;
}

/** Share only concurrent organization reads, never retain results across requests or users.
 * RLS remains authoritative. The user ID isolates overlapping account transitions.
 */
async function readOrganization(db: SupabaseClient) {
  return await db.from('organizations').select('id,code,name_ar,name_en')
    .order('created_at', { ascending: true }).limit(1).maybeSingle();
}
const organizationReads = new WeakMap<SupabaseClient, Map<string, ReturnType<typeof readOrganization>>>();
export function getOrganizationInFlight(db: SupabaseClient, userId: string): ReturnType<typeof readOrganization> {
  let reads = organizationReads.get(db);
  if (!reads) {
    reads = new Map();
    organizationReads.set(db, reads);
  }
  const existing = reads.get(userId);
  if (existing) return existing;
  const pending = readOrganization(db);
  reads.set(userId, pending);
  const clear = () => { if (reads.get(userId) === pending) reads.delete(userId); };
  void pending.then(clear, clear);
  return pending;
}
