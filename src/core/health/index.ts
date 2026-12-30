/**
 * Health and safety (M17): one member's medical record, and the register of incidents.
 *
 * Four rules this module refuses to break, because the data is a child's:
 *
 *  * **the module answers for itself.** `app.health_capabilities()` (0105) says what this account may do here, using
 *    the same expressions the write functions use. The screens draw what the server says, and the server asks again
 *    when a button is pressed. The shell's own menu answer is not asked to mean "health" — it does not have a key for
 *    this area yet, and a screen that read one anyway would be a second opinion about authorization.
 *  * **a refusal is a code.** Every refusal arrives as a code and its parameters (`app.save_problem`), and the screen
 *    translates `health.problem.<code>`. A wording change is an edit in the locales, never in SQL.
 *  * **nothing is computed here.** The coverage number, the "has a record" flag and the register come back from the
 *    server, which holds the one definition of each. A screen that counted rows of its own would eventually disagree
 *    with the alert above it.
 *  * **an unknown value is not a zero.** A failed read is reported as failed, and the screen says «مش معروف» rather
 *    than printing 0 — the defect the owner named after two screens showed a false zero.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

/** The eight types the database accepts, in the order a first aider reads them. */
export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];

export interface HealthCapabilities {
  /** May read a member's medical record. The safety officer's authority. */
  view: boolean;
  /** May change a member's medical record. */
  write: boolean;
  /** May record an incident — and read the register of the members this account can reach. The unit leader's authority. */
  report: boolean;
}

export interface HealthMember {
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  firstNameEn: string | null;
  lastNameEn: string | null;
  unitNameAr: string;
  unitNameEn: string | null;
  stageNameAr: string;
  stageNameEn: string | null;
}

export interface HealthRecord {
  memberId: string;
  /** Whether a row exists at all. A row whose five fields are empty is still "not recorded" for the coverage alert. */
  recorded: boolean;
  member: HealthMember;
  bloodType: string | null;
  allergies: string | null;
  conditions: string | null;
  medication: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  updatedAt: string | null;
}

export interface HealthRecordInput {
  blood_type: string;
  allergies: string;
  conditions: string;
  medication: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
}

export interface IncidentKind {
  code: string;
  nameAr: string;
  nameEn: string;
}

export interface IncidentRow {
  id: string;
  memberId: string;
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  firstNameEn: string | null;
  lastNameEn: string | null;
  unitNameAr: string;
  stageNameAr: string;
  kindCode: string;
  kindNameAr: string;
  kindNameEn: string;
  occurredOn: string;
  description: string;
  actionTaken: string | null;
  reportedByName: string | null;
  reportedAt: string;
}

export interface IncidentInput {
  member_id: string;
  kind_code: string;
  occurred_on: string;
  description: string;
  action_taken: string;
}

export interface CoverageRow {
  memberId: string;
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  firstNameEn: string | null;
  lastNameEn: string | null;
  unitNameAr: string;
  stageNameAr: string;
}

export interface Coverage {
  members: number;
  withRecord: number;
  missing: number;
  rows: CoverageRow[];
  truncated: boolean;
}

export interface MemberChoice {
  memberId: string;
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  firstNameEn: string | null;
  lastNameEn: string | null;
  unitNameAr: string;
  stageNameAr: string;
  hasRecord: boolean;
}

export interface HealthProblem {
  code: string;
  params: Record<string, string>;
}

/** Which control a refusal belongs under, on the record form. A code with no field is shown above the form. */
export const RECORD_PROBLEM_FIELD: Record<string, keyof HealthRecordInput | null> = {
  blood_type_invalid: 'blood_type',
  emergency_phone_invalid: 'emergency_contact_phone',
  member_not_found: null,
  not_configured: null,
  no_session: null,
};

/** Which control a refusal belongs under, on the incident form. */
export const INCIDENT_PROBLEM_FIELD: Record<string, keyof IncidentInput | null> = {
  incident_member_required: 'member_id',
  incident_kind_invalid: 'kind_code',
  incident_date_required: 'occurred_on',
  incident_date_invalid: 'occurred_on',
  incident_date_future: 'occurred_on',
  incident_description_required: 'description',
  member_not_found: 'member_id',
  not_configured: null,
  no_session: null,
};

export type HealthFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type Read<T> = { ok: true; data: T } | { ok: false; reason: HealthFailure; messageKey: string };
export type Write<T> = { ok: true; data: T } | { ok: false; problem: HealthProblem };

const failure = <T,>(reason: HealthFailure): Read<T> => ({
  ok: false,
  reason,
  messageKey: `health.states.${reason}`,
});

/** A refusal arrives as the message with its values in the detail, which is how `app.save_problem` writes it. */
function problemOf(error: { message?: string; details?: string; code?: string }): HealthProblem {
  const message = error.message ?? 'error';
  let params: Record<string, string> = {};
  if (error.details) {
    try {
      const parsed = JSON.parse(error.details) as Record<string, unknown>;
      params = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value)]));
    } catch {
      params = {};
    }
  }
  return { code: message, params };
}

const text = (value: unknown): string | null => (value === null || value === undefined || value === '' ? null : String(value));

interface RecordBody {
  member_id: string;
  recorded: boolean;
  member: Record<string, unknown>;
  blood_type: string | null;
  allergies: string | null;
  conditions: string | null;
  medication: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  updated_at: string | null;
}

function toRecord(body: RecordBody): HealthRecord {
  const member = body.member ?? {};
  return {
    memberId: String(body.member_id ?? ''),
    recorded: body.recorded === true,
    member: {
      scoutCode: String(member.scout_code ?? ''),
      firstNameAr: String(member.first_name_ar ?? ''),
      lastNameAr: String(member.last_name_ar ?? ''),
      firstNameEn: text(member.first_name_en),
      lastNameEn: text(member.last_name_en),
      unitNameAr: String(member.unit_name_ar ?? ''),
      unitNameEn: text(member.unit_name_en),
      stageNameAr: String(member.stage_name_ar ?? ''),
      stageNameEn: text(member.stage_name_en),
    },
    bloodType: text(body.blood_type),
    allergies: text(body.allergies),
    conditions: text(body.conditions),
    medication: text(body.medication),
    emergencyContactName: text(body.emergency_contact_name),
    emergencyContactPhone: text(body.emergency_contact_phone),
    updatedAt: text(body.updated_at),
  };
}

interface IncidentBody {
  id: string;
  member_id: string;
  scout_code: string;
  first_name_ar: string;
  last_name_ar: string;
  first_name_en: string | null;
  last_name_en: string | null;
  unit_name_ar: string;
  stage_name_ar: string;
  kind_code: string;
  kind_name_ar: string;
  kind_name_en: string;
  occurred_on: string;
  description: string;
  action_taken: string | null;
  reported_by_name: string | null;
  reported_at: string;
}

function toIncident(row: IncidentBody): IncidentRow {
  return {
    id: row.id,
    memberId: row.member_id,
    scoutCode: row.scout_code,
    firstNameAr: row.first_name_ar,
    lastNameAr: row.last_name_ar,
    firstNameEn: row.first_name_en,
    lastNameEn: row.last_name_en,
    unitNameAr: row.unit_name_ar,
    stageNameAr: row.stage_name_ar,
    kindCode: row.kind_code,
    kindNameAr: row.kind_name_ar,
    kindNameEn: row.kind_name_en,
    occurredOn: row.occurred_on,
    description: row.description,
    actionTaken: row.action_taken,
    reportedByName: row.reported_by_name,
    reportedAt: row.reported_at,
  };
}

export interface HealthRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<Read<HealthCapabilities>>;
  record(memberId: string): Promise<Read<HealthRecord>>;
  saveRecord(memberId: string, input: HealthRecordInput): Promise<Write<HealthRecord>>;
  incidents(memberId: string | null, kind: string | null): Promise<Read<IncidentRow[]>>;
  recordIncident(input: IncidentInput): Promise<Write<{ id: string }>>;
  coverage(): Promise<Read<Coverage>>;
  members(query: string): Promise<Read<MemberChoice[]>>;
  kinds(): Promise<Read<IncidentKind[]>>;
}

export class UnconfiguredHealthRepository implements HealthRepository {
  readonly isConfigured = false;
  async capabilities() { return failure<HealthCapabilities>('not_configured'); }
  async record() { return failure<HealthRecord>('not_configured'); }
  async saveRecord() { return { ok: false as const, problem: { code: 'not_configured', params: {} } }; }
  async incidents() { return failure<IncidentRow[]>('not_configured'); }
  async recordIncident() { return { ok: false as const, problem: { code: 'not_configured', params: {} } }; }
  async coverage() { return failure<Coverage>('not_configured'); }
  async members() { return failure<MemberChoice[]>('not_configured'); }
  async kinds() { return failure<IncidentKind[]>('not_configured'); }
}

export class SupabaseHealthRepository implements HealthRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async context() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async capabilities(): Promise<Read<HealthCapabilities>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('health_capabilities');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: { view: body.view === true, write: body.write === true, report: body.report === true },
    };
  }

  async record(memberId: string): Promise<Read<HealthRecord>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('member_health_read', { p_member: memberId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: toRecord(data as RecordBody) };
  }

  async saveRecord(memberId: string, input: HealthRecordInput): Promise<Write<HealthRecord>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc('member_health_write', { p_member: memberId, p_record: input });
    if (error) return { ok: false, problem: problemOf(error) };
    return { ok: true, data: toRecord(data as RecordBody) };
  }

  async incidents(memberId: string | null, kind: string | null): Promise<Read<IncidentRow[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('health_incidents_list', {
      p_organization: org.id,
      p_member: memberId,
      p_kind: kind,
      p_limit: 100,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: ((data ?? []) as IncidentBody[]).map(toIncident) };
  }

  async recordIncident(input: IncidentInput): Promise<Write<{ id: string }>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc('health_incident_write', { p_payload: input });
    if (error) return { ok: false, problem: problemOf(error) };
    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { id: String(body.id ?? '') } };
  }

  async coverage(): Promise<Read<Coverage>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('health_coverage', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    const rows = (body.rows ?? []) as Record<string, unknown>[];
    return {
      ok: true,
      data: {
        members: Number(body.members ?? 0),
        withRecord: Number(body.with_record ?? 0),
        missing: Number(body.missing ?? 0),
        truncated: body.truncated === true,
        rows: rows.map((row) => ({
          memberId: String(row.member_id ?? ''),
          scoutCode: String(row.scout_code ?? ''),
          firstNameAr: String(row.first_name_ar ?? ''),
          lastNameAr: String(row.last_name_ar ?? ''),
          firstNameEn: text(row.first_name_en),
          lastNameEn: text(row.last_name_en),
          unitNameAr: String(row.unit_name_ar ?? ''),
          stageNameAr: String(row.stage_name_ar ?? ''),
        })),
      },
    };
  }

  async members(query: string): Promise<Read<MemberChoice[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('health_members', {
      p_organization: org.id,
      p_query: query.trim() || null,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        memberId: String(row.member_id ?? ''),
        scoutCode: String(row.scout_code ?? ''),
        firstNameAr: String(row.first_name_ar ?? ''),
        lastNameAr: String(row.last_name_ar ?? ''),
        firstNameEn: text(row.first_name_en),
        lastNameEn: text(row.last_name_en),
        unitNameAr: String(row.unit_name_ar ?? ''),
        stageNameAr: String(row.stage_name_ar ?? ''),
        hasRecord: row.has_record === true,
      })),
    };
  }

  async kinds(): Promise<Read<IncidentKind[]>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db
      .from('health_incident_kinds')
      .select('code,name_ar,name_en,sort_order')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        code: String(row.code ?? ''),
        nameAr: String(row.name_ar ?? ''),
        nameEn: String(row.name_en ?? ''),
      })),
    };
  }
}

let cached: HealthRepository | null = null;

export function getHealthRepository(): HealthRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseHealthRepository(env) : new UnconfiguredHealthRepository();
  return cached;
}

export function setHealthRepository(repository: HealthRepository | null): void {
  cached = repository;
}
