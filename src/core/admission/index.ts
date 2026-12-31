/**
 * M03 admission — the office's intake queue (0281).
 *
 * Every call goes through one server function: `app.record_admission`, `app.decide_admission`,
 * `app.withdraw_admission`, `app.admission_queue`, `app.admission_capabilities`. The screen never interprets a
 * permission code for itself; it asks the module's own door and draws what the answer allows.
 *
 * There is no public form here and no anonymous path: B-30 and B-31 are settled. Documents are HTTPS links in the
 * shape 0122 settled for a member's file (B-04), never bytes.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type AdmissionStatus = 'received' | 'under_review' | 'info_requested' | 'accepted' | 'rejected' | 'withdrawn';
export type AdmissionDecision = 'accepted' | 'rejected';
export type DocumentKind = 'personal_photo' | 'birth_certificate' | 'guardian_consent' | 'identity_document' | 'certificate' | 'other';

export const OPEN_STATUSES: AdmissionStatus[] = ['received', 'under_review', 'info_requested'];

export interface AdmissionRow {
  id: string;
  reference: string;
  fullNameAr: string;
  gender: 'male' | 'female';
  birthDate: string;
  stageAr: string | null;
  unitAr: string | null;
  guardianName: string;
  guardianPhone: string;
  guardianRelation: string;
  status: AdmissionStatus;
  receivedAt: string;
  documents: number;
  documentsExpired: number;
  decidedAt: string | null;
  decidedByName: string | null;
  decisionReason: string | null;
  membershipNumber: string | null;
  memberId: string | null;
}

export interface AdmissionCapabilities { view: boolean; create: boolean; decide: boolean; archive: boolean }

export interface AdmissionDocument {
  id: string; kind: DocumentKind; description: string; externalUrl: string;
  documentDate: string; expiresOn: string | null;
}

export interface AdmissionInput {
  firstNameAr: string; fatherNameAr: string; grandfatherNameAr: string; lastNameAr: string;
  firstNameEn: string; lastNameEn: string; gender: 'male' | 'female'; birthDate: string; school: string;
  stageId: string; unitId: string; guardianName: string; guardianRelation: string;
  guardianPhone: string; guardianEmail: string; notes: string;
}

export interface Choice { id: string; nameAr: string; stageId?: string | null }

export type Failure = {
  ok: false;
  reason: 'not_configured' | 'no_session' | 'forbidden' | 'invalid' | 'error';
  messageKey: string;
  /** The server's own word for what was wrong, when it gave one. Kept so the screen can say it plainly. */
  detail?: string;
};
export type Outcome<T> = { ok: true; data: T } | Failure;

export interface AdmissionRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<Outcome<AdmissionCapabilities>>;
  structure(): Promise<Outcome<{ stages: Choice[]; units: Choice[] }>>;
  queue(status: AdmissionStatus | null): Promise<Outcome<AdmissionRow[]>>;
  placement(applicationId: string): Promise<Outcome<{ stageId: string | null; unitId: string | null }>>;
  documents(applicationId: string): Promise<Outcome<AdmissionDocument[]>>;
  addDocument(applicationId: string, input: Omit<AdmissionDocument, 'id'>): Promise<Outcome<AdmissionDocument>>;
  record(input: AdmissionInput): Promise<Outcome<{ applicationId: string; reference: string }>>;
  decide(applicationId: string, decision: AdmissionDecision, reason: string, stageId: string | null, unitId: string | null):
    Promise<Outcome<{ memberId: string | null; membershipNumber: string | null }>>;
  withdraw(applicationId: string, reason: string): Promise<Outcome<true>>;
}

const failure = (reason: Failure['reason'], detail?: string): Failure =>
  ({ ok: false, reason, messageKey: detail ? `admission.errors.${detail}` : `admission.states.${reason}`, detail });

/**
 * The server refuses with a word: `unit_required`, `unit_not_in_stage`, a duplicate serial. The screen used to answer
 * every one of them with «تعذّر إتمام العملية», which sends the person round the same loop again — measured on
 * 2026-12-31, four attempts to find a missing unit. Each known word now has its own sentence; anything unknown keeps
 * the generic one.
 */
const KNOWN_REFUSALS = ['unit_required', 'unit_not_in_stage', 'stage_required', 'reason_required', 'duplicate_certificate'];

const row = (r: Record<string, unknown>): AdmissionRow => ({
  id: String(r.application_id), reference: String(r.reference), fullNameAr: String(r.full_name_ar),
  gender: String(r.gender) as 'male' | 'female', birthDate: String(r.birth_date),
  stageAr: r.stage_ar ? String(r.stage_ar) : null, unitAr: r.unit_ar ? String(r.unit_ar) : null,
  guardianName: String(r.guardian_name), guardianPhone: String(r.guardian_phone),
  guardianRelation: String(r.guardian_relation), status: String(r.status) as AdmissionStatus,
  receivedAt: String(r.received_at), documents: Number(r.documents ?? 0), documentsExpired: Number(r.documents_expired ?? 0),
  decidedAt: r.decided_at ? String(r.decided_at) : null, decidedByName: r.decided_by_name ? String(r.decided_by_name) : null,
  decisionReason: r.decision_reason ? String(r.decision_reason) : null,
  membershipNumber: r.membership_number ? String(r.membership_number) : null,
  memberId: r.member_id ? String(r.member_id) : null,
});

const document = (r: Record<string, unknown>): AdmissionDocument => ({
  id: String(r.id), kind: String(r.kind) as DocumentKind, description: String(r.description),
  externalUrl: String(r.external_url), documentDate: String(r.document_date),
  expiresOn: r.expires_on ? String(r.expires_on) : null,
});

export class UnconfiguredAdmissionRepository implements AdmissionRepository {
  readonly isConfigured = false;
  private readonly no = async (): Promise<never> => { throw new Error('not configured'); };
  capabilities = async (): Promise<Outcome<AdmissionCapabilities>> => failure('not_configured');
  structure = async (): Promise<Outcome<{ stages: Choice[]; units: Choice[] }>> => failure('not_configured');
  queue = async (): Promise<Outcome<AdmissionRow[]>> => failure('not_configured');
  placement = async (): Promise<Outcome<{ stageId: string | null; unitId: string | null }>> => failure('not_configured');
  documents = async (): Promise<Outcome<AdmissionDocument[]>> => failure('not_configured');
  addDocument = async (): Promise<Outcome<AdmissionDocument>> => failure('not_configured');
  record = async (): Promise<Outcome<{ applicationId: string; reference: string }>> => failure('not_configured');
  decide = async (): Promise<Outcome<{ memberId: string | null; membershipNumber: string | null }>> => failure('not_configured');
  withdraw = async (): Promise<Outcome<true>> => failure('not_configured');
}

export class SupabaseAdmissionRepository implements AdmissionRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async db() {
    const client = getSupabaseClient(this.env);
    const data = await currentSession(client);
    return { client, session: data.session };
  }

  private static code(error: { code?: string } | null): Failure['reason'] {
    return error?.code === '42501' ? 'forbidden' : 'error';
  }

  /** The refusal, read from the server's message rather than from its SQLSTATE: 22023 covers several different ones. */
  private static refusal(error: { code?: string; message?: string } | null): Failure {
    if (error?.code === '42501') return failure('forbidden');
    const word = KNOWN_REFUSALS.find((known) => (error?.message ?? '').includes(known));
    if (word) return failure('invalid', word);
    if (error?.code === '23505') return failure('invalid', 'duplicate_certificate');
    return failure('error');
  }

  async capabilities(): Promise<Outcome<AdmissionCapabilities>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.rpc('admission_capabilities');
      if (error || !data) return failure(SupabaseAdmissionRepository.code(error));
      const body = data as Record<string, unknown>;
      return { ok: true, data: { view: body.view === true, create: body.create === true, decide: body.decide === true, archive: body.archive === true } };
    } catch { return failure('error'); }
  }

  async structure(): Promise<Outcome<{ stages: Choice[]; units: Choice[] }>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const [stages, units] = await Promise.all([
        client.from('scout_stages').select('id,name_ar').order('sort_order'),
        client.from('units').select('id,name_ar,stage_id').order('name_ar'),
      ]);
      if (stages.error || units.error) return failure('error');
      return {
        ok: true,
        data: {
          stages: (stages.data ?? []).map((r: Record<string, unknown>) => ({ id: String(r.id), nameAr: String(r.name_ar) })),
          units: (units.data ?? []).map((r: Record<string, unknown>) => ({
            id: String(r.id), nameAr: String(r.name_ar), stageId: r.stage_id ? String(r.stage_id) : null,
          })),
        },
      };
    } catch { return failure('error'); }
  }

  async queue(status: AdmissionStatus | null): Promise<Outcome<AdmissionRow[]>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.rpc('admission_queue', { p_status: status });
      if (error) return failure(SupabaseAdmissionRepository.code(error));
      return { ok: true, data: ((data ?? []) as Record<string, unknown>[]).map(row) };
    } catch { return failure('error'); }
  }

  async placement(applicationId: string): Promise<Outcome<{ stageId: string | null; unitId: string | null }>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.from('admission_applications')
        .select('requested_stage_id,requested_unit_id').eq('id', applicationId).maybeSingle();
      if (error) return failure(SupabaseAdmissionRepository.code(error));
      const body = (data ?? {}) as Record<string, unknown>;
      return {
        ok: true,
        data: {
          stageId: body.requested_stage_id ? String(body.requested_stage_id) : null,
          unitId: body.requested_unit_id ? String(body.requested_unit_id) : null,
        },
      };
    } catch { return failure('error'); }
  }

  async documents(applicationId: string): Promise<Outcome<AdmissionDocument[]>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.from('admission_documents')
        .select('id,kind,description,external_url,document_date,expires_on')
        .eq('application_id', applicationId).is('archived_at', null)
        .order('document_date', { ascending: false });
      if (error) return failure(SupabaseAdmissionRepository.code(error));
      return { ok: true, data: ((data ?? []) as Record<string, unknown>[]).map(document) };
    } catch { return failure('error'); }
  }

  async addDocument(applicationId: string, input: Omit<AdmissionDocument, 'id'>): Promise<Outcome<AdmissionDocument>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.from('admission_documents').insert({
        application_id: applicationId, kind: input.kind, description: input.description.trim(),
        external_url: input.externalUrl.trim(), document_date: input.documentDate,
        expires_on: input.expiresOn || null, created_by: session.user.id, updated_by: session.user.id,
      }).select('id,kind,description,external_url,document_date,expires_on').single();
      if (error || !data) return failure(SupabaseAdmissionRepository.code(error));
      return { ok: true, data: document(data as Record<string, unknown>) };
    } catch { return failure('error'); }
  }

  async record(input: AdmissionInput): Promise<Outcome<{ applicationId: string; reference: string }>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.rpc('record_admission', {
        p_payload: {
          first_name_ar: input.firstNameAr, father_name_ar: input.fatherNameAr,
          grandfather_name_ar: input.grandfatherNameAr, last_name_ar: input.lastNameAr,
          first_name_en: input.firstNameEn, last_name_en: input.lastNameEn,
          gender: input.gender, birth_date: input.birthDate, school: input.school,
          requested_stage_id: input.stageId || null, requested_unit_id: input.unitId || null,
          guardian_name: input.guardianName, guardian_relation: input.guardianRelation,
          guardian_phone: input.guardianPhone, guardian_email: input.guardianEmail, notes: input.notes,
        },
      });
      if (error) return failure(SupabaseAdmissionRepository.code(error));
      const first = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
      if (!first) return failure('error');
      return { ok: true, data: { applicationId: String(first.application_id), reference: String(first.reference) } };
    } catch { return failure('error'); }
  }

  async decide(applicationId: string, decision: AdmissionDecision, reason: string, stageId: string | null, unitId: string | null):
    Promise<Outcome<{ memberId: string | null; membershipNumber: string | null }>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.rpc('decide_admission', {
        p_application: applicationId, p_decision: decision, p_reason: reason,
        p_stage: stageId, p_unit: unitId,
      });
      if (error) return SupabaseAdmissionRepository.refusal(error);
      const first = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
      return {
        ok: true,
        data: {
          memberId: first?.member_id ? String(first.member_id) : null,
          membershipNumber: first?.membership_number ? String(first.membership_number) : null,
        },
      };
    } catch { return failure('error'); }
  }

  async withdraw(applicationId: string, reason: string): Promise<Outcome<true>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { error } = await client.rpc('withdraw_admission', { p_application: applicationId, p_reason: reason });
      if (error) return failure(SupabaseAdmissionRepository.code(error));
      return { ok: true, data: true };
    } catch { return failure('error'); }
  }
}

let repository: AdmissionRepository | null = null;

export function getAdmissionRepository(): AdmissionRepository {
  if (repository) return repository;
  const env = readAuthEnv();
  repository = isAuthConfigured(env) ? new SupabaseAdmissionRepository(env) : new UnconfiguredAdmissionRepository();
  return repository;
}

/** Development previews install a fixture here; production never calls this. */
export function setAdmissionRepository(next: AdmissionRepository): void {
  repository = next;
}
