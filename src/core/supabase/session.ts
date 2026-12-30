import type { Session, SupabaseClient } from '@supabase/supabase-js';

/**
 * The session, without letting a stuck lock hold the screen hostage.
 *
 * `db.auth.getSession()` is not a lookup: it takes supabase-js's auth lock, and with the default lock that lock is the
 * Web Locks API. Two reads racing on one screen - `Promise.all([repo.capabilities(), repo.board()])` does exactly that
 * - can then wait on each other, and the request is never sent at all. Measured on the live build on 30 December: the
 * promise-and-law screen issued no RPC whatsoever, while the dashboard issued six in 225-735 ms each. The database was
 * not involved (0.171 ms for the same query run directly).
 *
 * So the session is read through a short deadline, remembered, and reused: a read that cannot get an answer in two
 * seconds continues with the session it already had instead of waiting for ever.
 */
const SESSION_WAIT_MS = 2000;

let remembered: Session | null = null;

export function rememberSession(session: Session | null): void {
  remembered = session;
}

export function rememberedSession(): Session | null {
  return remembered;
}

export async function currentSession(db: SupabaseClient): Promise<{ session: Session | null }> {
  const answer = await Promise.race([
    db.auth.getSession().then((r) => r.data.session ?? null).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), SESSION_WAIT_MS)),
  ]);
  if (answer) {
    remembered = answer;
    return { session: answer };
  }
  return { session: remembered };
}
