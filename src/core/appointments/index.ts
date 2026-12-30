/**
 * Appointments: who holds which post, where, and for how long.
 *
 * The permission an appointment carries is not stored here — it is derived in the database from the
 * appointment itself, so ending one takes effect on the next permission check rather than after a sweep.
 * This layer reads and writes the appointment; it never decides what an appointment means.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { getPermissionRepository, type PermissionScope } from '../permissions';

export type ScopeType = 'organization' | 'section' | 'unit';

export interface Appointment {
  appointmentId: string;
  profileId: string;
  personNameAr: string;
  personNameEn: string | null;
  positionCode: string;
  positionTitleAr: string | null;
  positionTitleEn: string | null;
  roleCode: string | null;
  scopeType: ScopeType;
  scopeId: string | null;
  scopeNameAr: string | null;
  scopeNameEn: string | null;
  startsOn: string;
  endsOn: string | null;
  isActive: boolean;
  endedReason: string | null;
}

export interface Person {
  profileId: string;
  nameAr: string;
  nameEn: string | null;
  accountStatus: string;
}

export interface Position {
  code: string;
  titleAr: string | null;
  titleEn: string | null;
  roleCode: string;
  level: string | null;
}

export interface AppointmentInput {
  profileId: string;
  positionCode: string;
  scopeType: ScopeType;
  scopeId: string | null;
  startsOn: string;
  endsOn: string | null;
  reason: string;
}

export type AppointmentsFailure = 'not_configured' | 'no_session' | 'error' | 'forbidden';

export type AppointmentsResult =
  | {
      ok: true;
      appointments: Appointment[];
      people: Person[];
      positions: Position[];
      /** "May they appoint anywhere?" — for the way in, not for a decision. */
      canAssign: boolean;
      /** "May they appoint in this node?" — the question the row and the form ask. */
      canAssignAt(scope: PermissionScope): boolean;
    }
  | { ok: false; reason: AppointmentsFailure; messageKey: string };

export type WriteOutcome = { ok: true } | { ok: false; reason: 'forbidden' | 'error' | 'not_configured'; message: string };

export interface AppointmentsRepository {
  readonly isConfigured: boolean;
  load(includeEnded: boolean): Promise<AppointmentsResult>;
  create(input: AppointmentInput): Promise<WriteOutcome>;
  end(appointmentId: string, reason: string): Promise<WriteOutcome>;
}

const NOT_CONFIGURED: WriteOutcome = { ok: false, reason: 'not_configured', message: 'appointments.states.notConfigured' };

interface AppointmentRow {
  appointment_id: string;
  profile_id: string;
  person_name_ar: string;
  person_name_en: string | null;
  position_code: string | null;
  position_title_ar: string | null;
  position_title_en: string | null;
  role_code: string | null;
  scope_type: string;
  scope_id: string | null;
  scope_name_ar: string | null;
  scope_name_en: string | null;
  starts_on: string;
  ends_on: string | null;
  is_active: boolean;
  ended_reason: string | null;
}

export class UnconfiguredAppointmentsRepository implements AppointmentsRepository {
  readonly isConfigured = false;
  async load(): Promise<AppointmentsResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'appointments.states.notConfigured' };
  }
  async create(): Promise<WriteOutcome> {
    return NOT_CONFIGURED;
  }
  async end(): Promise<WriteOutcome> {
    return NOT_CONFIGURED;
  }
}

export class SupabaseAppointmentsRepository implements AppointmentsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async organisation() {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { db, org: null, session: false as const };
    const { data: org } = await db
      .from('organizations')
      .select('id')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    return { db, org, session: true as const };
  }

  async load(includeEnded: boolean): Promise<AppointmentsResult> {
    const { db, org, session } = await this.organisation();
    if (!session) return { ok: false, reason: 'no_session', messageKey: 'appointments.states.noSession' };
    if (!org) {
      return { ok: true, appointments: [], people: [], positions: [], canAssign: false, canAssignAt: () => false };
    }

    const [list, people, positions, permissions] = await Promise.all([
      db.rpc('list_appointments', { p_organization: org.id, p_include_ended: includeEnded }),
      db.rpc('list_people', { p_organization: org.id }),
      db.rpc('appointable_positions', { p_organization: org.id }),
      getPermissionRepository().load(),
    ]);
    if (list.error || people.error || positions.error) {
      return { ok: false, reason: 'error', messageKey: 'appointments.states.error' };
    }

    return {
      ok: true,
      appointments: ((list.data ?? []) as AppointmentRow[]).map((r) => ({
        appointmentId: r.appointment_id,
        profileId: r.profile_id,
        personNameAr: r.person_name_ar,
        personNameEn: r.person_name_en,
        positionCode: r.position_code ?? '',
        positionTitleAr: r.position_title_ar,
        positionTitleEn: r.position_title_en,
        roleCode: r.role_code,
        scopeType: r.scope_type as ScopeType,
        scopeId: r.scope_id,
        scopeNameAr: r.scope_name_ar,
        scopeNameEn: r.scope_name_en,
        startsOn: r.starts_on,
        endsOn: r.ends_on,
        isActive: r.is_active,
        endedReason: r.ended_reason,
      })),
      people: ((people.data ?? []) as { profile_id: string; name_ar: string; name_en: string | null; account_status: string }[]).map(
        (p) => ({ profileId: p.profile_id, nameAr: p.name_ar, nameEn: p.name_en, accountStatus: p.account_status }),
      ),
      positions: ((positions.data ?? []) as { code: string; title_ar: string | null; title_en: string | null; role_code: string; level: string | null }[]).map(
        (p) => ({ code: p.code, titleAr: p.title_ar, titleEn: p.title_en, roleCode: p.role_code, level: p.level }),
      ),
      // "Held anywhere": the way in. Each row and each chosen scope asks the narrower question below.
      canAssign: permissions.canAnywhere('organization.assign'),
      canAssignAt: (scope) => permissions.can('organization.assign', scope),
    };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<WriteOutcome> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { ok: false, reason: 'not_configured', message: 'appointments.states.noSession' };
    const { error } = await db.rpc(fn, args);
    if (!error) return { ok: true };
    if (error.code === '42501' || /permission|not allowed/i.test(error.message)) {
      return { ok: false, reason: 'forbidden', message: 'appointments.writes.forbidden' };
    }
    // The database's own sentences are the useful ones here: "archived", "already has a holder",
    // "no role". Showing a generic failure would hide exactly what the operator has to change.
    return { ok: false, reason: 'error', message: error.message };
  }

  create(input: AppointmentInput): Promise<WriteOutcome> {
    return this.call('create_appointment', {
      p_profile: input.profileId,
      p_position_code: input.positionCode,
      p_scope_type: input.scopeType,
      p_scope_id: input.scopeId,
      p_starts_on: input.startsOn,
      p_ends_on: input.endsOn,
      p_reason: input.reason,
    });
  }

  end(appointmentId: string, reason: string): Promise<WriteOutcome> {
    return this.call('end_appointment', { p_id: appointmentId, p_reason: reason });
  }
}

let cached: AppointmentsRepository | null = null;

export function getAppointmentsRepository(): AppointmentsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseAppointmentsRepository(env) : new UnconfiguredAppointmentsRepository();
  return cached;
}

/** Test seam: replace the repository without touching the environment. */
export function setAppointmentsRepository(repository: AppointmentsRepository | null): void {
  cached = repository;
}
