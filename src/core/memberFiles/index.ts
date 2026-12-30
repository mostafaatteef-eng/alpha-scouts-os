/**
 * M19 — member files (0282), over the link records 0122 already owns.
 *
 * A document here is a link: a kind, a description, an HTTPS address, a document date and an expiry. There are no bytes
 * (B-04), so there is nothing to upload and nothing to delete — a wrong link is archived with a reason and the record
 * stays, which is what the audit reads later.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type DocumentState = 'valid' | 'expiring' | 'expired' | 'archived';

export interface MemberFileRow {
  documentId: string;
  memberId: string;
  memberNameAr: string;
  scoutCode: string;
  unitAr: string | null;
  kind: string;
  description: string;
  externalUrl: string;
  documentDate: string;
  expiresOn: string | null;
  state: DocumentState;
  daysLeft: number | null;
  createdByName: string | null;
  archivedReason: string | null;
}

export interface MemberFilesCapabilities { view: boolean; update: boolean }

export type Failure = { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'; messageKey: string };
export type Outcome<T> = { ok: true; data: T } | Failure;

export interface MemberFilesRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<Outcome<MemberFilesCapabilities>>;
  overview(state: DocumentState | null): Promise<Outcome<MemberFileRow[]>>;
  archive(documentId: string, reason: string): Promise<Outcome<true>>;
}

const failure = (reason: Failure['reason']): Failure => ({ ok: false, reason, messageKey: `documents.states.${reason}` });

const row = (r: Record<string, unknown>): MemberFileRow => ({
  documentId: String(r.document_id), memberId: String(r.member_id), memberNameAr: String(r.member_name_ar),
  scoutCode: String(r.scout_code), unitAr: r.unit_ar ? String(r.unit_ar) : null,
  kind: String(r.kind), description: String(r.description), externalUrl: String(r.external_url),
  documentDate: String(r.document_date), expiresOn: r.expires_on ? String(r.expires_on) : null,
  state: String(r.state) as DocumentState,
  daysLeft: r.days_left === null || r.days_left === undefined ? null : Number(r.days_left),
  createdByName: r.created_by_name ? String(r.created_by_name) : null,
  archivedReason: r.archived_reason ? String(r.archived_reason) : null,
});

export class UnconfiguredMemberFilesRepository implements MemberFilesRepository {
  readonly isConfigured = false;
  capabilities = async (): Promise<Outcome<MemberFilesCapabilities>> => failure('not_configured');
  overview = async (): Promise<Outcome<MemberFileRow[]>> => failure('not_configured');
  archive = async (): Promise<Outcome<true>> => failure('not_configured');
}

export class SupabaseMemberFilesRepository implements MemberFilesRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async db() {
    const client = getSupabaseClient(this.env);
    const data = await currentSession(client);
    return { client, session: data.session };
  }

  async capabilities(): Promise<Outcome<MemberFilesCapabilities>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.rpc('member_files_capabilities');
      if (error || !data) return failure(error?.code === '42501' ? 'forbidden' : 'error');
      const body = data as Record<string, unknown>;
      return { ok: true, data: { view: body.view === true, update: body.update === true } };
    } catch { return failure('error'); }
  }

  async overview(state: DocumentState | null): Promise<Outcome<MemberFileRow[]>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { data, error } = await client.rpc('member_documents_overview', { p_state: state });
      if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
      return { ok: true, data: ((data ?? []) as Record<string, unknown>[]).map(row) };
    } catch { return failure('error'); }
  }

  async archive(documentId: string, reason: string): Promise<Outcome<true>> {
    try {
      const { client, session } = await this.db();
      if (!session) return failure('no_session');
      const { error } = await client.rpc('archive_member_document', { p_document: documentId, p_reason: reason.trim() });
      if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
      return { ok: true, data: true };
    } catch { return failure('error'); }
  }
}

let repository: MemberFilesRepository | null = null;

export function getMemberFilesRepository(): MemberFilesRepository {
  if (repository) return repository;
  const env = readAuthEnv();
  repository = isAuthConfigured(env) ? new SupabaseMemberFilesRepository(env) : new UnconfiguredMemberFilesRepository();
  return repository;
}

/** Development previews install a fixture here; production never calls this. */
export function setMemberFilesRepository(next: MemberFilesRepository): void {
  repository = next;
}
