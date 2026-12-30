/**
 * Certificates: designs, issuing, the register, printing and the public check.
 *
 * The database owns every rule — who may issue, what a serial is, what a certificate says once issued. This module
 * carries those answers through unchanged:
 *
 *  * a refusal arrives as **a code and its parameters** (`app.save_problem`, 0059) and the screen writes the sentence,
 *    so a rule and its wording each live in one place;
 *  * what is printed is the **snapshot frozen at issue**, never a join back to the member;
 *  * the module's own door (`app.certificate_capabilities`, 0111) answers what this account may do here — the screen
 *    never interprets a permission code for itself.
 *
 * The interface is split in two on purpose: everything except `verify` needs a session, and `verify` is the one call a
 * stranger with a printed certificate makes.
 */
import { classifyFailure, type FailureKind } from '../errors';
import { currentSession } from '../supabase/session';
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { formatDate } from '../format';
import { rankName, resolveWording, type MemberGender, type RankWording } from './wording';

export { certificateVerb, ordinal, ORDINALS, rankLabel, rankName, resolveWording, VERB_FORMS } from './wording';
export type { CertificateVerb, MemberGender, RankWording } from './wording';

export type CertificateKind = 'rank' | 'badge' | 'activity' | 'service' | 'participation' | 'appreciation';

/** The order the screen offers them: what a certificate is most often issued for comes first. */
export const CERTIFICATE_KINDS: CertificateKind[] = ['rank', 'badge', 'activity', 'service', 'participation', 'appreciation'];

/** The kinds whose record the certificate points at. The other three carry their subject as words. */
export const KINDS_WITH_RECORD: CertificateKind[] = ['rank', 'badge', 'activity'];

export type CertificateState = 'issued' | 'revoked';
export const CERTIFICATE_STATES: CertificateState[] = ['issued', 'revoked'];

export type CertificateOrientation = 'landscape' | 'portrait';
export type CertificateBorder = 'none' | 'single' | 'double' | 'ornament';
export type FieldAlign = 'start' | 'center' | 'end';

/** The keys a placed field may carry. The value of each is decided by the database, never typed into the design. */
export const FIELD_KEYS = [
  'member_name', 'subject', 'rank', 'activity', 'date', 'serial', 'verification_code',
  'org_name', 'header', 'footer', 'signature', 'custom',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export interface TemplateField {
  fieldKey: FieldKey;
  labelAr: string | null;
  labelEn: string | null;
  xPct: number;
  yPct: number;
  widthPct: number;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700;
  align: FieldAlign;
  color: string;
  sortOrder: number;
}

export interface CertificateTemplate {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  orientation: CertificateOrientation;
  borderStyle: CertificateBorder;
  borderColor: string;
  backgroundColor: string;
  accentColor: string;
  backgroundPath: string | null;
  seal: boolean;
  logo: boolean;
  isActive: boolean;
  fields: TemplateField[];
}

/** What was printed, frozen at issue. Every line of the paper reads from here. */
export interface CertificateSnapshot {
  memberName: string;
  scoutCode: string;
  stageNameAr: string | null;
  unitNameAr: string | null;
  rankNameAr: string | null;
  badgeNameAr: string | null;
  activityTitleAr: string | null;
  orgNameAr: string;
  templateNameAr: string;
  subjectAr: string;
  issuedOn: string;
  /** The member's gender as it stood at issue, or null when the record carries none. Only ever chooses wording. */
  memberGender?: MemberGender | null;
  /**
   * The rank's parts, frozen at issue, so the paper can name it in the member's own form: the stage in both spellings
   * and the level. Absent on every kind that carries no rank.
   */
  rankStageAr?: string | null;
  rankStageFemaleAr?: string | null;
  rankLevel?: number | null;
}

/** The rank parts of a snapshot, in the shape the wording module reads. */
export function snapshotRank(snapshot: CertificateSnapshot): RankWording | null {
  const stageAr = snapshot.rankStageAr ?? '';
  if (stageAr.trim() === '' && (snapshot.rankStageFemaleAr ?? '').trim() === '') return null;
  return { stageAr, stageFemaleAr: snapshot.rankStageFemaleAr ?? null, level: snapshot.rankLevel ?? null };
}

export interface CertificateRow {
  id: string;
  serial: string;
  verificationCode: string;
  memberId: string;
  memberName: string;
  scoutCode: string;
  kind: CertificateKind;
  subjectAr: string;
  issuedOn: string;
  state: CertificateState;
  batchId: string | null;
  templateNameAr: string | null;
  revokedOn: string | null;
  revokeReason: string | null;
  canRevoke: boolean;
}

export interface PrintedCertificate {
  id: string;
  serial: string;
  verificationCode: string;
  state: CertificateState;
  snapshot: CertificateSnapshot;
}

export interface PrintDocument {
  template: CertificateTemplate;
  certificates: PrintedCertificate[];
}

export interface IssueInput {
  templateId: string;
  kind: CertificateKind;
  subjectAr: string;
  issuedOn: string;
  memberIds: string[];
  rankId?: string | null;
  badgeId?: string | null;
  activityId?: string | null;
}

export interface IssueResult {
  batchId: string;
  count: number;
  firstSerial: string | null;
  lastSerial: string | null;
}

export interface CertificateFilter {
  search: string;
  kind: CertificateKind | null;
  state: CertificateState | null;
  from: string | null;
  to: string | null;
}

export const EMPTY_FILTER: CertificateFilter = { search: '', kind: null, state: null, from: null, to: null };

export interface CertificateCapabilities {
  view: boolean;
  print: boolean;
  issue: boolean;
  revoke: boolean;
  design: boolean;
  /** May ask for a certificate — the stage leader's act (0241). */
  request: boolean;
  /** May grant or refuse an ask — the group leader's act (0242). */
  approve: boolean;
}

export const NO_CERTIFICATE_CAPABILITIES: CertificateCapabilities = {
  view: false, print: false, issue: false, revoke: false, design: false, request: false, approve: false,
};

/** Everything visible, for a build with no backend or a call that has not answered yet — the shell's own rule. */
export const ALL_CERTIFICATE_CAPABILITIES: CertificateCapabilities = {
  view: true, print: true, issue: true, revoke: true, design: true, request: true, approve: true,
};

/** What a verifier is told. Six facts, and nothing about the member beyond the name the certificate prints. */
export interface VerifyResult {
  serial: string;
  state: CertificateState;
  memberName: string;
  subjectAr: string;
  issuedOn: string;
  orgNameAr: string;
  kind: CertificateKind;
  revokedOn: string | null;
}

export interface MemberOption {
  id: string;
  scoutCode: string;
  name: string;
  unitId: string;
}

export interface UnitOption {
  id: string;
  nameAr: string;
}

export interface ActivityOption {
  id: string;
  titleAr: string;
}

export interface NamedOption {
  id: string;
  nameAr: string;
  level: number | null;
}

export interface Problem {
  code: string;
  params: Record<string, string>;
}

export type ReadFailure = FailureKind;

export type Read<T> = { ok: true; data: T } | { ok: false; reason: ReadFailure; messageKey: string };
export type Write = { ok: true } | { ok: false; problem: Problem };
export type WriteResult<T> = { ok: true; data: T } | { ok: false; problem: Problem };

const failure = <T>(reason: ReadFailure): Read<T> => ({
  ok: false,
  reason,
  messageKey: `certificates.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

/** An ask for a certificate: who asked, for whom, and what was decided (0241). */
export type CertificateRequestState = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export const CERTIFICATE_REQUEST_STATES: CertificateRequestState[] = ['pending', 'approved', 'rejected', 'withdrawn'];

export interface CertificateRequestRow {
  id: string;
  memberId: string;
  memberName: string;
  scoutCode: string;
  kind: CertificateKind;
  subjectAr: string;
  issuedOn: string;
  state: CertificateRequestState;
  requestedAt: string;
  decidedAt: string | null;
  decisionReason: string | null;
  /** Present only after a grant: the number minted at that moment. A pending ask has none. */
  serial: string | null;
}

export interface CertificateRequestInput {
  templateId: string;
  kind: CertificateKind;
  subjectAr: string;
  issuedOn: string;
  memberId: string;
  rankId?: string | null;
  badgeId?: string | null;
  activityId?: string | null;
}

export interface CertificateDecision {
  id: string;
  state: CertificateRequestState;
  certificateId: string | null;
  serial: string | null;
}

export interface CertificateRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<CertificateCapabilities | null>;
  templates(): Promise<Read<CertificateTemplate[]>>;
  saveTemplate(payload: Record<string, unknown>): Promise<Write>;
  certificates(filter: CertificateFilter): Promise<Read<CertificateRow[]>>;
  issue(input: IssueInput): Promise<WriteResult<IssueResult>>;
  revoke(certificateId: string, reason: string): Promise<Write>;
  /** The asks this account may see. `state` narrows to one state; null means every state. */
  requests(state: CertificateRequestState | null): Promise<Read<CertificateRequestRow[]>>;
  request(input: CertificateRequestInput): Promise<WriteResult<{ id: string }>>;
  decide(id: string, decision: 'approved' | 'rejected' | 'withdrawn', reason: string | null): Promise<WriteResult<CertificateDecision>>;
  printDocument(target: { batchId?: string | null; certificateId?: string | null }): Promise<Read<PrintDocument>>;
  backgroundUrl(path: string): Promise<string | null>;
  units(): Promise<Read<UnitOption[]>>;
  members(unitId: string): Promise<Read<MemberOption[]>>;
  activities(): Promise<Read<ActivityOption[]>>;
  /** The layout a new design starts from, as the database defines it — one source, never a second copy here. */
  defaultFields(): Promise<Read<TemplateField[]>>;
  /** Puts a design's paper in the private bucket and answers with the object path. */
  uploadBackground(file: File): Promise<WriteResult<{ path: string }>>;
  ranks(): Promise<Read<NamedOption[]>>;
  badges(): Promise<Read<NamedOption[]>>;
  verify(serial: string, code: string): Promise<VerifyResult | null>;
}

export class UnconfiguredCertificateRepository implements CertificateRepository {
  readonly isConfigured = false;
  async capabilities() {
    return null;
  }
  async templates() {
    return failure<CertificateTemplate[]>('not_configured');
  }
  async saveTemplate(): Promise<Write> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async certificates() {
    return failure<CertificateRow[]>('not_configured');
  }
  async issue(): Promise<WriteResult<IssueResult>> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async revoke(): Promise<Write> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async requests() {
    return failure<CertificateRequestRow[]>('not_configured');
  }
  async request() {
    return { ok: false, problem: { code: 'not_configured', params: {} } } as WriteResult<{ id: string }>;
  }
  async decide() {
    return { ok: false, problem: { code: 'not_configured', params: {} } } as WriteResult<CertificateDecision>;
  }
  async printDocument() {
    return failure<PrintDocument>('not_configured');
  }
  async backgroundUrl() {
    return null;
  }
  async units() {
    return failure<UnitOption[]>('not_configured');
  }
  async members() {
    return failure<MemberOption[]>('not_configured');
  }
  async activities() {
    return failure<ActivityOption[]>('not_configured');
  }
  async ranks() {
    return failure<NamedOption[]>('not_configured');
  }
  async defaultFields() {
    return failure<TemplateField[]>('not_configured');
  }
  async uploadBackground(): Promise<WriteResult<{ path: string }>> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async badges() {
    return failure<NamedOption[]>('not_configured');
  }
  async verify() {
    return null;
  }
}

/** The row shapes the functions return: `numeric` arrives as a string, so every number is read as one. */
interface FieldRow {
  field_key: string; label_ar: string | null; label_en: string | null;
  x_pct: string | number; y_pct: string | number; width_pct: string | number;
  font_size: string | number; font_weight: number; align: string; color: string; sort_order: number;
}
interface TemplateRow {
  id: string; code: string; name_ar: string; name_en: string | null;
  orientation: string; border_style: string; border_color: string; background_color: string;
  accent_color: string; background_path: string | null; seal: boolean; logo: boolean; is_active: boolean;
  fields: FieldRow[];
}

export function toField(field: FieldRow): TemplateField {
  return {
    fieldKey: field.field_key as FieldKey,
    labelAr: field.label_ar,
    labelEn: field.label_en,
    xPct: Number(field.x_pct),
    yPct: Number(field.y_pct),
    widthPct: Number(field.width_pct),
    fontSize: Number(field.font_size),
    fontWeight: ([400, 500, 600, 700] as const).includes(Number(field.font_weight) as 400)
      ? (Number(field.font_weight) as 400 | 500 | 600 | 700)
      : 500,
    align: (['start', 'center', 'end'] as const).includes(field.align as FieldAlign) ? (field.align as FieldAlign) : 'center',
    color: field.color,
    sortOrder: Number(field.sort_order),
  };
}

export function toTemplate(row: TemplateRow): CertificateTemplate {
  return {
    id: row.id,
    code: row.code,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    orientation: row.orientation === 'portrait' ? 'portrait' : 'landscape',
    borderStyle: (['none', 'single', 'double', 'ornament'] as const).includes(row.border_style as CertificateBorder)
      ? (row.border_style as CertificateBorder)
      : 'double',
    borderColor: row.border_color,
    backgroundColor: row.background_color,
    accentColor: row.accent_color,
    backgroundPath: row.background_path,
    seal: row.seal === true,
    logo: row.logo === true,
    isActive: row.is_active === true,
    fields: (row.fields ?? []).map(toField),
  };
}

export class SupabaseCertificateRepository implements CertificateRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async capabilities(): Promise<CertificateCapabilities | null> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return null;
    const { data, error } = await db.rpc('certificate_capabilities');
    if (error || !data) return null;
    const body = data as Record<string, unknown>;
    return {
      view: body.view === true,
      print: body.print === true,
      issue: body.issue === true,
      revoke: body.revoke === true,
      design: body.design === true,
      request: body.request === true,
      approve: body.approve === true,
    };
  }

  async templates(): Promise<Read<CertificateTemplate[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('certificate_templates_list');
    if (error) return failure(classifyFailure(error));
    return { ok: true, data: ((data ?? []) as TemplateRow[]).map(toTemplate) };
  }

  async saveTemplate(payload: Record<string, unknown>): Promise<Write> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { error } = await db.rpc('certificate_template_save', { p_payload: payload });
    return this.refusal(error);
  }

  async certificates(filter: CertificateFilter): Promise<Read<CertificateRow[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('certificates_list', {
      p_search: filter.search.trim() === '' ? null : filter.search.trim(),
      p_kind: filter.kind,
      p_state: filter.state,
      p_from: filter.from,
      p_to: filter.to,
      p_limit: 300,
    });
    if (error) return failure(classifyFailure(error));
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        serial: String(row.serial),
        verificationCode: String(row.verification_code),
        memberId: String(row.member_id),
        memberName: String(row.member_name ?? ''),
        scoutCode: String(row.scout_code ?? ''),
        kind: row.kind as CertificateKind,
        subjectAr: String(row.subject_ar),
        issuedOn: String(row.issued_on).slice(0, 10),
        state: row.state as CertificateState,
        batchId: (row.batch_id as string | null) ?? null,
        templateNameAr: (row.template_name_ar as string | null) ?? null,
        revokedOn: row.revoked_on ? String(row.revoked_on).slice(0, 10) : null,
        revokeReason: (row.revoke_reason as string | null) ?? null,
        canRevoke: row.can_revoke === true,
      })),
    };
  }

  async issue(input: IssueInput): Promise<WriteResult<IssueResult>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc('certificates_issue', {
      p_template: input.templateId,
      p_kind: input.kind,
      p_subject_ar: input.subjectAr,
      p_issued_on: input.issuedOn,
      p_members: input.memberIds,
      p_rank: input.rankId ?? null,
      p_badge: input.badgeId ?? null,
      p_activity: input.activityId ?? null,
    });
    if (error) {
      const refused = this.refusal(error);
      return refused.ok ? { ok: false, problem: { code: 'unknown', params: {} } } : refused;
    }
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        batchId: String(body.batch_id),
        count: Number(body.count ?? 0),
        firstSerial: (body.first_serial as string | null) ?? null,
        lastSerial: (body.last_serial as string | null) ?? null,
      },
    };
  }

  async revoke(certificateId: string, reason: string): Promise<Write> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { error } = await db.rpc('certificates_revoke', { p_certificate: certificateId, p_reason: reason });
    return this.refusal(error);
  }

  async requests(state: CertificateRequestState | null): Promise<Read<CertificateRequestRow[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('certificate_requests_list', { p_state: state });
    if (error) return failure(classifyFailure(error));
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        memberId: String(row.member_id),
        memberName: String(row.member_name ?? ''),
        scoutCode: String(row.scout_code ?? ''),
        kind: row.kind as CertificateKind,
        subjectAr: String(row.subject_ar),
        issuedOn: String(row.issued_on).slice(0, 10),
        state: row.state as CertificateRequestState,
        requestedAt: String(row.requested_at ?? ''),
        decidedAt: row.decided_at ? String(row.decided_at) : null,
        decisionReason: (row.decision_reason as string | null) ?? null,
        serial: (row.serial as string | null) ?? null,
      })),
    };
  }

  async request(input: CertificateRequestInput): Promise<WriteResult<{ id: string }>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc('certificate_request', {
      p_template: input.templateId,
      p_kind: input.kind,
      p_subject_ar: input.subjectAr,
      p_issued_on: input.issuedOn,
      p_member: input.memberId,
      p_rank: input.rankId ?? null,
      p_badge: input.badgeId ?? null,
      p_activity: input.activityId ?? null,
    });
    if (error) {
      const refused = this.refusal(error);
      return refused.ok ? { ok: false, problem: { code: 'unknown', params: {} } } : refused;
    }
    return { ok: true, data: { id: String(data) } };
  }

  async decide(id: string, decision: 'approved' | 'rejected' | 'withdrawn', reason: string | null): Promise<WriteResult<CertificateDecision>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc('certificate_decide', { p_request: id, p_decision: decision, p_reason: reason });
    if (error) {
      const refused = this.refusal(error);
      return refused.ok ? { ok: false, problem: { code: 'unknown', params: {} } } : refused;
    }
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        id: String(body.id ?? id),
        state: (body.state as CertificateRequestState) ?? decision,
        certificateId: (body.certificate_id as string | null) ?? null,
        serial: (body.serial as string | null) ?? null,
      },
    };
  }

  async printDocument(target: { batchId?: string | null; certificateId?: string | null }): Promise<Read<PrintDocument>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('certificate_print', {
      p_batch: target.batchId ?? null,
      p_certificate: target.certificateId ?? null,
    });
    if (error) return failure(classifyFailure(error));
    const body = (data ?? {}) as { template: TemplateRow; certificates: Record<string, unknown>[] };
    return {
      ok: true,
      data: {
        template: toTemplate(body.template),
        certificates: (body.certificates ?? []).map((row) => {
          const snapshot = (row.snapshot ?? {}) as Record<string, unknown>;
          return {
            id: String(row.id),
            serial: String(row.serial),
            verificationCode: String(row.verification_code),
            state: row.state as CertificateState,
            snapshot: {
              memberName: String(snapshot.member_name ?? ''),
              scoutCode: String(snapshot.scout_code ?? ''),
              stageNameAr: (snapshot.stage_name_ar as string | null) ?? null,
              unitNameAr: (snapshot.unit_name_ar as string | null) ?? null,
              rankNameAr: (snapshot.rank_name_ar as string | null) ?? null,
              badgeNameAr: (snapshot.badge_name_ar as string | null) ?? null,
              activityTitleAr: (snapshot.activity_title_ar as string | null) ?? null,
              orgNameAr: String(snapshot.org_name_ar ?? ''),
              templateNameAr: String(snapshot.template_name_ar ?? ''),
              subjectAr: String(snapshot.subject_ar ?? ''),
              issuedOn: String(snapshot.issued_on ?? ''),
            },
          };
        }),
      },
    };
  }

  /** A design's paper is private: the screen signs a short-lived link and never holds a public URL. */
  async backgroundUrl(path: string): Promise<string | null> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return null;
    const { data, error } = await db.storage.from('certificates').createSignedUrl(path, 600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  async units(): Promise<Read<UnitOption[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.from('units').select('id, name_ar').order('name_ar');
    if (error) return failure(classifyFailure(error));
    return { ok: true, data: ((data ?? []) as { id: string; name_ar: string }[]).map((row) => ({ id: row.id, nameAr: row.name_ar })) };
  }

  async members(unitId: string): Promise<Read<MemberOption[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db
      .from('members')
      .select('id, scout_code, first_name_ar, last_name_ar, unit_id')
      .eq('unit_id', unitId)
      .eq('status', 'active')
      .order('first_name_ar');
    if (error) return failure(classifyFailure(error));
    return {
      ok: true,
      data: ((data ?? []) as { id: string; scout_code: string; first_name_ar: string; last_name_ar: string; unit_id: string }[])
        .map((row) => ({
          id: row.id,
          scoutCode: row.scout_code,
          name: `${row.first_name_ar} ${row.last_name_ar}`,
          unitId: row.unit_id,
        })),
    };
  }

  async activities(): Promise<Read<ActivityOption[]>> {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db
      .from('activities')
      .select('id, title_ar')
      .eq('organization_id', org.id)
      .order('starts_at', { ascending: false })
      .limit(100);
    if (error) return failure(classifyFailure(error));
    return { ok: true, data: ((data ?? []) as { id: string; title_ar: string }[]).map((row) => ({ id: row.id, titleAr: row.title_ar })) };
  }

  /** Ranks and badges are **read** here. M05/M06 own them; this module never writes one. */
  async defaultFields(): Promise<Read<TemplateField[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('certificate_default_fields');
    if (error) return failure(classifyFailure(error));
    return { ok: true, data: ((data ?? []) as FieldRow[]).map(toField) };
  }

  async uploadBackground(file: File): Promise<WriteResult<{ path: string }>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      return { ok: false, problem: { code: 'background_type', params: { type: file.type } } };
    }
    if (file.size > 5 * 1024 * 1024) {
      return { ok: false, problem: { code: 'background_too_large', params: { limit: '5' } } };
    }
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-40);
    const path = `templates/${crypto.randomUUID()}-${safe}`;
    const { error } = await db.storage.from('certificates').upload(path, file, { contentType: file.type, upsert: false });
    if (error) return { ok: false, problem: { code: 'background_failed', params: { message: error.message } } };
    return { ok: true, data: { path } };
  }

  async ranks(): Promise<Read<NamedOption[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db
      .from('programme_ranks')
      .select('id, name_ar, programme_level, rank_order')
      .order('programme_level')
      .order('rank_order');
    if (error) return failure(classifyFailure(error));
    return {
      ok: true,
      data: ((data ?? []) as { id: string; name_ar: string; programme_level: number }[]).map((row) => ({
        id: row.id, nameAr: row.name_ar, level: Number(row.programme_level),
      })),
    };
  }

  async badges(): Promise<Read<NamedOption[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db
      .from('badges')
      .select('id, name_ar, programme_level')
      .eq('review_state', 'verified')
      .order('programme_level')
      .order('sort_order');
    if (error) return failure(classifyFailure(error));
    return {
      ok: true,
      data: ((data ?? []) as { id: string; name_ar: string | null; programme_level: number | null }[])
        .filter((row) => row.name_ar !== null)
        .map((row) => ({ id: row.id, nameAr: String(row.name_ar), level: row.programme_level === null ? null : Number(row.programme_level) })),
    };
  }

  /** The one call that needs no session. A missing answer and a wrong code are the same answer: null. */
  async verify(serial: string, code: string): Promise<VerifyResult | null> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc('verify_certificate', { p_serial: serial, p_code: code });
    if (error || !data) return null;
    const body = data as Record<string, unknown>;
    return {
      serial: String(body.serial),
      state: body.state as CertificateState,
      memberName: String(body.member_name ?? ''),
      subjectAr: String(body.subject_ar ?? ''),
      issuedOn: String(body.issued_on ?? ''),
      orgNameAr: String(body.org_name_ar ?? ''),
      kind: body.kind as CertificateKind,
      revokedOn: (body.revoked_on as string | null) ?? null,
    };
  }

  /**
   * One refusal shape for every write.
   *
   * `message` is the code and `details` is its parameters (`app.save_problem`, 0059). A request that never reached the
   * database has no SQLSTATE, and the screen says the outcome is unknown rather than guessing which.
   */
  private refusal(error: { code?: string; message?: string; details?: string | null } | null): Write {
    if (!error) return { ok: true };
    if (error.code === '42501') return { ok: false, problem: { code: 'forbidden', params: {} } };
    if (error.code === '22023') {
      let params: Record<string, string> = {};
      try {
        params = (JSON.parse(error.details ?? '{}') as Record<string, string>) ?? {};
      } catch {
        params = {};
      }
      return { ok: false, problem: { code: error.message ?? 'unknown', params } };
    }
    if (!error.code) return { ok: false, problem: { code: 'unknown', params: {} } };
    return { ok: false, problem: { code: 'error', params: {} } };
  }
}

let cached: CertificateRepository | null = null;

export function getCertificateRepository(): CertificateRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseCertificateRepository(env) : new UnconfiguredCertificateRepository();
  return cached;
}

export function setCertificateRepository(repository: CertificateRepository | null): void {
  cached = repository;
}

/** One certificate as the paper shows it: the frozen facts plus the two numbers that identify it. */
export interface SheetData {
  snapshot: CertificateSnapshot;
  serial: string;
  verificationCode: string;
  state: CertificateState;
}

/**
 * The value a placed field prints, given the frozen snapshot.
 *
 * One function, so the design preview and the printed page cannot disagree about what `rank` means. A key with no value
 * (a participation certificate has no rank) prints nothing rather than the word «null» or a stray label.
 */
export function fieldValue(field: TemplateField, sheet: SheetData, locale: 'ar' | 'en'): string {
  const arabic = locale !== 'en';
  const { snapshot } = sheet;
  switch (field.fieldKey) {
    case 'member_name':
      return snapshot.memberName;
    case 'subject':
      return snapshot.subjectAr;
    case 'rank': {
      // The rank's own parts name it in the member's form («مرشدة ثانية»); a snapshot that predates them, or a rank
      // stored as one string, prints that string unchanged.
      const composed = rankName(snapshotRank(snapshot), snapshot.memberGender);
      return composed === '' ? snapshot.rankNameAr ?? '' : composed;
    }
    case 'activity':
      return snapshot.activityTitleAr ?? snapshot.badgeNameAr ?? '';
    case 'date':
      return snapshot.issuedOn === '' ? '' : formatDate(snapshot.issuedOn, locale);
    case 'serial':
      return sheet.serial;
    case 'verification_code':
      return sheet.verificationCode;
    case 'org_name':
      return snapshot.orgNameAr;
    case 'header':
    case 'footer':
    case 'signature':
    case 'custom':
      // A design's own line may carry `{verb:…}`; the person's form fills it. Nothing gendered is typed into a design.
      return resolveWording(
        (arabic ? field.labelAr : field.labelEn ?? field.labelAr) ?? '',
        snapshot.memberGender,
        snapshotRank(snapshot),
      );
    default:
      return '';
  }
}

/** The two identifying lines, labelled the way the paper labels them. A template may place them anywhere. */
export function identifyingLine(prefixKey: 'serial' | 'code', value: string, t: (key: string) => string): string {
  return `${t(`certificates.fieldLabel.${prefixKey}`)}: ${value}`;
}
