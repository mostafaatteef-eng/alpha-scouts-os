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

/**
 * The last session seen, per client. Keyed by the client, not by the module: a module-level value leaked one test's
 * session into the next and one account's session into another, which showed up as a read answering `ok` where the test
 * expected `no_session`. A client is the right unit - it is one connection with one signed-in person.
 */
const remembered = new WeakMap<SupabaseClient, Session>();

export function rememberSession(db: SupabaseClient, session: Session | null): void {
  if (session) remembered.set(db, session);
  else remembered.delete(db);
}

export async function currentSession(db: SupabaseClient): Promise<{ session: Session | null }> {
  const answer = await Promise.race([
    db.auth.getSession().then((r) => r.data.session ?? null).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), SESSION_WAIT_MS)),
  ]);
  if (answer) {
    remembered.set(db, answer);
    return { session: answer };
  }
  const cached = remembered.get(db) ?? null;
  const usable = cached && (!cached.expires_at || cached.expires_at * 1000 > Date.now());
  return { session: usable ? cached : null };
}
