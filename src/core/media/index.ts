/**
 * Media publications: what the public page is allowed to show.
 *
 * The list a visitor reads comes from the database, not from the bundle: a photograph is public because a
 * row says it is published, with a consent recorded against it. This layer moves bytes and rows; it never
 * decides what may be published.
 *
 * Two rules live here because they are about the image itself, not the record:
 *   - every file is re-encoded through a canvas before upload, which drops EXIF (including GPS) and any
 *     other embedded metadata — the browser never sends the camera's coordinates anywhere;
 *   - the public URL is derived from the stored path, so no image path is written in the code.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type MediaKind = 'image' | 'poster';
export type MediaStatus = 'draft' | 'published' | 'unpublished';

export interface MediaItem {
  id: string;
  kind: MediaKind;
  titleAr: string;
  titleEn: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  altAr: string;
  altEn: string | null;
  storagePath: string;
  publicUrl: string;
  displayOrder: number;
}

export interface MediaRow extends MediaItem {
  status: MediaStatus;
  consentBasis: string | null;
  consentGivenBy: string | null;
  consentRecordedOn: string | null;
  publishedAt: string | null;
  unpublishedReason: string | null;
}

export interface MediaDraft {
  storagePath: string;
  kind: MediaKind;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  altAr: string;
  altEn: string;
  displayOrder: number;
  consentBasis: string;
  consentGivenBy: string;
  consentRecordedOn: string;
}

export type MediaFailure = 'not_configured' | 'no_session' | 'error' | 'forbidden';
export type MediaWrite = { ok: true; path?: string } | { ok: false; reason: 'forbidden' | 'error' | 'not_configured'; message: string };

export interface MediaRepository {
  readonly isConfigured: boolean;
  loadPublic(): Promise<{ ok: true; items: MediaItem[] } | { ok: false; reason: MediaFailure; messageKey: string }>;
  loadAdmin(): Promise<
    | { ok: true; rows: MediaRow[]; canCreate: boolean; canApprove: boolean }
    | { ok: false; reason: MediaFailure; messageKey: string }
  >;
  upload(file: File): Promise<{ ok: true; storagePath: string } | { ok: false; message: string }>;
  create(draft: MediaDraft): Promise<MediaWrite>;
  publish(id: string): Promise<MediaWrite>;
  unpublish(id: string, reason: string): Promise<MediaWrite>;
}

const PUBLIC_BUCKET = 'media-public';
const NOT_CONFIGURED: MediaWrite = { ok: false, reason: 'not_configured', message: 'media.states.notConfigured' };

interface PublicRow {
  id: string;
  kind: string;
  title_ar: string;
  title_en: string | null;
  description_ar: string | null;
  description_en: string | null;
  alt_ar: string;
  alt_en: string | null;
  storage_path: string;
  display_order: number;
}

interface AdminRow extends PublicRow {
  status: string;
  consent_basis: string | null;
  consent_given_by: string | null;
  consent_recorded_on: string | null;
  published_at: string | null;
  unpublished_reason: string | null;
}

const PUBLIC_COLUMNS =
  'id, kind, title_ar, title_en, description_ar, description_en, alt_ar, alt_en, storage_path, display_order';

/** A stored object path becomes a URL here, once, so the page never assembles one itself. */
export function publicMediaUrl(baseUrl: string, storagePath: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${PUBLIC_BUCKET}/${storagePath.replace(/^\/+/, '')}`;
}

function toItem(row: PublicRow, baseUrl: string): MediaItem {
  return {
    id: row.id,
    kind: row.kind === 'poster' ? 'poster' : 'image',
    titleAr: row.title_ar,
    titleEn: row.title_en,
    descriptionAr: row.description_ar,
    descriptionEn: row.description_en,
    altAr: row.alt_ar,
    altEn: row.alt_en,
    storagePath: row.storage_path,
    publicUrl: publicMediaUrl(baseUrl, row.storage_path),
    displayOrder: row.display_order,
  };
}

/**
 * Re-encode an image in the browser before it leaves the machine.
 *
 * `createImageBitmap` + canvas drops every metadata block: EXIF, GPS, XMP, ICC. It also normalises the
 * format, so an upload cannot carry a payload hidden in an unfamiliar container.
 */
export async function stripMetadata(file: File, quality = 0.88): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode failed'))), 'image/jpeg', quality);
  });
}

export class UnconfiguredMediaRepository implements MediaRepository {
  readonly isConfigured = false;
  async loadPublic() {
    return { ok: false as const, reason: 'not_configured' as const, messageKey: 'media.states.notConfigured' };
  }
  async loadAdmin() {
    return { ok: false as const, reason: 'not_configured' as const, messageKey: 'media.states.notConfigured' };
  }
  async upload(): Promise<{ ok: true; storagePath: string } | { ok: false; message: string }> {
    return { ok: false, message: 'media.states.notConfigured' };
  }
  async create(): Promise<MediaWrite> {
    return NOT_CONFIGURED;
  }
  async publish(): Promise<MediaWrite> {
    return NOT_CONFIGURED;
  }
  async unpublish(): Promise<MediaWrite> {
    return NOT_CONFIGURED;
  }
}

export class SupabaseMediaRepository implements MediaRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  /** The project URL is required by the factory before this class is built; this keeps that explicit. */
  private baseUrl(): string {
    return this.env.VITE_SUPABASE_URL ?? '';
  }

  async loadPublic() {
    const db = getSupabaseClient(this.env);
    // The anon grant is column by column and the policy already limits rows to published ones, so the
    // query does not filter by status: a client that forgot to filter could not leak an unpublished row.
    const { data, error } = await db
      .from('media_publications')
      .select(PUBLIC_COLUMNS)
      .order('display_order', { ascending: true })
      .order('published_at', { ascending: false });
    if (error) return { ok: false as const, reason: 'error' as const, messageKey: 'media.states.error' };
    return { ok: true as const, items: ((data ?? []) as PublicRow[]).map((r) => toItem(r, this.baseUrl())) };
  }

  async loadAdmin() {
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) return { ok: false as const, reason: 'no_session' as const, messageKey: 'media.states.noSession' };

    const [rows, permissions] = await Promise.all([db.rpc('list_media_publications'), db.rpc('my_permissions')]);
    if (rows.error) {
      if (rows.error.code === '42501') return { ok: false as const, reason: 'forbidden' as const, messageKey: 'media.states.forbidden' };
      return { ok: false as const, reason: 'error' as const, messageKey: 'media.states.error' };
    }
    const granted = new Set(((permissions.data ?? []) as { permission_code: string }[]).map((p) => p.permission_code));
    return {
      ok: true as const,
      rows: ((rows.data ?? []) as AdminRow[]).map((r) => ({
        ...toItem(r, this.baseUrl()),
        status: r.status as MediaStatus,
        consentBasis: r.consent_basis,
        consentGivenBy: r.consent_given_by,
        consentRecordedOn: r.consent_recorded_on,
        publishedAt: r.published_at,
        unpublishedReason: r.unpublished_reason,
      })),
      canCreate: granted.has('media.create'),
      canApprove: granted.has('media.approve'),
    };
  }

  async upload(file: File): Promise<{ ok: true; storagePath: string } | { ok: false; message: string }> {
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) return { ok: false, message: 'media.states.noSession' };

    let blob: Blob;
    try {
      blob = await stripMetadata(file);
    } catch {
      return { ok: false, message: 'media.errors.image' };
    }

    const slug = (file.name || 'image').replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'image';
    const storagePath = `${slug}-${Date.now().toString(36)}.jpg`;
    const { error } = await db.storage.from(PUBLIC_BUCKET).upload(storagePath, blob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: true, storagePath };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<MediaWrite> {
    const db = getSupabaseClient(this.env);
    const { error } = await db.rpc(fn, args);
    if (!error) return { ok: true };
    if (error.code === '42501' || /permission|not allowed/i.test(error.message)) {
      return { ok: false, reason: 'forbidden', message: 'media.writes.forbidden' };
    }
    return { ok: false, reason: 'error', message: error.message };
  }

  create(draft: MediaDraft): Promise<MediaWrite> {
    return this.call('create_media_publication', {
      p_storage_path: draft.storagePath,
      p_kind: draft.kind,
      p_title_ar: draft.titleAr,
      p_title_en: draft.titleEn || null,
      p_description_ar: draft.descriptionAr || null,
      p_description_en: draft.descriptionEn || null,
      p_alt_ar: draft.altAr || draft.titleAr,
      p_alt_en: draft.altEn || null,
      p_display_order: draft.displayOrder,
      p_consent_basis: draft.consentBasis || null,
      p_consent_given_by: draft.consentGivenBy || null,
      p_consent_recorded_on: draft.consentRecordedOn || null,
    });
  }

  publish(id: string): Promise<MediaWrite> {
    return this.call('publish_media', { p_id: id });
  }

  unpublish(id: string, reason: string): Promise<MediaWrite> {
    return this.call('unpublish_media', { p_id: id, p_reason: reason });
  }
}

let cached: MediaRepository | null = null;

export function getMediaRepository(): MediaRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseMediaRepository(env) : new UnconfiguredMediaRepository();
  return cached;
}

/** Test seam: replace the repository without touching the environment. */
export function setMediaRepository(repository: MediaRepository | null): void {
  cached = repository;
}
