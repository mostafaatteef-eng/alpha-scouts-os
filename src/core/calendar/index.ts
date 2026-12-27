/**
 * The calendar: one list of the organisation's moments, and the conflicts that stop one being booked twice.
 *
 * The database answers three questions and this module carries the answers unchanged: what is in a window
 * (`calendar_range`), what would clash (`calendar_conflicts`), and what may be written (`calendar_save`, which asks the
 * same conflict question and refuses with a code). A refusal arrives as `{code, params}` (0070) and the screen writes
 * the sentence.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

/**
 * A kind of moment — «اجتماع», «نشاط», «مناسبة», «تدريب», and whatever the organisation adds next.
 *
 * The code is the database's (`calendar_kinds.code`); the words are the row's, so a fifth kind is a row an administrator
 * inserts and it appears in this form without a deployment.
 */
export type CalendarKind = string;

export interface CalendarKindOption {
  code: string;
  nameAr: string;
  nameEn: string | null;
  isActive: boolean;
}

/** Where a row came from: written here, or projected from a meeting or an activity. */
export type CalendarSource = 'manual' | 'meeting' | 'activity';

export type ConflictKind = 'unit' | 'leader' | 'place';

export interface CalendarEntry {
  id: string;
  kind: CalendarKind;
  source: CalendarSource;
  unitId: string | null;
  unitName: string | null;
  titleAr: string;
  titleEn: string | null;
  startsAt: string;
  endsAt: string | null;
  place: string | null;
  leaderId: string | null;
  leaderName: string | null;
  notes: string | null;
  cancelled: boolean;
  cancelReason: string | null;
  canManage: boolean;
}

export interface CalendarConflict {
  kind: ConflictKind;
  entryId: string;
  titleAr: string;
  startsAt: string;
  endsAt: string | null;
  place: string | null;
}

export interface CalendarUnit {
  id: string;
  nameAr: string;
  scope: string;
}

export interface CalendarPerson {
  id: string;
  nameAr: string;
}

export interface CalendarSettings {
  weekStart: number;
  dayStartHour: number;
  dayEndHour: number;
}

export const DEFAULT_SETTINGS: CalendarSettings = { weekStart: 6, dayStartHour: 8, dayEndHour: 21 };

/** What a form sends. Instants are ISO strings; the screen converts Cairo wall clock to UTC before calling this. */
export interface CalendarInput {
  kind: CalendarKind;
  titleAr: string;
  titleEn: string;
  startsAt: string;
  endsAt: string;
  unitId: string;
  leaderId: string;
  place: string;
  notes: string;
}

export const EMPTY_INPUT: CalendarInput = {
  kind: 'event',
  titleAr: '',
  titleEn: '',
  startsAt: '',
  endsAt: '',
  unitId: '',
  leaderId: '',
  place: '',
  notes: '',
};

/** A refusal as the database writes it: a code, and the values the sentence needs. */
export interface CalendarProblem {
  code: string;
  params: Record<string, string>;
}

export type CalendarReadFailure = 'not_configured' | 'no_session' | 'forbidden' | 'unknown';

export type CalendarRead<T> = { ok: true; data: T } | { ok: false; reason: CalendarReadFailure; messageKey: string };

export type CalendarWrite = { ok: true; entryId?: string } | { ok: false; problem: CalendarProblem };

export interface CalendarRepository {
  readonly isConfigured: boolean;
  settings(): Promise<CalendarRead<CalendarSettings>>;
  units(): Promise<CalendarRead<CalendarUnit[]>>;
  people(): Promise<CalendarRead<CalendarPerson[]>>;
  kinds(): Promise<CalendarRead<CalendarKindOption[]>>;
  range(from: string, to: string, unitId: string | null, includeCancelled: boolean): Promise<CalendarRead<CalendarEntry[]>>;
  conflicts(input: CalendarInput, excludeId: string | null): Promise<CalendarRead<CalendarConflict[]>>;
  save(input: CalendarInput, entryId: string | null): Promise<CalendarWrite>;
  cancel(entryId: string, reason: string): Promise<CalendarWrite>;
}

const failure = <T>(reason: CalendarReadFailure): CalendarRead<T> => ({
  ok: false,
  reason,
  messageKey: `calendar.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

export class UnconfiguredCalendarRepository implements CalendarRepository {
  readonly isConfigured = false;
  async settings() {
    return failure<CalendarSettings>('not_configured');
  }
  async units() {
    return failure<CalendarUnit[]>('not_configured');
  }
  async people() {
    return failure<CalendarPerson[]>('not_configured');
  }
  async kinds() {
    return failure<CalendarKindOption[]>('not_configured');
  }
  async range() {
    return failure<CalendarEntry[]>('not_configured');
  }
  async conflicts() {
    return failure<CalendarConflict[]>('not_configured');
  }
  async save(): Promise<CalendarWrite> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async cancel(): Promise<CalendarWrite> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
}

interface RangeRow {
  entry_id: string;
  kind: string;
  source: string;
  unit_id: string | null;
  unit_name_ar: string | null;
  title_ar: string;
  title_en: string | null;
  starts_at: string;
  ends_at: string | null;
  place: string | null;
  leader_id: string | null;
  leader_name: string | null;
  notes: string | null;
  cancelled: boolean;
  cancel_reason: string | null;
  can_manage: boolean;
}

export class SupabaseCalendarRepository implements CalendarRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const { data } = await db.auth.getSession();
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async settings(): Promise<CalendarRead<CalendarSettings>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('calendar_settings');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        weekStart: Number(body.week_start ?? DEFAULT_SETTINGS.weekStart),
        dayStartHour: Number(body.day_start_hour ?? DEFAULT_SETTINGS.dayStartHour),
        dayEndHour: Number(body.day_end_hour ?? DEFAULT_SETTINGS.dayEndHour),
      },
    };
  }

  async units(): Promise<CalendarRead<CalendarUnit[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_calendar_units');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as { unit_id: string; unit_name_ar: string; scope: string }[]).map((row) => ({
        id: row.unit_id,
        nameAr: row.unit_name_ar,
        scope: row.scope,
      })),
    };
  }

  async people(): Promise<CalendarRead<CalendarPerson[]>> {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('list_people', { p_organization: org.id });
    // A person who may read the calendar but not the people list (a unit leader) gets an empty picker rather than an
    // error: the rest of the form still works, and the leader is optional.
    if (error) return { ok: true, data: [] };
    return {
      ok: true,
      data: ((data ?? []) as { profile_id: string; name_ar: string }[]).map((row) => ({ id: row.profile_id, nameAr: row.name_ar })),
    };
  }

  async kinds(): Promise<CalendarRead<CalendarKindOption[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('calendar_kind_list');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as { code: string; name_ar: string; name_en: string | null; is_active: boolean }[]).map((row) => ({
        code: row.code,
        nameAr: row.name_ar,
        nameEn: row.name_en,
        isActive: row.is_active === true,
      })),
    };
  }

  async range(from: string, to: string, unitId: string | null, includeCancelled: boolean): Promise<CalendarRead<CalendarEntry[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('calendar_range', {
      p_from: from,
      p_to: to,
      p_unit: unitId,
      p_include_cancelled: includeCancelled,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as RangeRow[]).map((row) => ({
        id: row.entry_id,
        kind: row.kind as CalendarKind,
        source: row.source as CalendarSource,
        unitId: row.unit_id,
        unitName: row.unit_name_ar,
        titleAr: row.title_ar,
        titleEn: row.title_en,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        place: row.place,
        leaderId: row.leader_id,
        leaderName: row.leader_name,
        notes: row.notes,
        cancelled: row.cancelled === true,
        cancelReason: row.cancel_reason,
        canManage: row.can_manage === true,
      })),
    };
  }

  async conflicts(input: CalendarInput, excludeId: string | null): Promise<CalendarRead<CalendarConflict[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (input.startsAt === '') return { ok: true, data: [] };
    const { data, error } = await db.rpc('calendar_conflicts', {
      p_starts: input.startsAt,
      p_ends: input.endsAt === '' ? null : input.endsAt,
      p_unit: input.unitId === '' ? null : input.unitId,
      p_leader: input.leaderId === '' ? null : input.leaderId,
      p_place: input.place.trim() === '' ? null : input.place.trim(),
      p_exclude: excludeId,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as {
        conflict_kind: string; entry_id: string; title_ar: string; starts_at: string; ends_at: string | null; place: string | null;
      }[]).map((row) => ({
        kind: row.conflict_kind as ConflictKind,
        entryId: row.entry_id,
        titleAr: row.title_ar,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        place: row.place,
      })),
    };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<CalendarWrite> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc(fn, args);
    if (!error) {
      const body = (data ?? {}) as { entry_id?: string };
      return { ok: true, entryId: body.entry_id };
    }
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

  save(input: CalendarInput, entryId: string | null): Promise<CalendarWrite> {
    return this.call('calendar_save', {
      p_payload: {
        kind: input.kind,
        title_ar: input.titleAr,
        title_en: input.titleEn,
        starts_at: input.startsAt,
        ends_at: input.endsAt,
        unit_id: input.unitId,
        leader_id: input.leaderId,
        place: input.place,
        notes: input.notes,
      },
      p_id: entryId,
    });
  }

  cancel(entryId: string, reason: string): Promise<CalendarWrite> {
    return this.call('calendar_cancel', { p_id: entryId, p_reason: reason });
  }
}

let cached: CalendarRepository | null = null;

export function getCalendarRepository(): CalendarRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseCalendarRepository(env) : new UnconfiguredCalendarRepository();
  return cached;
}

export function setCalendarRepository(repository: CalendarRepository | null): void {
  cached = repository;
}
