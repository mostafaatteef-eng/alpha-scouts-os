/**
 * Adding a member, and editing one.
 *
 * The form holds what a person types; the database holds the rules. Every refusal comes back as a code and its
 * parameters (`app.save_problem`), so this module's job is to carry them through unchanged and let the screen write the
 * sentence. A client-side rule that mirrors a database rule is a second source of truth, and the two drift: the only
 * checks here are the ones that decide which control to draw.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { classifyFailure, failureKey, type FailureKind } from '../errors';

export interface MemberFormValues {
  first_name_ar: string;
  father_name_ar: string;
  grandfather_name_ar: string;
  last_name_ar: string;
  first_name_en: string;
  father_name_en: string;
  grandfather_name_en: string;
  last_name_en: string;
  gender: 'male' | 'female';
  birth_date: string;
  stage_id: string;
  unit_id: string;
  status: string;
  joined_on: string;
  school: string;
  notes: string;
  guardian_name: string;
  guardian_phone: string;
  guardian_email: string;
  guardian_relation: string;
}

export interface MemberStage {
  id: string;
  code: string;
  name_ar: string;
  gender: string;
}

export interface MemberUnit {
  id: string;
  code: string;
  name_ar: string;
  stage_id: string;
  section_name_ar: string;
  capacity: number;
  active_members: number;
}

export interface MemberStructure {
  stages: MemberStage[];
  units: MemberUnit[];
}

export interface MemberRecord extends MemberFormValues {
  member_id: string;
  scout_code: string;
}

export interface MemberSaved {
  memberId: string;
  scoutCode: string;
  created: boolean;
}

/** A refusal as the database writes it: a code, and the values the sentence needs. */
export interface MemberProblem {
  code: string;
  params: Record<string, string>;
}

export type MemberRead<T> =
  | { ok: true; data: T }
  | { ok: false; reason: FailureKind; messageKey: string };

/** How a member entered the register: through an application, or added directly. */
export type MemberOrigin = { ok: true; kind: 'admission' | 'direct' } | { ok: false };

export interface MemberRepository {
  readonly isConfigured: boolean;
  /**
   * Did an application produce this member?
   *
   * Derived from the decisions table by the database (0413), never stored: a flag would drift away from the decisions
   * the first time one was added or removed. Optional on the interface so a screen that does not ask is not forced to
   * answer, and so an unreadable answer stays "unknown" rather than becoming "no application".
   */
  origin?(memberId: string): Promise<MemberOrigin>;
  read(memberId: string | null): Promise<
    MemberRead<{ member: MemberRecord | null; structure: MemberStructure; can: { create: boolean; update: boolean } }>
  >;
  save(values: MemberFormValues, memberId: string | null): Promise<{ ok: true; data: MemberSaved } | { ok: false; problem: MemberProblem }>;
}

export const EMPTY_MEMBER: MemberFormValues = {
  first_name_ar: '',
  father_name_ar: '',
  grandfather_name_ar: '',
  last_name_ar: '',
  first_name_en: '',
  father_name_en: '',
  grandfather_name_en: '',
  last_name_en: '',
  gender: 'male',
  birth_date: '',
  stage_id: '',
  unit_id: '',
  status: 'active',
  joined_on: '',
  school: '',
  notes: '',
  guardian_name: '',
  guardian_phone: '',
  guardian_email: '',
  guardian_relation: '',
};

/** Which control the refusal belongs under. A code with no field is shown above the buttons. */
export const PROBLEM_FIELD: Record<string, keyof MemberFormValues | null> = {
  first_name_required: 'first_name_ar',
  father_name_required: 'father_name_ar',
  grandfather_name_required: 'grandfather_name_ar',
  last_name_required: 'last_name_ar',
  gender_invalid: 'gender',
  birth_date_required: 'birth_date',
  birth_date_format: 'birth_date',
  birth_date_invalid: 'birth_date',
  joined_on_format: 'joined_on',
  status_unknown: 'status',
  stage_required: 'stage_id',
  stage_not_found: 'stage_id',
  unit_required: 'unit_id',
  unit_not_found: 'unit_id',
  unit_not_in_stage: 'unit_id',
  gender_not_stage: 'stage_id',
  gender_not_unit: 'unit_id',
  unit_full: 'unit_id',
  scout_code_format: null,
  scout_code_taken: null,
  guardian_name_required: 'guardian_name',
  guardian_phone_required: 'guardian_phone',
  guardian_relation_required: 'guardian_relation',
  guardian_phone_invalid: 'guardian_phone',
  member_not_found: null,
  member_missing: null,
};

const failure = (reason: FailureKind): MemberRead<never> => ({
  ok: false,
  reason,
  messageKey: failureKey('members.form.errors', reason),
});

export class UnconfiguredMemberRepository implements MemberRepository {
  readonly isConfigured = false;
  async origin(): Promise<MemberOrigin> {
    return { ok: false };
  }
  async read(_memberId: string | null) {
    return failure('not_configured');
  }
  async save() {
    return { ok: false as const, problem: { code: 'not_configured', params: {} } };
  }
}

/** The row shape `org_chart` returns; only the unit columns are read here. */
interface OrgChartRow {
  section_name_ar: string | null;
  stage_id: string | null;
  unit_id: string | null;
  unit_code: string | null;
  unit_name_ar: string | null;
  unit_capacity: number | null;
  active_members: number | null;
}

export class SupabaseMemberRepository implements MemberRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async read(memberId: string | null): Promise<
    MemberRead<{ member: MemberRecord | null; structure: MemberStructure; can: { create: boolean; update: boolean } }>
  > {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    // The permission is asked of the database, before the form is drawn: filling a form and being refused at the end
    // is the same defect as a button that cannot work.
    const [stages, chart, member, mayCreate, mayUpdate] = await Promise.all([
      db.from('scout_stages').select('id, code, name_ar, gender, sort_order').eq('organization_id', org.id).order('sort_order'),
      db.rpc('org_chart', { p_organization: org.id }),
      memberId ? db.rpc('member_for_edit', { p_member: memberId }) : Promise.resolve({ data: null, error: null }),
      db.rpc('has_permission', { p_permission: 'members.create', p_scope: null }),
      db.rpc('has_permission', { p_permission: 'members.update', p_scope: null }),
    ]);

    if (stages.error) return failure(classifyFailure(stages.error));
    if (chart.error) return failure(classifyFailure(chart.error));
    if (memberId && member.error) return failure(classifyFailure(member.error));

    const units = ((chart.data ?? []) as OrgChartRow[])
      .filter((row) => row.unit_id)
      .map((row) => ({
        id: row.unit_id as string,
        code: row.unit_code ?? '',
        name_ar: row.unit_name_ar ?? '',
        stage_id: row.stage_id ?? '',
        section_name_ar: row.section_name_ar ?? '',
        capacity: Number(row.unit_capacity ?? 0),
        active_members: Number(row.active_members ?? 0),
      }));

    const body = (member.data ?? null) as Record<string, unknown> | null;
    return {
      ok: true,
      data: {
        member: body
          ? ({
              member_id: String(body.member_id),
              scout_code: String(body.scout_code ?? ''),
              first_name_ar: String(body.first_name_ar ?? ''),
              father_name_ar: String(body.father_name_ar ?? ''),
              grandfather_name_ar: String(body.grandfather_name_ar ?? ''),
              last_name_ar: String(body.last_name_ar ?? ''),
              first_name_en: String(body.first_name_en ?? ''),
              father_name_en: String(body.father_name_en ?? ''),
              grandfather_name_en: String(body.grandfather_name_en ?? ''),
              last_name_en: String(body.last_name_en ?? ''),
              gender: (body.gender === 'female' ? 'female' : 'male') as 'male' | 'female',
              birth_date: String(body.birth_date ?? ''),
              stage_id: String(body.stage_id ?? ''),
              unit_id: String(body.unit_id ?? ''),
              status: String(body.status ?? 'active'),
              joined_on: String(body.joined_on ?? ''),
              school: String(body.school ?? ''),
              notes: String(body.notes ?? ''),
              guardian_name: String(body.guardian_name ?? ''),
              guardian_phone: String(body.guardian_phone ?? ''),
              guardian_email: String(body.guardian_email ?? ''),
              guardian_relation: String(body.guardian_relation ?? ''),
            } satisfies MemberRecord)
          : null,
        can: { create: mayCreate.data === true, update: mayUpdate.data === true },
        structure: {
          stages: ((stages.data ?? []) as { id: string; code: string; name_ar: string; gender: string }[]).map((row) => ({
            id: row.id,
            code: row.code,
            name_ar: row.name_ar,
            gender: row.gender,
          })),
          units,
        },
      },
    };
  }

  async origin(memberId: string): Promise<MemberOrigin> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false };
    const { data, error } = await db.rpc('member_origin', { p_member: memberId });
    if (error) return { ok: false };
    return data === 'admission' || data === 'direct' ? { ok: true, kind: data } : { ok: false };
  }

  async save(values: MemberFormValues, memberId: string | null) {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return { ok: false as const, problem: { code: 'no_session', params: {} } };
    if (!org) return { ok: false as const, problem: { code: 'not_configured', params: {} } };

    const { data, error } = await db.rpc('members_save', {
      p_organization: org.id,
      p_member: values,
      p_member_id: memberId,
    });

    if (error) {
      // `message` is the code, `detail` is its parameters as JSON: the database refuses, the screen explains.
      let params: Record<string, string> = {};
      try {
        const parsed = JSON.parse(error.details ?? '{}') as Record<string, string>;
        params = parsed ?? {};
      } catch {
        params = {};
      }
      return { ok: false as const, problem: { code: error.message, params } };
    }

    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true as const,
      data: {
        memberId: String(body.member_id ?? ''),
        scoutCode: String(body.scout_code ?? ''),
        created: Boolean(body.created),
      },
    };
  }
}

let repository: MemberRepository | null = null;

export function getMemberRepository(): MemberRepository {
  if (repository) return repository;
  const env = readAuthEnv();
  repository = isAuthConfigured(env) ? new SupabaseMemberRepository(env) : new UnconfiguredMemberRepository();
  return repository;
}

export function setMemberRepository(next: MemberRepository | null): void {
  repository = next;
}
