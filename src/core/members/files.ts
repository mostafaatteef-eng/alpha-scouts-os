import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type MemberDocumentKind =
  | 'personal_photo'
  | 'birth_certificate'
  | 'guardian_consent'
  | 'identity_document'
  | 'certificate'
  | 'other';

export interface MemberDocument {
  id: string;
  kind: MemberDocumentKind;
  storagePath: string;
  mimeType: string;
  byteSize: number;
  expiresOn: string | null;
  reviewStatus: 'submitted' | 'approved' | 'rejected';
  reviewNote: string | null;
  version: number;
  createdAt: string;
}

export type MemberFilesResult =
  | { ok: true; documents: MemberDocument[] }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error' };

export type MemberFileWrite =
  | { ok: true; document: MemberDocument }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'invalid_file' | 'error' };

export interface MemberFilesRepository {
  readonly isConfigured: boolean;
  list(memberId: string): Promise<MemberFilesResult>;
  upload(memberId: string, kind: MemberDocumentKind, file: File, expiresOn?: string): Promise<MemberFileWrite>;
  signedUrl(path: string): Promise<string | null>;
}

const ALLOWED = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_BYTES = 25 * 1024 * 1024;

function mapDocument(row: Record<string, unknown>): MemberDocument {
  return {
    id: String(row.id),
    kind: String(row.kind) as MemberDocumentKind,
    storagePath: String(row.storage_path),
    mimeType: String(row.mime_type),
    byteSize: Number(row.byte_size),
    expiresOn: row.expires_on ? String(row.expires_on) : null,
    reviewStatus: (String(row.review_status ?? 'submitted')) as MemberDocument['reviewStatus'],
    reviewNote: row.review_note ? String(row.review_note) : null,
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
  };
}

export class UnconfiguredMemberFilesRepository implements MemberFilesRepository {
  readonly isConfigured = false;
  async list(): Promise<MemberFilesResult> { return { ok: false, reason: 'not_configured' }; }
  async upload(): Promise<MemberFileWrite> { return { ok: false, reason: 'not_configured' }; }
  async signedUrl(): Promise<null> { return null; }
}

export class SupabaseMemberFilesRepository implements MemberFilesRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async context() {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.auth.getSession();
    if (error || !data.session) return { db, session: null };
    return { db, session: data.session };
  }

  async list(memberId: string): Promise<MemberFilesResult> {
    try {
      const { db, session } = await this.context();
      if (!session) return { ok: false, reason: 'no_session' };
      const { data, error } = await db.from('documents')
        .select('id,kind,storage_path,mime_type,byte_size,expires_on,review_status,review_note,version,created_at')
        .eq('owner_type', 'member')
        .eq('owner_id', memberId)
        .order('created_at', { ascending: false });
      if (error) return { ok: false, reason: error.code === '42501' ? 'forbidden' : 'error' };
      return { ok: true, documents: ((data ?? []) as Record<string, unknown>[]).map(mapDocument) };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }

  async upload(memberId: string, kind: MemberDocumentKind, file: File, expiresOn = ''): Promise<MemberFileWrite> {
    if (!ALLOWED.has(file.type) || file.size <= 0 || file.size > MAX_BYTES) {
      return { ok: false, reason: 'invalid_file' };
    }
    try {
      const { db, session } = await this.context();
      if (!session) return { ok: false, reason: 'no_session' };
      const safeName = file.name.normalize('NFKC').replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(-90) || 'document';
      const path = `${memberId}/${crypto.randomUUID()}-${safeName}`;
      const uploaded = await db.storage.from('member-documents-private').upload(path, file, {
        contentType: file.type,
        cacheControl: '3600',
        upsert: false,
      });
      if (uploaded.error) return { ok: false, reason: uploaded.error.message.includes('permission') ? 'forbidden' : 'error' };

      const inserted = await db.from('documents').insert({
        owner_type: 'member',
        owner_id: memberId,
        kind,
        storage_path: path,
        mime_type: file.type,
        byte_size: file.size,
        uploaded_by: session.user.id,
        expires_on: expiresOn || null,
        review_status: 'submitted',
        version: 1,
      }).select('id,kind,storage_path,mime_type,byte_size,expires_on,review_status,review_note,version,created_at').single();

      if (inserted.error || !inserted.data) {
        // Best-effort rollback: metadata is authoritative; an orphaned private object is not exposed publicly.
        await db.storage.from('member-documents-private').remove([path]);
        return { ok: false, reason: inserted.error?.code === '42501' ? 'forbidden' : 'error' };
      }
      return { ok: true, document: mapDocument(inserted.data as Record<string, unknown>) };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }

  async signedUrl(path: string): Promise<string | null> {
    try {
      const { db, session } = await this.context();
      if (!session) return null;
      const { data, error } = await db.storage.from('member-documents-private').createSignedUrl(path, 60);
      return error ? null : data.signedUrl;
    } catch {
      return null;
    }
  }
}

let cached: MemberFilesRepository | null = null;
export function getMemberFilesRepository(): MemberFilesRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseMemberFilesRepository(env) : new UnconfiguredMemberFilesRepository();
  return cached;
}
export function setMemberFilesRepository(repository: MemberFilesRepository | null): void {
  cached = repository;
}
