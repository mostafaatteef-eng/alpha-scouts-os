/**
 * Who is coming to an activity, and registering somebody for it.
 *
 * Three reads and two writes that have existed in the database since 0092 and had no screen: `activity_for_registration`
 * (the header and the counts), `activity_roster` (every active member of the activity's unit, with the gate's own answer
 * beside each name) and `activity_register` / `activity_unregister`.
 *
 * The rules are the database's and this layer repeats none of them:
 *
 *  * **who may come** — `app.activity_registration_gate` answers per member, and the roster carries that answer as
 *    `allowed` plus a `blockedCode` when it is no. The screen draws a button only where the database already said yes, so
 *    a refusal the reader can see and a refusal the database would give cannot disagree;
 *  * **the waitlist** — a full activity returns `waitlisted` rather than refusing, and the state comes back from the
 *    write, not from the screen's arithmetic;
 *  * **consent** — gone since 0361, and nothing here asks for it.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface RosterHeader {
  activityId: string;
  titleAr: string;
  status: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  capacity: number | null;
  registered: number;
  waitlisted: number;
  remaining: number | null;
  unitNameAr: string | null;
}

export interface RosterRow {
  memberId: string;
  scoutCode: string;
  name: string;
  unitNameAr: string | null;
  stageNameAr: string | null;
  /** `registered`, `waitlisted`, `attended`, `cancelled`, or null when the member has no row for this activity. */
  registrationState: string | null;
  registeredAt: string | null;
  allowed: boolean;
  blockedCode: string | null;
}

export type RosterResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'; messageKey: string; code?: string };

const failure = <T>(reason: 'not_configured' | 'no_session' | 'forbidden' | 'error', code?: string): RosterResult<T> =>
  ({ ok: false, reason, messageKey: `activities.roster.states.${reason}`, code });

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const orNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

export interface RosterRepository {
  readonly isConfigured: boolean;
  header(activityId: string): Promise<RosterResult<RosterHeader>>;
  roster(activityId: string): Promise<RosterResult<RosterRow[]>>;
  register(activityId: string, memberId: string): Promise<RosterResult<string>>;
  unregister(activityId: string, memberId: string, reason: string): Promise<RosterResult<string>>;
}

export class UnconfiguredRosterRepository implements RosterRepository {
  readonly isConfigured = false;
  async header() { return failure<RosterHeader>('not_configured'); }
  async roster() { return failure<RosterRow[]>('not_configured'); }
  async register() { return failure<string>('not_configured'); }
  async unregister() { return failure<string>('not_configured'); }
}

export class SupabaseRosterRepository implements RosterRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    return { db, signedIn: Boolean(session?.session) };
  }

  private reasonOf(code: string | undefined): 'forbidden' | 'error' {
    return code === '42501' ? 'forbidden' : 'error';
  }

  async header(activityId: string): Promise<RosterResult<RosterHeader>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('activity_for_registration', { p_activity: activityId });
    if (error) return failure(this.reasonOf(error.code), error.code);
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        activityId: text(row.activity_id),
        titleAr: text(row.title_ar),
        status: text(row.status),
        startsAt: text(row.starts_at),
        endsAt: orNull(row.ends_at),
        location: orNull(row.location),
        capacity: row.capacity === null || row.capacity === undefined ? null : Number(row.capacity),
        registered: num(row.registered),
        waitlisted: num(row.waitlisted),
        remaining: row.remaining === null || row.remaining === undefined ? null : Number(row.remaining),
        unitNameAr: orNull(row.unit_name_ar),
      },
    };
  }

  async roster(activityId: string): Promise<RosterResult<RosterRow[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('activity_roster', { p_activity: activityId });
    if (error) return failure(this.reasonOf(error.code), error.code);
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    return {
      ok: true,
      data: rows.map((row) => ({
        memberId: text(row.member_id),
        scoutCode: text(row.scout_code),
        name: `${text(row.first_name_ar)} ${text(row.last_name_ar)}`.trim(),
        unitNameAr: orNull(row.unit_name_ar),
        stageNameAr: orNull(row.stage_name_ar),
        registrationState: orNull(row.registration_state),
        registeredAt: orNull(row.registered_at),
        allowed: row.allowed === true,
        blockedCode: orNull(row.blocked_code),
      })),
    };
  }

  async register(activityId: string, memberId: string): Promise<RosterResult<string>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('activity_register', { p_activity: activityId, p_member: memberId });
    if (error) return failure(this.reasonOf(error.code), error.message);
    const row = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: text(row.state) };
  }

  async unregister(activityId: string, memberId: string, reason: string): Promise<RosterResult<string>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('activity_unregister', {
      p_activity: activityId,
      p_member: memberId,
      p_reason: reason.trim() === '' ? null : reason.trim(),
    });
    if (error) return failure(this.reasonOf(error.code), error.message);
    return { ok: true, data: text(data) };
  }
}

let cached: RosterRepository | null = null;

export function getRosterRepository(): RosterRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseRosterRepository(env) : new UnconfiguredRosterRepository();
  return cached;
}

export function setRosterRepository(repository: RosterRepository | null): void {
  cached = repository;
}
