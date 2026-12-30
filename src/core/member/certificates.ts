/**
 * The scout's own certificates: what was issued to him, and the paper for one of them.
 *
 * `app.my_certificates()` (0268) takes no argument and reads the member from the signed-in account, so there is no id
 * for this layer to get wrong — the same rule the rest of the member portal follows. `app.my_certificate_print()` is
 * the one call that names a certificate, and the database refuses an id that does not belong to the caller; the screen
 * only ever passes ids the first read gave it.
 *
 * The paper itself is not composed here. The template and the frozen snapshot arrive in the shape `CertificateSheet`
 * already draws, so a scout's certificate and the administrator's print run are the same page, and a change to the
 * paper is a change in one component.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import {
  toTemplate,
  type CertificateKind,
  type CertificateSnapshot,
  type CertificateState,
  type CertificateTemplate,
} from '../certificates';
import type { MemberPortalRead } from './portal';

export interface MyCertificate {
  id: string;
  serial: string;
  /** The second half of the public check. It is printed on the paper and shown on the screen. */
  verificationCode: string;
  kind: CertificateKind;
  subjectAr: string;
  /** `YYYY-MM-DD`. */
  issuedOn: string;
  state: CertificateState;
  templateNameAr: string | null;
  /** `YYYY-MM-DD`, present only on a certificate that was withdrawn. */
  revokedOn: string | null;
}

/** An ask that is waiting for the group leader. It has no serial yet — that is what «not issued» means. */
export interface MyCertificateAsk {
  kind: CertificateKind;
  subjectAr: string;
  issuedOn: string;
  requestedAt: string;
}

export interface MyCertificateFile {
  certificates: MyCertificate[];
  pending: MyCertificateAsk[];
  /**
   * Whether the organisation has an active design. Without one nobody can be issued a certificate, and the empty
   * state has to say that instead of asking the scout to wait for something no one can do.
   */
  designReady: boolean;
}

export interface MyCertificatePaper {
  template: CertificateTemplate;
  certificate: {
    id: string;
    serial: string;
    verificationCode: string;
    state: CertificateState;
    snapshot: CertificateSnapshot;
  };
}

export interface MyCertificateRepository {
  readonly isConfigured: boolean;
  load(): Promise<MemberPortalRead<MyCertificateFile>>;
  paper(certificateId: string): Promise<MemberPortalRead<MyCertificatePaper>>;
  /** A short-lived link to the design's artwork. Null when the design draws its own paper (the seeded one does). */
  backgroundUrl(path: string): Promise<string | null>;
}

const failure = (reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): MemberPortalRead<never> => ({
  ok: false,
  reason,
  messageKey: `memberPortal.states.${reason}`,
});

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

const KIND_SET: CertificateKind[] = ['rank', 'badge', 'activity', 'service', 'participation', 'appreciation'];

function toKind(value: unknown): CertificateKind {
  return KIND_SET.includes(value as CertificateKind) ? (value as CertificateKind) : 'participation';
}

export function toMyCertificate(row: Row): MyCertificate {
  return {
    id: text(row.id),
    serial: text(row.serial),
    verificationCode: text(row.verification_code),
    kind: toKind(row.kind),
    subjectAr: text(row.subject_ar),
    issuedOn: text(row.issued_on).slice(0, 10),
    state: row.state === 'revoked' ? 'revoked' : 'issued',
    templateNameAr: textOrNull(row.template_name_ar),
    revokedOn: textOrNull(row.revoked_on),
  };
}

export function toMyAsk(row: Row): MyCertificateAsk {
  return {
    kind: toKind(row.kind),
    subjectAr: text(row.subject_ar),
    issuedOn: text(row.issued_on).slice(0, 10),
    requestedAt: text(row.requested_at).slice(0, 10),
  };
}

export function toSnapshot(value: unknown): CertificateSnapshot {
  const snapshot = (value ?? {}) as Row;
  return {
    memberName: text(snapshot.member_name),
    scoutCode: text(snapshot.scout_code),
    stageNameAr: textOrNull(snapshot.stage_name_ar),
    unitNameAr: textOrNull(snapshot.unit_name_ar),
    rankNameAr: textOrNull(snapshot.rank_name_ar),
    badgeNameAr: textOrNull(snapshot.badge_name_ar),
    activityTitleAr: textOrNull(snapshot.activity_title_ar),
    orgNameAr: text(snapshot.org_name_ar),
    templateNameAr: text(snapshot.template_name_ar),
    subjectAr: text(snapshot.subject_ar),
    issuedOn: text(snapshot.issued_on),
    memberGender: snapshot.member_gender === 'female' ? 'female' : snapshot.member_gender === 'male' ? 'male' : null,
    rankStageAr: textOrNull(snapshot.rank_stage_ar),
    rankStageFemaleAr: textOrNull(snapshot.rank_stage_female_ar),
    rankLevel: snapshot.rank_level === null || snapshot.rank_level === undefined ? null : Number(snapshot.rank_level),
  };
}

export class UnconfiguredMyCertificateRepository implements MyCertificateRepository {
  readonly isConfigured = false;
  async load() { return failure('not_configured'); }
  async paper() { return failure('not_configured'); }
  async backgroundUrl() { return null; }
}

export class SupabaseMyCertificateRepository implements MyCertificateRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async load(): Promise<MemberPortalRead<MyCertificateFile>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_certificates');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Row;
    return {
      ok: true,
      data: {
        certificates: rows(body.certificates).map(toMyCertificate),
        pending: rows(body.pending).map(toMyAsk),
        designReady: body.designReady === true,
      },
    };
  }

  async paper(certificateId: string): Promise<MemberPortalRead<MyCertificatePaper>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_certificate_print', { p_certificate: certificateId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as { template?: unknown; certificates?: unknown };
    const first = rows(body.certificates)[0];
    if (!body.template || !first) return failure('error');
    return {
      ok: true,
      data: {
        template: toTemplate(body.template as Parameters<typeof toTemplate>[0]),
        certificate: {
          id: text(first.id),
          serial: text(first.serial),
          verificationCode: text(first.verification_code),
          state: first.state === 'revoked' ? 'revoked' : 'issued',
          snapshot: toSnapshot(first.snapshot),
        },
      },
    };
  }

  /**
   * The design's artwork, signed for the caller. 0268 lets a member read the object behind a certificate issued to
   * him, so this answers where the staff print's own signing would have refused him.
   */
  async backgroundUrl(path: string): Promise<string | null> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return null;
    const { data, error } = await db.storage.from('certificates').createSignedUrl(path, 600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }
}

let cached: MyCertificateRepository | null = null;

export function getMyCertificateRepository(): MyCertificateRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseMyCertificateRepository(env) : new UnconfiguredMyCertificateRepository();
  return cached;
}

export function setMyCertificateRepository(repository: MyCertificateRepository | null): void {
  cached = repository;
}
