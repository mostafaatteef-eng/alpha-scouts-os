/**
 * Activation codes: who can be given one, and the one call that issues them.
 *
 * Two rules shape this module.
 *
 * 1. Eligibility is decided by the database, not here. `activation_candidates` returns the member and
 *    the reason, and `issue_activation_code` refuses anything that list would not have shown. A screen
 *    that filtered in the browser would be a suggestion, not a rule.
 * 2. The codes exist in the response of `activation-generate` and nowhere else. This module keeps them
 *    in memory for the print sheet and never writes them to storage, a log or an analytics event.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

/**
 * What stops a code. Age is not one of them any more (0405): the owner's decision is that every member gets his own
 * account, and the age a member is belongs on his row as a fact, not in a verdict. What remains are the two facts
 * about the member himself that always did stop it: he already holds an account, or his status is never issued one.
 */
export type CandidateReason = 'ok' | 'has_account' | 'status';

export interface ActivationCandidate {
  memberId: string;
  scoutCode: string;
  nameAr: string;
  nameEn: string | null;
  status: string;
  stageId: string;
  stageNameAr: string;
  stageNameEn: string;
  unitId: string;
  unitNameAr: string;
  unitNameEn: string;
  eligible: boolean;
  reason: CandidateReason;
  liveCodeExpiresAt: string | null;
  /** The member's own date of birth, and his age in whole years. `null` means the age is unknown, never a guess. */
  birthDate: string | null;
  ageYears: number | null;
  /** The floor of the stage he sits in: reported beside his age so the two are never confused again. */
  stageMinAge: number | null;
  /** Whether a guardian is recorded for him. A separate fact from whether he may hold an account. */
  guardianLinked: boolean;
}

export interface CandidatePage {
  rows: ActivationCandidate[];
  total: number;
}

export interface IssuedCode {
  memberId: string;
  code: string;
  expiresAt: string;
}

export type ActivationFailureReason =
  | 'not_configured'
  | 'no_session'
  | 'error'
  | 'unauthorized'
  | 'too_many'
  | 'not_eligible';

export type CandidatesResult =
  | { ok: true; page: CandidatePage }
  | { ok: false; reason: ActivationFailureReason; messageKey: string };

export type IssueResult =
  | { ok: true; codes: IssuedCode[] }
  | { ok: false; reason: ActivationFailureReason; messageKey: string; detail?: string };

export interface CandidateQuery {
  stageId?: string | null;
  unitId?: string | null;
  query?: string;
}

export type ActivateResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'rate_limited' | 'not_configured' | 'error' };

export interface ActivateInput {
  membershipNumber: string;
  code: string;
  password: string;
}

/**
 * Which of the two identifiers this is.
 *
 * The same box on the activation page takes a scout's membership number and a guardian's phone, because a guardian
 * has no membership number at all. The edge function already separates them: it reads `guardian_phone` and falls back
 * to `membership_number`. What was missing was the client sending the right one, so every guardian activation was
 * answered as if a membership number had been typed.
 *
 * A membership number is letters and digits (`AS-1001`, `P4-MEMBER-01`); a phone is digits, an optional leading `+`,
 * and separators a person types. Ten digits is the floor: the shortest Egyptian mobile number.
 */
export function looksLikePhone(value: string): boolean {
  const trimmed = value.trim();
  if (!/^\+?[\d\s-]+$/.test(trimmed)) return false;
  return trimmed.replace(/\D/g, '').length >= 9;
}

/** The body the activation function expects: one identifier, never both. */
export function activationPayload(input: ActivateInput): Record<string, string> {
  const identifier = input.membershipNumber.trim();
  const payload: Record<string, string> = {
    code: input.code.trim(),
    password: input.password,
  };
  if (looksLikePhone(identifier)) payload.guardian_phone = identifier;
  else payload.membership_number = identifier;
  return payload;
}

export interface ActivationRepository {
  readonly isConfigured: boolean;
  candidates(query: CandidateQuery): Promise<CandidatesResult>;
  issue(memberIds: string[], validDays: number): Promise<IssueResult>;
  activate(input: ActivateInput): Promise<ActivateResult>;
}

const fail = (reason: ActivationFailureReason, messageKey: string) =>
  ({ ok: false as const, reason, messageKey });

export class UnconfiguredActivationRepository implements ActivationRepository {
  readonly isConfigured = false;
  async candidates(): Promise<CandidatesResult> {
    return fail('not_configured', 'activation.states.notConfigured');
  }
  async issue(): Promise<IssueResult> {
    return fail('not_configured', 'activation.states.notConfigured');
  }
  async activate(): Promise<ActivateResult> {
    return { ok: false, reason: 'not_configured' };
  }
}

interface CandidateRow {
  member_id: string;
  scout_code: string;
  full_name_ar: string;
  full_name_en: string | null;
  member_status: string;
  stage_id: string;
  stage_name_ar: string;
  stage_name_en: string;
  unit_id: string;
  unit_name_ar: string;
  unit_name_en: string;
  eligible: boolean;
  reason: CandidateReason;
  live_code_expires_at: string | null;
  birth_date: string | null;
  age_years: number | null;
  stage_min_age: number | null;
  guardian_linked: boolean;
  total_count: number;
}

export class SupabaseActivationRepository implements ActivationRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async candidates(query: CandidateQuery): Promise<CandidatesResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return fail('no_session', 'activation.states.noSession');

    const { data: org, error: orgError } = await db
      .from('organizations')
      .select('id')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (orgError) return fail('error', 'activation.states.error');
    if (!org) return { ok: true, page: { rows: [], total: 0 } };

    const { data, error } = await db.rpc('activation_candidates', {
      p_organization: org.id,
      p_stage: query.stageId ?? null,
      p_unit: query.unitId ?? null,
      p_query: query.query?.trim() ? query.query.trim() : null,
      p_limit: 500,
      p_offset: 0,
    });
    if (error) return fail('error', 'activation.states.error');

    const rows = ((data ?? []) as CandidateRow[]).map((r) => ({
      memberId: r.member_id,
      scoutCode: r.scout_code,
      nameAr: r.full_name_ar,
      nameEn: r.full_name_en,
      status: r.member_status,
      stageId: r.stage_id,
      stageNameAr: r.stage_name_ar,
      stageNameEn: r.stage_name_en,
      unitId: r.unit_id,
      unitNameAr: r.unit_name_ar,
      unitNameEn: r.unit_name_en,
      eligible: r.eligible,
      reason: r.reason,
      liveCodeExpiresAt: r.live_code_expires_at,
      birthDate: r.birth_date,
      ageYears: r.age_years === null || r.age_years === undefined ? null : Number(r.age_years),
      stageMinAge: r.stage_min_age === null || r.stage_min_age === undefined ? null : Number(r.stage_min_age),
      guardianLinked: r.guardian_linked === true,
    }));
    return { ok: true, page: { rows, total: rows[0] ? Number((data as CandidateRow[])[0].total_count) : 0 } };
  }

  async issue(memberIds: string[], validDays: number): Promise<IssueResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return fail('no_session', 'activation.states.noSession');

    // The gateway checks `apikey` before the function's own code runs, and it no longer accepts the
    // legacy anon JWT there. The session token stays in Authorization: the gateway needs a signed-in
    // caller, and the function needs that caller's identity for the permission check.
    const gatewayKey = this.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const { data, error } = await db.functions.invoke('activation-generate', {
      body: { members: memberIds, valid_days: validDays, delivery: 'printed_slip' },
      ...(gatewayKey ? { headers: { apikey: gatewayKey } } : {}),
    });
    if (error) {
      // The function answers 401 for a caller without a session and 400 with a detail for a member it
      // refused; both arrive here as an error, so the body is read from the response when present.
      const status = (error as { context?: { status?: number } }).context?.status;
      if (status === 401) return fail('unauthorized', 'activation.states.unauthorized');
      return fail('error', 'activation.states.error');
    }
    const body = data as { ok?: boolean; codes?: { member_id: string; code: string; expires_at: string }[]; error?: string; detail?: string };
    if (!body?.ok || !body.codes) {
      const detail = body?.detail ?? body?.error;
      if (body?.error === 'unauthorized') return fail('unauthorized', 'activation.states.unauthorized');
      return { ...fail('not_eligible', 'activation.states.notEligible'), detail };
    }
    return {
      ok: true,
      codes: body.codes.map((c) => ({ memberId: c.member_id, code: c.code, expiresAt: c.expires_at })),
    };
  }

  /**
   * The public path. No session exists yet, so the gateway key is the only credential: the publishable
   * key when the build has one, otherwise the client's own key. The function behind it is the only one
   * in the product that accepts an anonymous caller.
   */
  async activate(input: ActivateInput): Promise<ActivateResult> {
    const db = getSupabaseClient(this.env);
    const gatewayKey = this.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const { data, error } = await db.functions.invoke('activation-activate', {
      body: activationPayload(input),
      ...(gatewayKey ? { headers: { apikey: gatewayKey } } : {}),
    });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return { ok: false, reason: status === 429 ? 'rate_limited' : 'invalid' };
    }
    const body = data as { ok?: boolean } | null;
    return body?.ok ? { ok: true } : { ok: false, reason: 'invalid' };
  }
}

let cached: ActivationRepository | null = null;

export function getActivationRepository(): ActivationRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseActivationRepository(env) : new UnconfiguredActivationRepository();
  return cached;
}

/** Test seam: replace the repository without touching the environment. */
export function setActivationRepository(repository: ActivationRepository | null): void {
  cached = repository;
}
