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
import { getPermissionRepository } from '../permissions';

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
  /** The approved copy in the public bucket. NULL while the row is a draft: there is nothing public yet. */
  storagePath: string | null;
  /** The original in the private bucket. Never served to a visitor. */
  privatePath: string | null;
  /** What the uploaded file weighs, so publishing can verify the copy it is about to show. */
  byteSize: number | null;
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
  byteSize?: number | null;
  contentSha256?: string | null;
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
export type MediaWrite =
  | { ok: true; path?: string }
  | { ok: false; reason: 'forbidden' | 'error' | 'not_configured' | 'orphan'; message: string };

/** What an upload leaves behind: where the original is, and enough to verify its published copy later. */
export type UploadResult =
  | { ok: true; storagePath: string; byteSize: number; contentSha256: string | null }
  | { ok: false; message: string };

export interface MediaRepository {
  readonly isConfigured: boolean;
  loadPublic(): Promise<{ ok: true; items: MediaItem[] } | { ok: false; reason: MediaFailure; messageKey: string }>;
  loadAdmin(): Promise<
    | { ok: true; rows: MediaRow[]; canCreate: boolean; canApprove: boolean }
    | { ok: false; reason: MediaFailure; messageKey: string }
  >;
  upload(file: File): Promise<UploadResult>;
  create(draft: MediaDraft): Promise<MediaWrite>;
  publish(row: MediaRow): Promise<MediaWrite>;
  unpublish(row: MediaRow, reason: string): Promise<MediaWrite>;
}

const PUBLIC_BUCKET = 'media-public';
/** Uploads land here: private, readable only by staff who may add media. */
const PRIVATE_BUCKET = 'media-private';
/**
 * Where a published copy is written first, so a partial upload never sits at the final path.
 *
 * The temporary key lives in the public bucket because a move cannot cross buckets, and the public bucket is
 * readable object by object. The suffix is random rather than the row id, so a half-written file is not at a
 * path anyone can guess, and it exists for the seconds between the upload and the move. That is a deliberate
 * trade-off, not a protection: a public bucket has no private area, and this is written down in
 * `ARCHITECTURE.md` §11a rather than implied.
 */
const TEMP_PREFIX = 'published/.tmp-';
const tempKey = (): string =>
  `${TEMP_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.jpg`;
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
  storage_path: string | null;
  display_order: number;
  /** Present on the staff list only: a visitor is never granted these columns. */
  private_path?: string | null;
  byte_size?: number | null;
}

interface AdminRow extends PublicRow {
  private_path: string | null;
  byte_size: number | null;
  status: string;
  consent_basis: string | null;
  consent_given_by: string | null;
  consent_recorded_on: string | null;
  published_at: string | null;
  unpublished_reason: string | null;
}

/**
 * The columns a visitor may read, and only those.
 *
 * 0036 granted `anon` a column-by-column select, and `private_path` is not among them — deliberately, because the
 * path of the original is not the visitor's business. Asking for it here would fail the whole query with 42501 and
 * the page would show no pictures at all, which is why the public read and the staff read no longer share a list.
 */
const PUBLIC_COLUMNS =
  'id, kind, title_ar, title_en, description_ar, description_en, alt_ar, alt_en, storage_path, display_order, status, published_at';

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
    // Not readable by a visitor, and not needed by the public page: the original and its size are staff facts.
    privatePath: row.private_path ?? null,
    byteSize: row.byte_size ?? null,
    // A draft has no public copy yet, so it has no public URL; the screen shows a placeholder instead of a
    // path that would 404.
    publicUrl: row.storage_path ? publicMediaUrl(baseUrl, row.storage_path) : '',
    displayOrder: row.display_order,
  };
}

/**
 * Re-encode an image in the browser before it leaves the machine.
 *
 * `createImageBitmap` + canvas drops every metadata block: EXIF, GPS, XMP, ICC. It also normalises the
 * format, so an upload cannot carry a payload hidden in an unfamiliar container.
 */
export async function stripMetadata(file: File, quality = 0.82, maxEdge = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  // A phone photo is 12 megapixels; the page shows it at 800 at most. Re-encoding at full size is what makes a
  // gallery expensive — and every picture is stored twice (original + approved copy). Downscaling to a long edge
  // of 1600 takes a 3 MB photo to about 300 KB without a visible difference at the size it is displayed.
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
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
  async upload(): Promise<UploadResult> {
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

    const [rows, permissions] = await Promise.all([db.rpc('list_media_publications'), getPermissionRepository().load()]);
    if (rows.error) {
      if (rows.error.code === '42501') return { ok: false as const, reason: 'forbidden' as const, messageKey: 'media.states.forbidden' };
      return { ok: false as const, reason: 'error' as const, messageKey: 'media.states.error' };
    }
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
      canCreate: permissions.canAnywhere('media.create'),
      canApprove: permissions.canAnywhere('media.approve'),
    };
  }

  async upload(file: File): Promise<UploadResult> {
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) return { ok: false, message: 'media.states.noSession' };

    let blob: Blob;
    try {
      blob = await stripMetadata(file);
    } catch {
      return { ok: false, message: 'media.errors.image' };
    }

    // The original goes to the private bucket. Nothing a visitor can reach exists until it is published.
    const slug = (file.name || 'image').replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'image';
    const storagePath = `${slug}-${Date.now().toString(36)}.jpg`;
    const { error } = await db.storage.from(PRIVATE_BUCKET).upload(storagePath, blob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: true, storagePath, byteSize: blob.size, contentSha256: await sha256Hex(blob) };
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
      p_byte_size: draft.byteSize ?? null,
      p_content_sha256: draft.contentSha256 ?? null,
    });
  }

  /**
   * Publishing is one call to a server-side function, not a sequence the browser runs.
   *
   * Copying a file between buckets and updating a row is a transaction across two systems, and a browser cannot
   * make one: every sequence it runs has a moment in the middle where a copy exists without a row, or a row
   * without a copy. `media-publish` owns that sequence, and undoes its own half if the other half refuses. The
   * screen asks once and shows the answer.
   */
  async publish(row: MediaRow): Promise<MediaWrite> {
    return this.invokeMediaPublish({ action: 'publish', id: row.id });
  }

  /**
   * Withdrawing is the same function with a different action: the public copy is deleted, confirmed gone, and only
   * then is the row marked withdrawn — with the copy written back from the original if that last step fails.
   */
  async unpublish(row: MediaRow, reason: string): Promise<MediaWrite> {
    // A row with no recorded original cannot be withdrawn: deleting its only copy would leave nothing to publish
    // again. The function refuses it too; refusing here as well means the person sees why without a round trip.
    if (!row.privatePath) return { ok: false, reason: 'forbidden', message: 'media.errors.noOriginal' };
    return this.invokeMediaPublish({ action: 'withdraw', id: row.id, reason });
  }

  /** The one place the screen talks to the publish function, so the error mapping exists once. */
  private async invokeMediaPublish(body: {
    action: 'publish' | 'withdraw';
    id: string;
    reason?: string;
  }): Promise<MediaWrite> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.functions.invoke('media-publish', { body });
    if (error) {
      // `context` carries the function's own status and body; a 409 is a refusal the person can act on, a 500 is
      // the infrastructure, and they must not look the same.
      const status = (error as { context?: { status?: number } }).context?.status;
      if (status === 403) return { ok: false, reason: 'forbidden', message: 'media.errors.forbidden' };
      if (status === 500) {
        const detail = (data as { error?: string } | null)?.error;
        if (detail === 'copy_left_behind') return { ok: false, reason: 'orphan', message: 'media.errors.copyLeftBehind' };
        return { ok: false, reason: 'error', message: 'media.writes.error' };
      }
      if (status === 409) {
        const detail = (data as { error?: string } | null)?.error;
        if (detail === 'no_original') return { ok: false, reason: 'forbidden', message: 'media.errors.noOriginal' };
        if (detail === 'publish_refused') return { ok: false, reason: 'error', message: 'media.errors.publishCopy' };
        return { ok: false, reason: 'error', message: 'media.writes.error' };
      }
      return { ok: false, reason: 'error', message: 'media.writes.error' };
    }
    const result = data as { ok?: boolean; error?: string; rolled_back?: boolean; restored?: boolean } | null;
    if (result?.ok === true) return { ok: true };
    if (result?.error === 'no_original') return { ok: false, reason: 'forbidden', message: 'media.errors.noOriginal' };
    return { ok: false, reason: 'error', message: 'media.writes.error' };
  }

}

/** The SHA-256 of the encoded bytes, recorded with the row so the copy can be tied to the upload. */
async function sha256Hex(blob: Blob): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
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
