/**
 * Who has the system open right now.
 *
 * Two calls and no rules of their own: `public.touch_last_seen()` (0373) records the signed-in person's last moment,
 * and `public.who_is_online(p_minutes)` answers who was seen inside the window. The database decides who may ask —
 * the read is refused to anybody who is not an administrator or the founder — and it decides what "online" means, so
 * this layer never invents a threshold of its own.
 *
 * The pulse is a fact about a person, not about a page: it is written for the caller only, and the shell sends it while
 * the tab is visible. A tab left open in the background stops sending, which is the honest answer — a screen nobody is
 * looking at is not somebody using the system.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface OnlinePerson {
  userId: string;
  fullName: string;
  roles: string[];
  lastSeenAt: string;
  sessionStartedAt: string | null;
  minutesAgo: number;
}

export type PresenceResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error' };

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const orNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export interface PresenceRepository {
  readonly isConfigured: boolean;
  /** Records that this account is here now. Silent by design: a pulse that failed is not something a reader acts on. */
  touch(): Promise<boolean>;
  online(minutes?: number): Promise<PresenceResult<OnlinePerson[]>>;
}

export class UnconfiguredPresenceRepository implements PresenceRepository {
  readonly isConfigured = false;
  async touch() { return false; }
  async online() { return { ok: false as const, reason: 'not_configured' as const }; }
}

export class SupabasePresenceRepository implements PresenceRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    return { db, signedIn: Boolean(session?.session) };
  }

  async touch(): Promise<boolean> {
    try {
      const { db, signedIn } = await this.client();
      if (!signedIn) return false;
      const { error } = await db.rpc('touch_last_seen');
      return !error;
    } catch {
      return false;
    }
  }

  async online(minutes = 5): Promise<PresenceResult<OnlinePerson[]>> {
    try {
      const { db, signedIn } = await this.client();
      if (!signedIn) return { ok: false, reason: 'no_session' };
      const { data, error } = await db.rpc('who_is_online', { p_minutes: minutes });
      if (error) return { ok: false, reason: error.code === '42501' ? 'forbidden' : 'error' };
      const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
      return {
        ok: true,
        data: rows.map((row) => ({
          userId: text(row.user_id),
          fullName: text(row.full_name),
          roles: Array.isArray(row.roles) ? (row.roles as unknown[]).map(text) : [],
          lastSeenAt: text(row.last_seen_at),
          sessionStartedAt: orNull(row.session_started_at),
          minutesAgo: Number(row.minutes_ago ?? 0),
        })),
      };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }
}

let cached: PresenceRepository | null = null;

export function getPresenceRepository(): PresenceRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabasePresenceRepository(env) : new UnconfiguredPresenceRepository();
  return cached;
}

export function setPresenceRepository(repository: PresenceRepository | null): void {
  cached = repository;
}
