/**
 * Service hours: recording, deciding, and the totals that follow.
 *
 * The database holds the rules and the numbers; this module carries them through unchanged. Every refusal arrives as a
 * code with its parameters (`app.save_problem`, 0062) and the screen writes the sentence — so a rule is changed in one
 * place, and a wording change is never a migration.
 *
 * The units a person sees are the units where they hold the permission, taken from their own scopes: the same answer
 * the server uses to decide whether a write is allowed, so the list and the buttons cannot disagree.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type ServiceState = 'recorded' | 'approved' | 'rejected';

export const SERVICE_STATES: ServiceState[] = ['recorded', 'approved', 'rejected'];

/** The kinds of service, in the order the screen offers them. The database's enum is the source; this is its order. */
export type ServiceKind = 'community' | 'environment' | 'health' | 'education' | 'event_support' | 'other';

export const SERVICE_KINDS: ServiceKind[] = ['community', 'environment', 'health', 'education', 'event_support', 'other'];

export interface ServiceUnit {
  id: string;
  nameAr: string;
}

export interface ServiceMember {
  id: string;
  scoutCode: string;
  name: string;
}

export interface ServiceActivity {
  id: string;
  titleAr: string;
}

export interface ServiceEntry {
  id: string;
  memberId: string;
  memberCode: string;
  memberName: string;
  /** `YYYY-MM-DD`: the day the service happened, not the day it was written. */
  servedOn: string;
  hours: number;
  kind: ServiceKind;
  state: ServiceState;
  reason: string | null;
  description: string | null;
  activityId: string | null;
  activityTitle: string | null;
  corrected: boolean;
  /** Whether this person may decide this entry — the server's answer, not the screen's guess. */
  canApprove: boolean;
}

export interface MemberTotal {
  memberId: string;
  code: string;
  name: string;
  approvedHours: number;
  pendingHours: number;
  rejectedCount: number;
}

export interface UnitTotal {
  unitId: string;
  code: string;
  nameAr: string;
  approvedHours: number;
  pendingHours: number;
  membersWithHours: number;
}

/** What a form sends. Hours stay a string until the database has read them: `''` is not zero. */
export interface ServiceInput {
  servedOn: string;
  hours: string;
  kind: ServiceKind;
  description: string;
  activityId: string;
}

export const EMPTY_INPUT: ServiceInput = {
  servedOn: '',
  hours: '',
  kind: 'community',
  description: '',
  activityId: '',
};

export interface ServiceRange {
  from: string | null;
  to: string | null;
}

/** A refusal as the database writes it: a code, and the values the sentence needs. */
export interface ServiceProblem {
  code: string;
  params: Record<string, string>;
}

export type ServiceReadFailure = 'not_configured' | 'no_session' | 'forbidden' | 'unknown';

export type ServiceRead<T> = { ok: true; data: T } | { ok: false; reason: ServiceReadFailure; messageKey: string };

export type ServiceWrite = { ok: true } | { ok: false; problem: ServiceProblem };

export interface ServiceRepository {
  readonly isConfigured: boolean;
  units(): Promise<ServiceRead<ServiceUnit[]>>;
  members(unitId: string): Promise<ServiceRead<ServiceMember[]>>;
  activities(): Promise<ServiceRead<ServiceActivity[]>>;
  entries(unitId: string, range: ServiceRange, state: ServiceState | null): Promise<ServiceRead<ServiceEntry[]>>;
  memberTotals(unitId: string, range: ServiceRange): Promise<ServiceRead<MemberTotal[]>>;
  unitTotals(range: ServiceRange): Promise<ServiceRead<UnitTotal[]>>;
  record(memberId: string, input: ServiceInput): Promise<ServiceWrite>;
  update(entryId: string, input: ServiceInput): Promise<ServiceWrite>;
  decide(entryId: string, state: 'approved' | 'rejected', reason: string | null): Promise<ServiceWrite>;
}

const failure = <T>(reason: ServiceReadFailure): ServiceRead<T> => ({
  ok: false,
  reason,
  messageKey: `service.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

/** The permissions that put a unit on this screen. `service.view` reads, `service.record` writes. */
const UNIT_PERMISSIONS = ['service.view', 'service.record'];

export class UnconfiguredServiceRepository implements ServiceRepository {
  readonly isConfigured = false;
  async units() {
    return failure<ServiceUnit[]>('not_configured');
  }
  async members() {
    return failure<ServiceMember[]>('not_configured');
  }
  async activities() {
    return failure<ServiceActivity[]>('not_configured');
  }
  async entries() {
    return failure<ServiceEntry[]>('not_configured');
  }
  async memberTotals() {
    return failure<MemberTotal[]>('not_configured');
  }
  async unitTotals() {
    return failure<UnitTotal[]>('not_configured');
  }
  async record(): Promise<ServiceWrite> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async update(): Promise<ServiceWrite> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async decide(): Promise<ServiceWrite> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
}

/** The row shape `service_entries` returns; numbers arrive as strings from `numeric`, so they are read as numbers. */
interface EntryRow {
  entry_id: string;
  member_id: string;
  scout_code: string;
  member_name: string;
  served_on: string;
  hours: string | number;
  service_kind: string;
  state: string;
  rejection_reason: string | null;
  description: string | null;
  activity_id: string | null;
  activity_title: string | null;
  corrected: boolean;
  can_approve: boolean;
}

export class SupabaseServiceRepository implements ServiceRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const { data } = await db.auth.getSession();
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  /** The units where this person may read or record, named. */
  async units(): Promise<ServiceRead<ServiceUnit[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');

    const { data: scopes, error } = await db.rpc('my_permission_scopes');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');

    const ids = new Set<string>();
    for (const row of (scopes ?? []) as { permission_code: string; scope_type: string; scope_id: string | null }[]) {
      if (!UNIT_PERMISSIONS.includes(row.permission_code)) continue;
      if (row.scope_type === 'unit' && row.scope_id) ids.add(row.scope_id);
    }
    if (ids.size === 0) return { ok: true, data: [] };

    const { data: units, error: unitsError } = await db.from('units').select('id, name_ar').in('id', [...ids]).order('name_ar');
    if (unitsError) return failure(unitsError.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((units ?? []) as { id: string; name_ar: string }[]).map((unit) => ({ id: unit.id, nameAr: unit.name_ar })),
    };
  }

  async members(unitId: string): Promise<ServiceRead<ServiceMember[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db
      .from('members')
      .select('id, scout_code, first_name_ar, last_name_ar')
      .eq('unit_id', unitId)
      .eq('status', 'active')
      .order('first_name_ar');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as { id: string; scout_code: string; first_name_ar: string; last_name_ar: string }[]).map((row) => ({
        id: row.id,
        scoutCode: row.scout_code,
        name: `${row.first_name_ar} ${row.last_name_ar}`,
      })),
    };
  }

  async activities(): Promise<ServiceRead<ServiceActivity[]>> {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db
      .from('activities')
      .select('id, title_ar, starts_at')
      .eq('organization_id', org.id)
      .order('starts_at', { ascending: false })
      .limit(50);
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as { id: string; title_ar: string }[]).map((row) => ({ id: row.id, titleAr: row.title_ar })),
    };
  }

  async entries(unitId: string, range: ServiceRange, state: ServiceState | null): Promise<ServiceRead<ServiceEntry[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('service_entries', {
      p_unit: unitId,
      p_from: range.from,
      p_to: range.to,
      p_state: state,
      p_limit: 200,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as EntryRow[]).map((row) => ({
        id: String(row.entry_id),
        memberId: String(row.member_id),
        memberCode: String(row.scout_code),
        memberName: String(row.member_name),
        servedOn: String(row.served_on).slice(0, 10),
        hours: Number(row.hours),
        kind: row.service_kind as ServiceKind,
        state: row.state as ServiceState,
        reason: row.rejection_reason,
        description: row.description,
        activityId: row.activity_id,
        activityTitle: row.activity_title,
        corrected: row.corrected === true,
        canApprove: row.can_approve === true,
      })),
    };
  }

  async memberTotals(unitId: string, range: ServiceRange): Promise<ServiceRead<MemberTotal[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('service_member_totals', {
      p_unit: unitId,
      p_from: range.from,
      p_to: range.to,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as {
        member_id: string; scout_code: string; member_name: string;
        approved_hours: string | number; pending_hours: string | number; rejected_count: number;
      }[]).map((row) => ({
        memberId: String(row.member_id),
        code: String(row.scout_code),
        name: String(row.member_name),
        approvedHours: Number(row.approved_hours),
        pendingHours: Number(row.pending_hours),
        rejectedCount: Number(row.rejected_count),
      })),
    };
  }

  async unitTotals(range: ServiceRange): Promise<ServiceRead<UnitTotal[]>> {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('service_unit_totals', {
      p_organization: org.id,
      p_from: range.from,
      p_to: range.to,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as {
        unit_id: string; unit_code: string; unit_name_ar: string;
        approved_hours: string | number; pending_hours: string | number; members_with_hours: number;
      }[]).map((row) => ({
        unitId: String(row.unit_id),
        code: String(row.unit_code),
        nameAr: String(row.unit_name_ar),
        approvedHours: Number(row.approved_hours),
        pendingHours: Number(row.pending_hours),
        membersWithHours: Number(row.members_with_hours),
      })),
    };
  }

  /**
   * One refusal shape for every write.
   *
   * `message` is the code and `details` is its parameters as JSON (0062). A refusal means nothing was written; a
   * request with no SQLSTATE never reached the database, and the screen says the outcome is unknown rather than
   * guessing which.
   */
  private async call(fn: string, args: Record<string, unknown>): Promise<ServiceWrite> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { error } = await db.rpc(fn, args);
    if (!error) return { ok: true };
    if (error.code === '42501') return { ok: false, problem: { code: 'forbidden', params: {} } };
    if (error.code === '22023') {
      let params: Record<string, string> = {};
      try {
        params = (JSON.parse(error.details ?? '{}') as Record<string, string>) ?? {};
      } catch {
        params = {};
      }
      return { ok: false, problem: { code: error.message, params } };
    }
    if (!error.code) return { ok: false, problem: { code: 'unknown', params: {} } };
    return { ok: false, problem: { code: 'error', params: {} } };
  }

  private payload(input: ServiceInput) {
    return {
      served_on: input.servedOn,
      hours: input.hours,
      service_kind: input.kind,
      description: input.description,
      activity_id: input.activityId === '' ? null : input.activityId,
    };
  }

  record(memberId: string, input: ServiceInput): Promise<ServiceWrite> {
    return this.call('service_record', { p_member: memberId, p_payload: this.payload(input) });
  }

  update(entryId: string, input: ServiceInput): Promise<ServiceWrite> {
    return this.call('service_update', { p_id: entryId, p_payload: this.payload(input) });
  }

  decide(entryId: string, state: 'approved' | 'rejected', reason: string | null): Promise<ServiceWrite> {
    return this.call('service_decide', { p_id: entryId, p_state: state, p_reason: reason });
  }
}

let cached: ServiceRepository | null = null;

export function getServiceRepository(): ServiceRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseServiceRepository(env) : new UnconfiguredServiceRepository();
  return cached;
}

export function setServiceRepository(repository: ServiceRepository | null): void {
  cached = repository;
}

/**
 * Today in Cairo as `YYYY-MM-DD`.
 *
 * The product stores timestamps in UTC and decides days in Cairo (AGENTS.md §7), so a form that opens on "today" opens
 * on Cairo's today — not on the browser's, which is a different day for two hours every evening.
 */
export function todayInCairo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The first day of the current Cairo year, for a period that starts at the year rather than at nothing. */
export function yearStartInCairo(now: Date = new Date()): string {
  return `${todayInCairo(now).slice(0, 4)}-01-01`;
}
