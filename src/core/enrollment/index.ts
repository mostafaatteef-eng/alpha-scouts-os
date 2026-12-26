/**
 * Enrolment data access.
 *
 * A decision is never a table update from here: it calls `app.decide_application`, which
 * records who decided, when and why, and issues the membership number on the server. This
 * module cannot choose a number and cannot write a decision record directly.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type ApplicationStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'withdrawn';
export type Decision = 'approved' | 'rejected';

export interface ApplicationRow {
  applicationId: string;
  reference: string;
  nameAr: string;
  gender: 'male' | 'female';
  birthDate: string;
  stageNameAr: string | null;
  unitNameAr: string | null;
  guardianName: string;
  guardianPhone: string;
  status: ApplicationStatus;
  submittedAt: string;
  synthetic: boolean;
  decision: Decision | null;
  decidedAt: string | null;
  decidedByName: string | null;
  decisionReason: string | null;
}

export interface ApplicationInput {
  firstNameAr: string;
  lastNameAr: string;
  gender: 'male' | 'female';
  birthDate: string;
  stageId: string;
  unitId: string;
  guardianName: string;
  guardianPhone: string;
  guardianRelation: string;
  school?: string;
}

export type FailureReason = 'not_configured' | 'no_session' | 'error';

export type ApplicationsResult =
  | { ok: true; rows: ApplicationRow[] }
  | { ok: false; reason: FailureReason; messageKey: string };

export type DecisionResult =
  | { ok: true; membershipNumber: string | null; memberId: string | null }
  | { ok: false; reason: FailureReason | 'missing_reason' | 'server_refused'; messageKey: string; detail?: string };

export type SubmitResult =
  | { ok: true; reference: string }
  | { ok: false; reason: FailureReason | 'server_refused'; messageKey: string; detail?: string };

export interface EnrollmentRepository {
  readonly isConfigured: boolean;
  list(status?: ApplicationStatus | null): Promise<ApplicationsResult>;
  decide(applicationId: string, decision: Decision, reason: string): Promise<DecisionResult>;
  submit(input: ApplicationInput): Promise<SubmitResult>;
}

export class UnconfiguredEnrollmentRepository implements EnrollmentRepository {
  readonly isConfigured = false;
  async list(): Promise<ApplicationsResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'applications.states.notConfigured' };
  }
  async decide(): Promise<DecisionResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'applications.states.notConfigured' };
  }
  async submit(): Promise<SubmitResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'applications.states.notConfigured' };
  }
}

interface PendingRow {
  application_id: string;
  reference: string;
  full_name_ar: string;
  gender: 'male' | 'female';
  birth_date: string;
  requested_stage_ar: string | null;
  requested_unit_ar: string | null;
  guardian_name: string;
  guardian_phone: string;
  status: ApplicationStatus;
  submitted_at: string;
  is_synthetic: boolean;
  decision: Decision | null;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_reason: string | null;
}

export class SupabaseEnrollmentRepository implements EnrollmentRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async organizationId(): Promise<string | null> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db
      .from('organizations')
      .select('id')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) return null;
    return (data?.id as string) ?? null;
  }

  async list(status: ApplicationStatus | null = null): Promise<ApplicationsResult> {
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) return { ok: false, reason: 'no_session', messageKey: 'applications.states.noSession' };
    const { data: organization, error: orgError } = await getOrganizationInFlight(db, sessionData.session.user.id);
    if (orgError) return { ok: false, reason: 'error', messageKey: 'applications.states.error' };
    const orgId = organization?.id;
    if (!orgId) return { ok: true, rows: [] };

    const { data, error } = await db.rpc('pending_applications', { p_organization: orgId, p_status: status });
    if (error) return { ok: false, reason: 'error', messageKey: 'applications.states.error' };
    return {
      ok: true,
      rows: ((data ?? []) as PendingRow[]).map((r) => ({
        applicationId: r.application_id,
        reference: r.reference,
        nameAr: r.full_name_ar,
        gender: r.gender,
        birthDate: r.birth_date,
        stageNameAr: r.requested_stage_ar,
        unitNameAr: r.requested_unit_ar,
        guardianName: r.guardian_name,
        guardianPhone: r.guardian_phone,
        status: r.status,
        submittedAt: r.submitted_at,
        synthetic: r.is_synthetic,
        decision: r.decision,
        decidedAt: r.decided_at,
        decidedByName: r.decided_by_name,
        decisionReason: r.decision_reason,
      })),
    };
  }

  async decide(applicationId: string, decision: Decision, reason: string): Promise<DecisionResult> {
    if (!reason.trim()) {
      return { ok: false, reason: 'missing_reason', messageKey: 'applications.errors.reasonRequired' };
    }
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) {
      return { ok: false, reason: 'no_session', messageKey: 'applications.states.noSession' };
    }
    const { data, error } = await db.rpc('decide_application', {
      p_application: applicationId,
      p_decision: decision,
      p_reason: reason.trim(),
    });
    if (error) {
      return { ok: false, reason: 'server_refused', messageKey: 'applications.errors.refused', detail: error.message };
    }
    const row = (data as { member_id: string | null; membership_number: string | null }[] | null)?.[0];
    return { ok: true, memberId: row?.member_id ?? null, membershipNumber: row?.membership_number ?? null };
  }

  async submit(input: ApplicationInput): Promise<SubmitResult> {
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) return { ok: false, reason: 'no_session', messageKey: 'applications.states.noSession' };
    const orgId = await this.organizationId();
    if (!orgId) return { ok: false, reason: 'error', messageKey: 'applications.states.error' };

    const { data, error } = await db.rpc('submit_application', {
      p_organization: orgId,
      p_payload: {
        first_name_ar: input.firstNameAr,
        last_name_ar: input.lastNameAr,
        gender: input.gender,
        birth_date: input.birthDate,
        school: input.school ?? '',
        requested_stage_id: input.stageId,
        requested_unit_id: input.unitId,
        guardian_name: input.guardianName,
        guardian_phone: input.guardianPhone,
        guardian_relation: input.guardianRelation,
        source: 'counter',
      },
    });
    if (error) {
      return { ok: false, reason: 'server_refused', messageKey: 'applications.errors.refused', detail: error.message };
    }
    const row = (data as { application_id: string; reference: string }[] | null)?.[0];
    return { ok: true, reference: row?.reference ?? '' };
  }
}

let cached: EnrollmentRepository | null = null;

export function getEnrollmentRepository(): EnrollmentRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseEnrollmentRepository(env) : new UnconfiguredEnrollmentRepository();
  return cached;
}

export function setEnrollmentRepository(repository: EnrollmentRepository | null): void {
  cached = repository;
}
