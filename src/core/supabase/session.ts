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
 *
 * What the deadline must not do is answer for the client when the client *did* answer. `getSession()` resolving with
 * `null` is the client saying "nobody is signed in", and the first version of this file treated that the same as a
 * timeout: it fell through to the remembered session. The result was a signed-out browser that kept reading with the
 * previous account's token — on a shared device (a school lab, a phone handed over) every screen showed the previous
 * person's data for as long as that token lived, and nothing in the product ever cleared it, because the only writer of
 * the remembered value was the read itself. `NO_ANSWER` below is the difference between the two, and the auth event
 * subscription is the writer that ends an identity.
 */
const SESSION_WAIT_MS = 2000;

/** The client did not answer in time. Distinct from the client answering "no session". */
const NO_ANSWER = Symbol('session-no-answer');
type SessionAnswer = { session: Session | null } | typeof NO_ANSWER;

let remembered: Session | null = null;
let watched: SupabaseClient | null = null;
let stopWatching: (() => void) | null = null;

interface AuthEvents {
  onAuthStateChange(callback: (event: string, session: Session | null) => void): {
    data: { subscription: { unsubscribe(): void } };
  };
}

/**
 * The remembered session follows the client's own auth events.
 *
 * A sign-out, an expiry that could not be refreshed, and a sign-in as somebody else are the three moments the answer to
 * "who is this" changes, and the client is the only part of the application that knows all three. One subscription per
 * client keeps the remembered value equal to the client's own, so a read that times out can only ever continue as the
 * person who is actually signed in — or as nobody.
 */
function watch(db: SupabaseClient): void {
  if (watched === db) return;
  stopWatching?.();
  watched = db;
  const auth = db.auth as unknown as Partial<AuthEvents> | undefined;
  // A test seam may supply only `getSession`. Without the event surface the remembered value is still replaced by every
  // answer the client gives; it is not left to drift, it simply has no event to follow.
  if (!auth || typeof auth.onAuthStateChange !== 'function') return;
  const { data } = auth.onAuthStateChange((_event, session) => {
    remembered = session ?? null;
  });
  stopWatching = () => data.subscription.unsubscribe();
}

/** Test seam: forget the remembered session and the subscription. */
export function resetSession(): void {
  remembered = null;
  stopWatching?.();
  stopWatching = null;
  watched = null;
}

export function rememberSession(session: Session | null): void {
  remembered = session;
}

export function rememberedSession(): Session | null {
  return remembered;
}

export async function currentSession(db: SupabaseClient): Promise<{ session: Session | null }> {
  watch(db);
  const answer = await Promise.race<SessionAnswer>([
    db.auth
      .getSession()
      .then((result) => ({ session: result.data.session ?? null }))
      // A refused read is an answer too. Falling back to whoever was here before is how a session outlives its own end.
      .catch(() => ({ session: null })),
    new Promise<SessionAnswer>((resolve) => setTimeout(() => resolve(NO_ANSWER), SESSION_WAIT_MS)),
  ]);
  if (answer !== NO_ANSWER) {
    remembered = answer.session;
    return { session: answer.session };
  }
  return { session: remembered };
}
