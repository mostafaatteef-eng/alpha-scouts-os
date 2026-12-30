import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { currentSession, rememberedSession, resetSession } from '../../src/core/supabase/session';

/**
 * Who a read is made as.
 *
 * These tests exist because the answer used to be "whoever was signed in last": `getSession()` resolving with `null`
 * was treated as "no answer yet" and the previous session was handed back, so a signed-out browser kept reading with a
 * token that still worked. Every case below is one way that can happen in a real tab.
 */

type Listener = (event: string, session: Session | null) => void;

const session = (userId: string): Session =>
  ({
    access_token: `access-${userId}`,
    refresh_token: `refresh-${userId}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: userId },
  }) as unknown as Session;

function fakeClient(initial: Session | null) {
  let current = initial;
  let stuck = false;
  const listeners: Listener[] = [];
  const client = {
    auth: {
      getSession: () => {
        if (stuck) return new Promise<never>(() => {});
        return Promise.resolve({ data: { session: current }, error: null });
      },
      onAuthStateChange: (listener: Listener) => {
        listeners.push(listener);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                const at = listeners.indexOf(listener);
                if (at >= 0) listeners.splice(at, 1);
              },
            },
          },
        };
      },
    },
  } as unknown as SupabaseClient;
  const emit = (event: string) => listeners.forEach((listener) => listener(event, current));
  return {
    client,
    signIn(next: Session) {
      current = next;
      emit('SIGNED_IN');
    },
    signOut() {
      current = null;
      emit('SIGNED_OUT');
    },
    expireUnrefreshed() {
      current = null;
      emit('TOKEN_REFRESHED');
    },
    stall() {
      stuck = true;
    },
    refuse() {
      (client.auth as unknown as { getSession: () => Promise<never> }).getSession = () =>
        Promise.reject(new Error('auth unavailable'));
    },
  };
}

afterEach(() => {
  resetSession();
  vi.useRealTimers();
});

describe('the session a read is made as', () => {
  it('is nobody after a sign-out, even though a session was read a moment before', async () => {
    const fake = fakeClient(session('scout-a'));
    expect((await currentSession(fake.client)).session?.user.id).toBe('scout-a');
    expect(rememberedSession()?.user.id).toBe('scout-a');

    fake.signOut();

    // The client answers "no session". That is an answer, not a silence.
    expect((await currentSession(fake.client)).session).toBeNull();
    expect(rememberedSession()).toBeNull();
  });

  it('is the new account after a switch, never the one before it', async () => {
    const fake = fakeClient(session('scout-a'));
    await currentSession(fake.client);

    fake.signOut();
    await currentSession(fake.client);
    fake.signIn(session('leader-b'));

    expect((await currentSession(fake.client)).session?.user.id).toBe('leader-b');
  });

  it('is nobody when the client refuses the read, not the last person who was here', async () => {
    const fake = fakeClient(session('scout-a'));
    await currentSession(fake.client);

    fake.refuse();

    expect((await currentSession(fake.client)).session).toBeNull();
  });

  it('is nobody after the token could not be refreshed', async () => {
    const fake = fakeClient(session('scout-a'));
    await currentSession(fake.client);

    fake.expireUnrefreshed();

    expect((await currentSession(fake.client)).session).toBeNull();
  });

  it('is the session already in hand when the read does not answer inside the deadline', async () => {
    vi.useFakeTimers();
    const fake = fakeClient(session('scout-a'));
    await currentSession(fake.client);

    fake.stall();
    const pending = currentSession(fake.client);
    await vi.advanceTimersByTimeAsync(2000);

    // A slow box continues as the person who is signed in; that is the whole point of the deadline.
    expect((await pending).session?.user.id).toBe('scout-a');
  });

  it('is nobody when the deadline passes and no session was ever read', async () => {
    vi.useFakeTimers();
    const fake = fakeClient(null);
    fake.stall();

    const pending = currentSession(fake.client);
    await vi.advanceTimersByTimeAsync(2000);

    expect((await pending).session).toBeNull();
  });
});
