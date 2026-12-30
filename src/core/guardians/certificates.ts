/**
 * The guardian's certificates: what each of their children was issued, and the paper for one of them.
 *
 * `app.guardian_certificates()` (0324) takes no argument. The children come from the guardian link the organisation
 * recorded (`member_guardians` → `guardians.user_id`), not from an id this layer could get wrong, and
 * `app.guardian_certificate_print()` refuses a certificate that does not belong to one of those children. So the screen
 * never names a member and never widens a read.
 *
 * The paper itself is not composed here either: the payload is the same one the scout's own screen and the
 * administrator's print run receive, so a guardian's copy is the certificate that was issued, not a second rendering.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { toTemplate } from '../certificates';
import type { MemberPortalRead } from '../member/portal';
import {
  toMyAsk,
  toMyCertificate,
  toSnapshot,
  type MyCertificate,
  type MyCertificateAsk,
  type MyCertificatePaper,
} from '../member/certificates';

export interface GuardianChildCertificates {
  memberId: string;
  scoutCode: string;
  name: string;
  relation: string;
  isPrimary: boolean;
  status: string;
  /** Whether the organisation has an active design; without one nobody can be issued a certificate. */
  designReady: boolean;
  certificates: MyCertificate[];
  pending: MyCertificateAsk[];
}

export interface GuardianCertificateRepository {
  readonly isConfigured: boolean;
  load(): Promise<MemberPortalRead<GuardianChildCertificates[]>>;
  paper(certificateId: string): Promise<MemberPortalRead<MyCertificatePaper>>;
  /** A short-lived link to the design's artwork. Null when the design draws its own paper, or the caller may not read it. */
  backgroundUrl(path: string): Promise<string | null>;
}

const failure = (reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): MemberPortalRead<never> => ({
  ok: false,
  reason,
  messageKey: `parent.states.${reason}`,
});

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

export function toChild(row: Row): GuardianChildCertificates {
  return {
    memberId: text(row.member_id),
    scoutCode: text(row.scout_code),
    name: text(row.name),
    relation: text(row.relation),
    isPrimary: row.is_primary === true,
    status: text(row.status),
    designReady: row.design_ready === true,
    certificates: rows(row.certificates).map(toMyCertificate),
    pending: rows(row.pending).map(toMyAsk),
  };
}

export class UnconfiguredGuardianCertificateRepository implements GuardianCertificateRepository {
  readonly isConfigured = false;
  async load() { return failure('not_configured'); }
  async paper() { return failure('not_configured'); }
  async backgroundUrl() { return null; }
}

export class SupabaseGuardianCertificateRepository implements GuardianCertificateRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async load(): Promise<MemberPortalRead<GuardianChildCertificates[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('guardian_certificates');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Row;
    return { ok: true, data: rows(body.children).map(toChild) };
  }

  async paper(certificateId: string): Promise<MemberPortalRead<MyCertificatePaper>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('guardian_certificate_print', { p_certificate: certificateId });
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
   * The design's artwork, signed for the caller. A guardian may not read the member's object, so a refusal is answered
   * with null: the sheet draws its own paper, and a missing background is a quieter outcome than a failed page.
   */
  async backgroundUrl(path: string): Promise<string | null> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return null;
    const { data, error } = await db.storage.from('certificates').createSignedUrl(path, 600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }
}

let cached: GuardianCertificateRepository | null = null;

export function getGuardianCertificateRepository(): GuardianCertificateRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env)
    ? new SupabaseGuardianCertificateRepository(env)
    : new UnconfiguredGuardianCertificateRepository();
  return cached;
}

export function setGuardianCertificateRepository(repository: GuardianCertificateRepository | null): void {
  cached = repository;
}
