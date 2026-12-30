/**
 * Guardians and family links (M04).
 *
 * A guardian is a person outside the organisation: a parent or a relative with a phone number and no account. The link
 * between a guardian and a member is the record the organisation acts on, so this module never guesses one:
 *
 *   * every list is scoped on the server by `app.member_in_scope`, and a row the caller may not see never arrives;
 *   * a refusal is a code and its parameters (`app.save_problem`), so the sentence lives in the locales;
 *   * the counters come from `app.guardians_summary`, one function for the screen, and the member total inside it is
 *     the registry's own `app.count_members` — two screens cannot disagree about how many members exist.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { generateActivationCode, hashActivationCode } from '../activation/code';

/** The four relations the product offers. A legacy value in the table is shown as it is stored. */
export type GuardianRelation = 'father' | 'mother' | 'guardian' | 'other';

export const RELATIONS: GuardianRelation[] = ['father', 'mother', 'guardian', 'other'];

export interface GuardiansSummary {
  members: number;
  guardians: number;
  links: number;
  withoutGuardian: number;
  exempt: number;
}

export interface GuardianRow {
  guardianId: string;
  fullName: string;
  phone: string;
  email: string | null;
  hasAccount: boolean;
  memberCount: number;
  /** The children's names as one line, in the order the registry writes a name. */
  memberNames: string;
}

export interface GuardianMember {
  memberId: string;
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  unitNameAr: string;
  stageNameAr: string;
  status: string;
  relation: string;
  isPrimary: boolean;
}

export interface GuardianDetail {
  guardianId: string;
  fullName: string;
  phone: string;
  email: string | null;
  hasAccount: boolean;
  members: GuardianMember[];
}

export interface MemberGuardianStatus {
  memberId: string;
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  unitNameAr: string;
  stageNameAr: string;
  status: string;
  guardianCount: number;
  exemptionReason: string | null;
}

export interface GuardianLinkInput {
  memberId: string;
  guardianId?: string | null;
  fullName?: string;
  phone?: string;
  email?: string;
  relation: GuardianRelation;
  primary: boolean;
}

/** A refusal as the database writes it: a code, and the values the sentence needs. */
export interface GuardianProblem {
  code: string;
  params: Record<string, string>;
}

/** Which control a refusal belongs under. A code with no field is shown above the form. */
export const PROBLEM_FIELD: Record<string, keyof GuardianLinkInput | 'reason' | null> = {
  guardian_name_required: 'fullName',
  guardian_phone_required: 'phone',
  guardian_phone_invalid: 'phone',
  guardian_phone_taken: 'phone',
  relation_invalid: 'relation',
  guardian_given_twice: null,
  already_linked: null,
  member_not_found: null,
  guardian_not_found: null,
  link_not_found: null,
  member_has_guardian: null,
  exemption_not_found: null,
  reason_required: 'reason',
};

export type GuardiansFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type GuardiansRead<T> =
  | { ok: true; data: T }
  | { ok: false; reason: GuardiansFailure; messageKey: string };

export type GuardiansWrite =
  | { ok: true; data: { guardianId?: string; memberId?: string } }
  | { ok: false; problem: GuardianProblem };

/** A guardian registered in one step carries his activation code back, once, for the administrator to hand over. */
export type GuardiansRegister =
  | { ok: true; data: { guardianId: string; memberId: string; code: string; expiresAt: string } }
  | { ok: false; problem: GuardianProblem };

/** One tab of the members area, as the server decided it. A tab with no row is not this module's to hide. */
export interface TabCapability {
  tabKey: string;
  visible: boolean;
}

export interface GuardiansRepository {
  readonly isConfigured: boolean;
  /** The tab bar's own answer, from `app.members_area_capabilities`. The screen never reads a permission code itself. */
  loadTabs(): Promise<GuardiansRead<TabCapability[]>>;
  loadSummary(): Promise<GuardiansRead<{ summary: GuardiansSummary; canWrite: boolean }>>;
  loadList(query: string): Promise<GuardiansRead<GuardianRow[]>>;
  loadDetail(guardianId: string): Promise<GuardiansRead<GuardianDetail>>;
  loadMembers(onlyWithout: boolean): Promise<GuardiansRead<MemberGuardianStatus[]>>;
  link(input: GuardianLinkInput): Promise<GuardiansWrite>;
  /** One call for the link and the code (0312): the code comes back for the screen to show once. */
  register(input: GuardianLinkInput): Promise<GuardiansRegister>;
  unlink(memberId: string, guardianId: string): Promise<GuardiansWrite>;
  /**
   * An activation code for a guardian (0324's sibling path, `app.issue_guardian_code`). The code is generated here and
   * only its hash is stored, exactly as the member's activation code is, so the plaintext exists in this process and on
   * the screen that shows it once - nowhere else.
   */
  issueCode(guardianId: string, validDays?: number): Promise<GuardiansRead<{ code: string; expiresAt: string }>>;
  setExemption(memberId: string, reason: string): Promise<GuardiansWrite>;
  clearExemption(memberId: string): Promise<GuardiansWrite>;
}

// The key is never built from a raw database code: `not_configured` is a reason, `notConfigured` is a key, and the
// difference is the raw Latin word that used to appear as the page heading in the no-backend state.
const FAILURE_KEY: Record<GuardiansFailure, string> = {
  not_configured: 'notConfigured',
  no_session: 'noSession',
  forbidden: 'forbidden',
  error: 'error',
};

const failure = (reason: GuardiansFailure): GuardiansRead<never> => ({
  ok: false,
  reason,
  messageKey: `guardians.states.${FAILURE_KEY[reason]}`,
});

const refused = (code: string): GuardiansWrite => ({ ok: false, problem: { code, params: {} } });

export class UnconfiguredGuardiansRepository implements GuardiansRepository {
  readonly isConfigured = false;
  async loadTabs() {
    return failure('not_configured');
  }
  async loadSummary() {
    return failure('not_configured');
  }
  async loadList() {
    return failure('not_configured');
  }
  async loadDetail() {
    return failure('not_configured');
  }
  async loadMembers() {
    return failure('not_configured');
  }
  async link() {
    return refused('not_configured');
  }
  async register(): Promise<GuardiansRegister> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async unlink() {
    return refused('not_configured');
  }
  async setExemption() {
    return refused('not_configured');
  }
  async clearExemption() {
    return refused('not_configured');
  }
  async issueCode(): Promise<GuardiansRead<{ code: string; expiresAt: string }>> {
    return { ok: false, reason: 'not_configured', messageKey: 'guardians.states.notConfigured' };
  }
}

interface SummaryBody {
  members?: number;
  guardians?: number;
  links?: number;
  without_guardian?: number;
  exempt?: number;
}

interface ListRow {
  guardian_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  has_account: boolean;
  member_count: number;
  member_names: string;
}

interface DetailBody {
  guardian_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  has_account: boolean;
  members?: {
    member_id: string;
    scout_code: string;
    first_name_ar: string;
    last_name_ar: string;
    unit_name_ar: string;
    stage_name_ar: string;
    status: string;
    relation: string;
    is_primary: boolean;
  }[];
}

interface StatusRow {
  member_id: string;
  scout_code: string;
  first_name_ar: string;
  last_name_ar: string;
  unit_name_ar: string;
  stage_name_ar: string;
  status: string;
  guardian_count: number;
  exemption_reason: string | null;
}

export class SupabaseGuardiansRepository implements GuardiansRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async context() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async loadTabs(): Promise<GuardiansRead<TabCapability[]>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');

    const { data, error } = await db.rpc('members_area_capabilities');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as { tab_key: string; visible: boolean }[]).map((row) => ({
        tabKey: row.tab_key,
        visible: row.visible === true,
      })),
    };
  }

  async loadSummary(): Promise<GuardiansRead<{ summary: GuardiansSummary; canWrite: boolean }>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const [summary, canWrite] = await Promise.all([
      db.rpc('guardians_summary', { p_organization: org.id }),
      db.rpc('has_permission', { p_permission: 'guardians.update', p_scope: null }),
    ]);
    if (summary.error) return failure(summary.error.code === '42501' ? 'forbidden' : 'error');

    const body = (summary.data ?? {}) as SummaryBody;
    return {
      ok: true,
      data: {
        summary: {
          members: Number(body.members ?? 0),
          guardians: Number(body.guardians ?? 0),
          links: Number(body.links ?? 0),
          withoutGuardian: Number(body.without_guardian ?? 0),
          exempt: Number(body.exempt ?? 0),
        },
        // The server decides; this only avoids offering a control that is known to be refused.
        canWrite: canWrite.error ? false : canWrite.data === true,
      },
    };
  }

  async loadList(query: string): Promise<GuardiansRead<GuardianRow[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('guardians_list', { p_organization: org.id, p_query: query.trim() || null });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as ListRow[]).map((row) => ({
        guardianId: row.guardian_id,
        fullName: row.full_name,
        phone: row.phone,
        email: row.email,
        hasAccount: row.has_account,
        memberCount: Number(row.member_count ?? 0),
        memberNames: row.member_names ?? '',
      })),
    };
  }

  async loadDetail(guardianId: string): Promise<GuardiansRead<GuardianDetail>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');

    const { data, error } = await db.rpc('guardian_detail', { p_guardian: guardianId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    const body = (data ?? null) as DetailBody | null;
    if (!body) return failure('error');
    return {
      ok: true,
      data: {
        guardianId: body.guardian_id,
        fullName: body.full_name,
        phone: body.phone,
        email: body.email,
        hasAccount: body.has_account,
        members: (body.members ?? []).map((member) => ({
          memberId: member.member_id,
          scoutCode: member.scout_code,
          firstNameAr: member.first_name_ar,
          lastNameAr: member.last_name_ar,
          unitNameAr: member.unit_name_ar,
          stageNameAr: member.stage_name_ar,
          status: member.status,
          relation: member.relation,
          isPrimary: member.is_primary,
        })),
      },
    };
  }

  async loadMembers(onlyWithout: boolean): Promise<GuardiansRead<MemberGuardianStatus[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('members_guardian_status', {
      p_organization: org.id,
      p_only_without: onlyWithout,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as StatusRow[]).map((row) => ({
        memberId: row.member_id,
        scoutCode: row.scout_code,
        firstNameAr: row.first_name_ar,
        lastNameAr: row.last_name_ar,
        unitNameAr: row.unit_name_ar,
        stageNameAr: row.stage_name_ar,
        status: row.status,
        guardianCount: Number(row.guardian_count ?? 0),
        exemptionReason: row.exemption_reason,
      })),
    };
  }

  async link(input: GuardianLinkInput): Promise<GuardiansWrite> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');

    const { data, error } = await db.rpc('guardian_link', {
      p_member: input.memberId,
      p_guardian_id: input.guardianId ?? null,
      p_full_name: input.guardianId ? null : (input.fullName ?? ''),
      p_phone: input.guardianId ? null : (input.phone ?? ''),
      p_email: input.guardianId ? null : (input.email ?? ''),
      p_relation: input.relation,
      p_make_primary: input.primary,
    });
    if (error) return { ok: false, problem: toProblem(error) };

    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { guardianId: String(body.guardian_id ?? ''), memberId: String(body.member_id ?? '') } };
  }

  /**
   * Registers a guardian and issues his activation code in one call (0312).
   *
   * The code is made here and its hash is what travels: the plaintext is shown once on the screen and is
   * stored nowhere, which is the rule the member path has kept since 0029. The two calls this replaces could
   * disagree — a link with no code, or a slip for a code that was never issued — and now they cannot.
   */
  async register(input: GuardianLinkInput): Promise<GuardiansRegister> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };

    const code = generateActivationCode();
    const hash = await hashActivationCode(code);
    const { data, error } = await db.rpc('register_guardian', {
      p_member: input.memberId,
      p_full_name: input.fullName ?? '',
      p_phone: input.phone ?? '',
      p_code_hash: hash,
      p_email: input.email ?? null,
      p_relation: input.relation,
      p_make_primary: input.primary,
    });
    if (error) return { ok: false, problem: toProblem(error) };

    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        guardianId: String(body.guardian_id ?? ''),
        memberId: String(body.member_id ?? ''),
        code,
        expiresAt: String(body.expires_at ?? ''),
      },
    };
  }

  /**
   * An activation code for a guardian. The plaintext is generated here, hashed here, and the hash is what is stored
   * (`app.issue_guardian_code`, 0317); the guardian redeems the code with his phone on the activation page and the
   * account is linked to him there. Nothing is written to `auth.users` from this path.
   */
  async issueCode(guardianId: string, validDays = 7): Promise<GuardiansRead<{ code: string; expiresAt: string }>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return { ok: false, reason: 'no_session', messageKey: 'guardians.states.noSession' };

    const code = generateActivationCode();
    const hash = await hashActivationCode(code);
    const { data, error } = await db.rpc('issue_guardian_code', {
      p_guardian: guardianId,
      p_code_hash: hash,
      p_delivery: 'guardian_message',
      p_valid_days: validDays,
    });
    if (error) return { ok: false, reason: 'error', messageKey: 'guardians.states.error' };

    const body = (data ?? {}) as Record<string, unknown> | Record<string, unknown>[];
    const row = (Array.isArray(body) ? body[0] : body) ?? {};
    return { ok: true, data: { code, expiresAt: String(row.expires_at ?? '') } };
  }

  async unlink(memberId: string, guardianId: string): Promise<GuardiansWrite> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');

    const { data, error } = await db.rpc('guardian_unlink', { p_member: memberId, p_guardian: guardianId });
    if (error) return { ok: false, problem: toProblem(error) };

    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { memberId: String(body.member_id ?? memberId) } };
  }

  async setExemption(memberId: string, reason: string): Promise<GuardiansWrite> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');

    const { data, error } = await db.rpc('member_guardian_exemption_set', { p_member: memberId, p_reason: reason });
    if (error) return { ok: false, problem: toProblem(error) };

    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { memberId: String(body.member_id ?? memberId) } };
  }

  async clearExemption(memberId: string): Promise<GuardiansWrite> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');

    const { data, error } = await db.rpc('member_guardian_exemption_clear', { p_member: memberId });
    if (error) return { ok: false, problem: toProblem(error) };

    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { memberId: String(body.member_id ?? memberId) } };
  }
}

/** `message` is the code, `details` is its parameters as JSON: the database refuses, the screen explains. */
function toProblem(error: { message: string; details?: string | null }): GuardianProblem {
  let params: Record<string, string> = {};
  try {
    const parsed = JSON.parse(error.details ?? '{}') as Record<string, string> | null;
    params = parsed ?? {};
  } catch {
    params = {};
  }
  return { code: error.message, params };
}

let cached: GuardiansRepository | null = null;

export function getGuardiansRepository(): GuardiansRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseGuardiansRepository(env) : new UnconfiguredGuardiansRepository();
  return cached;
}

/** Test and preview seam: replace the repository without touching the environment. */
export function setGuardiansRepository(repository: GuardiansRepository | null): void {
  cached = repository;
}
