/**
 * Guardian consents (M09).
 *
 * Two repositories, because there are two people here and they must not share a door:
 *
 *   * `ConsentsRepository` is staff work — the register of members and their consent state, the wording in force,
 *     issuing the link, recording a form the guardian signed on paper, and withdrawing. It runs with the session.
 *   * `ConsentLinkRepository` is the guardian's own path — no session, no account, one token that opens one member's
 *     form and records one answer. It is deliberately a separate class: a public page that could call the register
 *     would be one mistake away from showing every family's answers.
 *
 * A refusal is a code and its values (`app.save_problem`), so the sentence lives in the locales and the screen never
 * invents one.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type ConsentState = 'none' | 'granted' | 'outdated' | 'refused' | 'withdrawn';

export interface ConsentSummary {
  members: number;
  granted: number;
  outdated: number;
  refused: number;
  withdrawn: number;
  none: number;
  currentVersion: number | null;
}

export interface ConsentRow {
  memberId: string;
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  unitNameAr: string;
  stageNameAr: string;
  guardianId: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  state: ConsentState;
  textVersion: number | null;
  recordedAt: string | null;
  withdrawnAt: string | null;
  linkOpen: boolean;
}

export interface ConsentSettings {
  birthDateRequired: boolean;
  refusalEffect: 'blocks_electronic';
  guardianVerification: 'declaration';
}

export interface ConsentTextVersion {
  version: number;
  status: string;
  publishedAt: string | null;
  changeReason: string;
  consentsRecorded: number;
}

export interface ConsentHistory {
  state: {
    state: ConsentState;
    current_version: number | null;
    text_version: number | null;
    status: string | null;
    health_scope: string | null;
    media_scope: string | null;
    channel: string | null;
    recorded_at: string | null;
    withdrawn_at: string | null;
    withdrawal: {
      requested_at: string;
      requested_by: string;
      channel: string;
      reason: string | null;
      stopped: { future_registrations_cancelled?: number };
    } | null;
  };
  consents: {
    id: string;
    text_version: number;
    status: string;
    health_scope: string;
    media_scope: string;
    channel: string;
    verification: string;
    recorded_at: string;
    withdrawn_at: string | null;
  }[];
  withdrawals: { id: string; requested_at: string; requested_by: string; channel: string; reason: string | null }[];
  requests: { id: string; created_at: string; expires_at: string; used_at: string | null }[];
}

/** The section-1 declaration and the three answers, as the form sends them. */
export interface ConsentAnswer {
  full_name: string;
  scout_code: string;
  guardian_name: string;
  relation: string;
  phone: string;
  phone_confirm: string;
  email: string;
  birth_date: string;
  data_processing: boolean;
  health_scope: 'essential' | 'none';
  media_scope: 'public' | 'internal' | 'none';
  declaration: boolean;
}

export interface ConsentProblem {
  code: string;
  params: Record<string, string>;
}

/** Which control a refusal belongs under. A code with no field is shown above the form. */
export const PROBLEM_FIELD: Record<string, keyof ConsentAnswer | null> = {
  name_required: 'full_name',
  name_incomplete: 'full_name',
  guardian_name_required: 'guardian_name',
  relation_invalid: 'relation',
  phone_invalid: 'phone',
  phone_mismatch: 'phone_confirm',
  phone_confirm_required: 'phone_confirm',
  email_invalid: 'email',
  birth_date_required: 'birth_date',
  birth_date_invalid: 'birth_date',
  declaration_required: 'declaration',
  data_decision_required: null,
  health_scope_invalid: 'health_scope',
  media_scope_invalid: 'media_scope',
  consent_exists: null,
  consent_link_invalid: null,
  consent_link_locked: null,
  consent_already_recorded: null,
  consent_not_withdrawable: null,
  consent_text_missing: null,
  member_not_found: null,
  member_has_no_guardian: null,
  guardian_not_linked: null,
  consent_link_required: null,
  channel_invalid: null,
  reason_required: null,
  organization_missing: null,
};

export type ConsentsFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type Read<T> = { ok: true; data: T } | { ok: false; reason: ConsentsFailure; messageKey: string };
export type Write<T> = { ok: true; data: T } | { ok: false; problem: ConsentProblem };

const failure = <T,>(reason: ConsentsFailure): Read<T> => ({
  ok: false,
  reason,
  messageKey: `consents.states.${reason}`,
});

const refused = (code: string): Write<never> => ({ ok: false, problem: { code, params: {} } });

/** A refusal arrives as the message with its values in the detail, which is how `app.save_problem` writes it. */
function problemOf(error: { message?: string; details?: string; code?: string }): ConsentProblem {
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

export interface ConsentsRepository {
  readonly isConfigured: boolean;
  loadSummary(): Promise<Read<ConsentSummary>>;
  loadRegister(query: string, state: ConsentState | null): Promise<Read<ConsentRow[]>>;
  loadSettings(): Promise<Read<ConsentSettings>>;
  loadVersions(): Promise<Read<ConsentTextVersion[]>>;
  loadHistory(memberId: string): Promise<Read<ConsentHistory>>;
  issueLink(memberId: string): Promise<Write<{ path: string; expiresAt: string; guardianName: string }>>;
  recordPaper(memberId: string, guardianId: string, answer: ConsentAnswer): Promise<Write<{ status: string; textVersion: number }>>;
  withdraw(memberId: string, reason: string, channel: string): Promise<Write<{ stopped: number }>>;
}

export class UnconfiguredConsentsRepository implements ConsentsRepository {
  readonly isConfigured = false;
  async loadSummary() { return failure<ConsentSummary>('not_configured'); }
  async loadRegister() { return failure<ConsentRow[]>('not_configured'); }
  async loadSettings() { return failure<ConsentSettings>('not_configured'); }
  async loadVersions() { return failure<ConsentTextVersion[]>('not_configured'); }
  async loadHistory() { return failure<ConsentHistory>('not_configured'); }
  async issueLink() { return refused('not_configured'); }
  async recordPaper() { return refused('not_configured'); }
  async withdraw() { return refused('not_configured'); }
}

interface RegisterRow {
  member_id: string; scout_code: string; first_name_ar: string; last_name_ar: string;
  unit_name_ar: string; stage_name_ar: string;
  guardian_id: string | null; guardian_name: string | null; guardian_phone: string | null;
  state: string; text_version: number | null; recorded_at: string | null; withdrawn_at: string | null;
  link_open: boolean;
}

export class SupabaseConsentsRepository implements ConsentsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async context() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async loadSummary(): Promise<Read<ConsentSummary>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('consent_summary', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        members: Number(body.members ?? 0),
        granted: Number(body.granted ?? 0),
        outdated: Number(body.outdated ?? 0),
        refused: Number(body.refused ?? 0),
        withdrawn: Number(body.withdrawn ?? 0),
        none: Number(body.none ?? 0),
        currentVersion: body.current_version === null || body.current_version === undefined ? null : Number(body.current_version),
      },
    };
  }

  async loadRegister(query: string, state: ConsentState | null): Promise<Read<ConsentRow[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('consent_register', {
      p_organization: org.id,
      p_query: query.trim() || null,
      p_state: state,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as RegisterRow[]).map((row) => ({
        memberId: row.member_id,
        scoutCode: row.scout_code,
        firstNameAr: row.first_name_ar,
        lastNameAr: row.last_name_ar,
        unitNameAr: row.unit_name_ar,
        stageNameAr: row.stage_name_ar,
        guardianId: row.guardian_id,
        guardianName: row.guardian_name,
        guardianPhone: row.guardian_phone,
        state: row.state as ConsentState,
        textVersion: row.text_version,
        recordedAt: row.recorded_at,
        withdrawnAt: row.withdrawn_at,
        linkOpen: row.link_open === true,
      })),
    };
  }

  async loadSettings(): Promise<Read<ConsentSettings>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('consent_settings', { p_organization: null });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        birthDateRequired: body.birth_date_required === true,
        refusalEffect: 'blocks_electronic',
        guardianVerification: 'declaration',
      },
    };
  }

  async loadVersions(): Promise<Read<ConsentTextVersion[]>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('consent_text_versions', { p_organization: null });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        version: Number(row.version ?? 0),
        status: String(row.status ?? ''),
        publishedAt: (row.published_at as string) ?? null,
        changeReason: String(row.change_reason ?? ''),
        consentsRecorded: Number(row.consents_recorded ?? 0),
      })),
    };
  }

  async loadHistory(memberId: string): Promise<Read<ConsentHistory>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('consent_history', { p_member: memberId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: data as ConsentHistory };
  }

  async issueLink(memberId: string): Promise<Write<{ path: string; expiresAt: string; guardianName: string }>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');
    const { data, error } = await db.rpc('consent_request_create', { p_member: memberId, p_days: 14 });
    if (error) return { ok: false, problem: problemOf(error) };
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        path: String(body.path ?? ''),
        expiresAt: String(body.expires_at ?? ''),
        guardianName: String(body.guardian_name ?? ''),
      },
    };
  }

  async recordPaper(memberId: string, guardianId: string, answer: ConsentAnswer): Promise<Write<{ status: string; textVersion: number }>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');
    const { data, error } = await db.rpc('consent_record', {
      p_member: memberId,
      p_guardian: guardianId,
      p_payload: answer,
      p_channel: 'paper',
    });
    if (error) return { ok: false, problem: problemOf(error) };
    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { status: String(body.status ?? ''), textVersion: Number(body.text_version ?? 0) } };
  }

  async withdraw(memberId: string, reason: string, channel: string): Promise<Write<{ stopped: number }>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');
    const { data, error } = await db.rpc('consent_withdraw', {
      p_member: memberId,
      p_reason: reason || null,
      p_channel: channel,
      p_requested_by: null,
    });
    if (error) return { ok: false, problem: problemOf(error) };
    const body = (data ?? {}) as Record<string, unknown>;
    const stopped = (body.stopped ?? {}) as Record<string, unknown>;
    return { ok: true, data: { stopped: Number(stopped.future_registrations_cancelled ?? 0) } };
  }
}

// ---------------------------------------------------------------- the guardian's side

/** One choice in the form, exactly as the stored structure carries it. */
export interface FormOption { value: string; label: string }
export interface FormField { key: string; label: string; required: boolean }
export interface FormSection {
  key: string;
  heading: string;
  body?: string;
  note?: string;
  fields?: FormField[];
  options?: FormOption[];
}

export interface ConsentFormBody {
  used: boolean;
  expiresAt: string;
  member: { display_name: string; scout_code: string; stage_name_ar: string; unit_name_ar: string; birth_date: string };
  guardian: { name: string; phone: string; email: string | null };
  text: { version: number; body_text: string; structure: { title: string; description: string; sections: FormSection[] } };
  settings: { birth_date_required: boolean; refusal_effect: string; guardian_verification: string };
  recorded: { status: string; text_version: number; recorded_at: string; health_scope: string; media_scope: string } | null;
}

export type LinkRead = { ok: true; data: ConsentFormBody } | { ok: false; problem: ConsentProblem };

export interface ConsentLinkRepository {
  readonly isConfigured: boolean;
  open(token: string, scoutCode: string): Promise<LinkRead>;
  submit(token: string, answer: ConsentAnswer): Promise<Write<{ status: string; textVersion: number; recordedAt: string }>>;
  withdraw(token: string, scoutCode: string, reason: string): Promise<Write<{ stopped: number }>>;
}

export class UnconfiguredConsentLinkRepository implements ConsentLinkRepository {
  readonly isConfigured = false;
  async open() { return { ok: false as const, problem: { code: 'not_configured', params: {} } }; }
  async submit() { return refused('not_configured'); }
  async withdraw() { return refused('not_configured'); }
}

export class SupabaseConsentLinkRepository implements ConsentLinkRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async open(token: string, scoutCode: string): Promise<LinkRead> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc('consent_open', { p_token: token, p_scout_code: scoutCode });
    if (error) return { ok: false, problem: problemOf(error) };
    const body = (data ?? {}) as Record<string, unknown>;
    const member = (body.member ?? {}) as Record<string, unknown>;
    const guardian = (body.guardian ?? {}) as Record<string, unknown>;
    const text = (body.text ?? {}) as Record<string, unknown>;
    const settings = (body.settings ?? {}) as Record<string, unknown>;
    const recorded = body.recorded as Record<string, unknown> | null;
    return {
      ok: true,
      data: {
        used: body.used === true,
        expiresAt: String(body.expires_at ?? ''),
        member: {
          display_name: String(member.display_name ?? ''),
          scout_code: String(member.scout_code ?? ''),
          stage_name_ar: String(member.stage_name_ar ?? ''),
          unit_name_ar: String(member.unit_name_ar ?? ''),
          birth_date: String(member.birth_date ?? ''),
        },
        guardian: {
          name: String(guardian.name ?? ''),
          phone: String(guardian.phone ?? ''),
          email: (guardian.email as string) ?? null,
        },
        text: {
          version: Number(text.version ?? 0),
          body_text: String(text.body_text ?? ''),
          structure: text.structure as ConsentFormBody['text']['structure'],
        },
        settings: {
          birth_date_required: settings.birth_date_required === true,
          refusal_effect: String(settings.refusal_effect ?? ''),
          guardian_verification: String(settings.guardian_verification ?? ''),
        },
        recorded: recorded
          ? {
            status: String(recorded.status ?? ''),
            text_version: Number(recorded.text_version ?? 0),
            recorded_at: String(recorded.recorded_at ?? ''),
            health_scope: String(recorded.health_scope ?? ''),
            media_scope: String(recorded.media_scope ?? ''),
          }
          : null,
      },
    };
  }

  async submit(token: string, answer: ConsentAnswer): Promise<Write<{ status: string; textVersion: number; recordedAt: string }>> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc('consent_submit', { p_token: token, p_payload: answer });
    if (error) return { ok: false, problem: problemOf(error) };
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        status: String(body.status ?? ''),
        textVersion: Number(body.text_version ?? 0),
        recordedAt: String(body.recorded_at ?? ''),
      },
    };
  }

  async withdraw(token: string, scoutCode: string, reason: string): Promise<Write<{ stopped: number }>> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc('consent_withdraw_public', {
      p_token: token,
      p_scout_code: scoutCode,
      p_reason: reason || null,
    });
    if (error) return { ok: false, problem: problemOf(error) };
    const body = (data ?? {}) as Record<string, unknown>;
    const stopped = (body.stopped ?? {}) as Record<string, unknown>;
    return { ok: true, data: { stopped: Number(stopped.future_registrations_cancelled ?? 0) } };
  }
}

let cached: ConsentsRepository | null = null;
let cachedLink: ConsentLinkRepository | null = null;

export function getConsentsRepository(): ConsentsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseConsentsRepository(env) : new UnconfiguredConsentsRepository();
  return cached;
}

export function setConsentsRepository(repository: ConsentsRepository | null): void {
  cached = repository;
}

export function getConsentLinkRepository(): ConsentLinkRepository {
  if (cachedLink) return cachedLink;
  const env = readAuthEnv();
  cachedLink = isAuthConfigured(env) ? new SupabaseConsentLinkRepository(env) : new UnconfiguredConsentLinkRepository();
  return cachedLink;
}

export function setConsentLinkRepository(repository: ConsentLinkRepository | null): void {
  cachedLink = repository;
}
