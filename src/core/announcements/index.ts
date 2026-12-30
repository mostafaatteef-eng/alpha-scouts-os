/**
 * Announcements (M11): reading the list, writing one, archiving one, and reading the feed.
 *
 * The rules are the database's, and this layer carries its answers unchanged:
 *   * a **state** (draft / scheduled / live / expired / archived) is computed in SQL by `app.announcement_state` and
 *     arrives as a code. It is never re-derived here from dates: two computations of one state disagree the first
 *     time a timezone or a day boundary moves, and the screen would then label a row that the feed has already hidden.
 *   * a **refusal** arrives as `message` = a code and `details` = its parameters as JSON (the shape `app.save_problem`
 *     raises). This module passes both through; the sentence is written in the locales.
 *   * the **audience** is resolved on the server. Nothing here filters a list by role, stage or unit, because a filter
 *     in the browser is not an authorization boundary.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { getPermissionRepository } from '../permissions';

/** The five states the database reports. The screen translates them; it does not compute them. */
export type AnnouncementState = 'draft' | 'scheduled' | 'live' | 'expired' | 'archived';
export type AnnouncementStatus = 'draft' | 'published' | 'archived';
export type AudienceKind = 'all' | 'stage' | 'unit' | 'role';

export interface AnnouncementRow {
  id: string;
  titleAr: string;
  titleEn: string | null;
  bodyAr: string;
  bodyEn: string | null;
  audienceKind: AudienceKind;
  audienceStageId: string | null;
  audienceUnitId: string | null;
  audienceRole: string | null;
  /** The audience's own name, from the row it points at. The word around it comes from the locales. */
  stageNameAr: string | null;
  unitNameAr: string | null;
  roleNameAr: string | null;
  status: AnnouncementStatus;
  state: AnnouncementState;
  /** A Cairo day, `YYYY-MM-DD`. */
  publishOn: string;
  expiresOn: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archiveReason: string | null;
}

export interface AnnouncementDraft {
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  audienceKind: AudienceKind;
  audienceStageId: string;
  audienceUnitId: string;
  audienceRole: string;
  /** A draft is never shown to anyone; published means "from its publication day". */
  status: 'draft' | 'published';
  publishOn: string;
  expiresOn: string;
}

export const EMPTY_ANNOUNCEMENT: AnnouncementDraft = {
  titleAr: '',
  titleEn: '',
  bodyAr: '',
  bodyEn: '',
  audienceKind: 'all',
  audienceStageId: '',
  audienceUnitId: '',
  audienceRole: '',
  status: 'draft',
  publishOn: '',
  expiresOn: '',
};

/** A refusal as the database writes it: a code, and the values the sentence needs. */
export interface AnnouncementProblem {
  code: string;
  params: Record<string, string>;
}

/** Which control a refusal belongs under. A code with no field is shown above the buttons. */
export const PROBLEM_FIELD: Record<string, keyof AnnouncementDraft | null> = {
  title_required: 'titleAr',
  body_required: 'bodyAr',
  status_invalid: 'status',
  audience_kind_invalid: 'audienceKind',
  audience_target_required: 'audienceKind',
  stage_not_found: 'audienceStageId',
  unit_not_found: 'audienceUnitId',
  role_not_found: 'audienceRole',
  publish_date_required: 'publishOn',
  publish_date_format: 'publishOn',
  publish_date_invalid: 'publishOn',
  expiry_date_format: 'expiresOn',
  expiry_date_invalid: 'expiresOn',
  expiry_before_publish: 'expiresOn',
  announcement_not_found: null,
  announcement_archived: null,
  announcement_missing: null,
  reason_required: null,
  already_archived: null,
};

export interface AnnouncementStageOption {
  id: string;
  code: string;
  nameAr: string;
  gender: string;
}

export interface AnnouncementUnitOption {
  id: string;
  code: string;
  nameAr: string;
  stageId: string;
  sectionNameAr: string;
}

export interface AnnouncementRoleOption {
  code: string;
  nameAr: string;
}

export interface AnnouncementOptions {
  stages: AnnouncementStageOption[];
  units: AnnouncementUnitOption[];
  roles: AnnouncementRoleOption[];
}

/** One announcement as its reader sees it. No state, no author: the feed only ever holds live ones. */
export interface AnnouncementFeedItem {
  id: string;
  titleAr: string;
  titleEn: string | null;
  bodyAr: string;
  bodyEn: string | null;
  audienceKind: AudienceKind;
  publishOn: string;
  expiresOn: string | null;
}

export type AnnouncementsFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type AnnouncementsRead<T> =
  | { ok: true; data: T }
  | { ok: false; reason: AnnouncementsFailure; messageKey: string };

export type AnnouncementsWrite =
  | { ok: true; data: { id: string; status: string; state: AnnouncementState } }
  | { ok: false; problem: AnnouncementProblem };

export interface AnnouncementRepository {
  readonly isConfigured: boolean;
  loadAdmin(): Promise<AnnouncementsRead<{ rows: AnnouncementRow[]; canManage: boolean }>>;
  loadOptions(): Promise<AnnouncementsRead<AnnouncementOptions>>;
  save(draft: AnnouncementDraft, id: string | null): Promise<AnnouncementsWrite>;
  archive(id: string, reason: string): Promise<AnnouncementsWrite>;
  loadFeed(): Promise<AnnouncementsRead<AnnouncementFeedItem[]>>;
}

// The key is never built from a raw database code: `not_configured` is a reason, `notConfigured` is a key, and the
// difference is the raw Latin word that used to appear as the page heading in the no-backend state.
const FAILURE_KEY: Record<AnnouncementsFailure, string> = {
  not_configured: 'notConfigured',
  no_session: 'noSession',
  forbidden: 'forbidden',
  error: 'error',
};

const failure = (reason: AnnouncementsFailure): AnnouncementsRead<never> => ({
  ok: false,
  reason,
  messageKey: `announcements.states.${FAILURE_KEY[reason]}`,
});

export class UnconfiguredAnnouncementRepository implements AnnouncementRepository {
  readonly isConfigured = false;
  async loadAdmin() {
    return failure('not_configured');
  }
  async loadOptions() {
    return failure('not_configured');
  }
  async save(): Promise<AnnouncementsWrite> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async archive(): Promise<AnnouncementsWrite> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async loadFeed() {
    return failure('not_configured');
  }
}

/** The row shape the two read functions return, before it is given the names this layer uses. */
interface AdminRow {
  id: string;
  title_ar: string;
  title_en: string | null;
  body_ar: string;
  body_en: string | null;
  audience_kind: string;
  audience_stage_id: string | null;
  audience_unit_id: string | null;
  audience_role: string | null;
  stage_name_ar: string | null;
  unit_name_ar: string | null;
  role_name_ar: string | null;
  status: string;
  state: string;
  publish_on: string;
  expires_on: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  archive_reason: string | null;
}

interface FeedRow {
  id: string;
  title_ar: string;
  title_en: string | null;
  body_ar: string;
  body_en: string | null;
  audience_kind: string;
  publish_on: string;
  expires_on: string | null;
}

interface OptionsBody {
  stages?: { id: string; code: string; name_ar: string; gender: string }[];
  units?: { id: string; code: string; name_ar: string; stage_id: string; section_name_ar: string | null }[];
  roles?: { code: string; name_ar: string }[];
}

const asKind = (value: string): AudienceKind =>
  value === 'stage' || value === 'unit' || value === 'role' ? value : 'all';

const asState = (value: string): AnnouncementState =>
  value === 'scheduled' || value === 'live' || value === 'expired' || value === 'archived' ? value : 'draft';

/**
 * A `date` column arrives as `YYYY-MM-DD` from PostgREST, and the form's date field speaks the same shape, so no
 * conversion happens in either direction. This guards the one case that would silently print a timestamp into a date
 * field: a driver that answers with a full ISO timestamp.
 */
const asDay = (value: string | null): string | null => (value ? value.slice(0, 10) : null);

export class SupabaseAnnouncementRepository implements AnnouncementRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async context() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async loadAdmin(): Promise<AnnouncementsRead<{ rows: AnnouncementRow[]; canManage: boolean }>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const [rows, permissions] = await Promise.all([
      db.rpc('announcements_admin', { p_organization: org.id }),
      getPermissionRepository().load(),
    ]);
    if (rows.error) return failure(rows.error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: {
        rows: ((rows.data ?? []) as AdminRow[]).map((row) => ({
          id: row.id,
          titleAr: row.title_ar,
          titleEn: row.title_en,
          bodyAr: row.body_ar,
          bodyEn: row.body_en,
          audienceKind: asKind(row.audience_kind),
          audienceStageId: row.audience_stage_id,
          audienceUnitId: row.audience_unit_id,
          audienceRole: row.audience_role,
          stageNameAr: row.stage_name_ar,
          unitNameAr: row.unit_name_ar,
          roleNameAr: row.role_name_ar,
          status: (row.status === 'published' || row.status === 'archived' ? row.status : 'draft') as AnnouncementStatus,
          state: asState(row.state),
          publishOn: asDay(row.publish_on) ?? '',
          expiresOn: asDay(row.expires_on),
          createdByName: row.created_by_name,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          archivedAt: row.archived_at,
          archiveReason: row.archive_reason,
        })),
        // The server decides; this only avoids offering a button that is known to be refused.
        canManage: permissions.canAnywhere('announcements.manage'),
      },
    };
  }

  async loadOptions(): Promise<AnnouncementsRead<AnnouncementOptions>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('announcement_options', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as OptionsBody;

    return {
      ok: true,
      data: {
        stages: (body.stages ?? []).map((stage) => ({
          id: stage.id,
          code: stage.code,
          nameAr: stage.name_ar,
          gender: stage.gender,
        })),
        units: (body.units ?? []).map((unit) => ({
          id: unit.id,
          code: unit.code,
          nameAr: unit.name_ar,
          stageId: unit.stage_id,
          sectionNameAr: unit.section_name_ar ?? '',
        })),
        roles: (body.roles ?? []).map((role) => ({ code: role.code, nameAr: role.name_ar })),
      },
    };
  }

  async save(draft: AnnouncementDraft, id: string | null): Promise<AnnouncementsWrite> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    if (!org) return { ok: false, problem: { code: 'not_configured', params: {} } };

    const { data, error } = await db.rpc('announcement_save', {
      p_organization: org.id,
      p_payload: {
        title_ar: draft.titleAr,
        title_en: draft.titleEn,
        body_ar: draft.bodyAr,
        body_en: draft.bodyEn,
        audience_kind: draft.audienceKind,
        audience_stage_id: draft.audienceKind === 'stage' ? draft.audienceStageId : '',
        audience_unit_id: draft.audienceKind === 'unit' ? draft.audienceUnitId : '',
        audience_role: draft.audienceKind === 'role' ? draft.audienceRole : '',
        status: draft.status,
        publish_on: draft.publishOn,
        expires_on: draft.expiresOn,
      },
      p_id: id,
    });

    if (error) return { ok: false, problem: toProblem(error) };
    return { ok: true, data: toWritten(data) };
  }

  async archive(id: string, reason: string): Promise<AnnouncementsWrite> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };

    const { data, error } = await db.rpc('announcement_archive', { p_id: id, p_reason: reason });
    if (error) return { ok: false, problem: toProblem(error) };
    return { ok: true, data: toWritten(data) };
  }

  async loadFeed(): Promise<AnnouncementsRead<AnnouncementFeedItem[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('my_announcements', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as FeedRow[]).map((row) => ({
        id: row.id,
        titleAr: row.title_ar,
        titleEn: row.title_en,
        bodyAr: row.body_ar,
        bodyEn: row.body_en,
        audienceKind: asKind(row.audience_kind),
        publishOn: asDay(row.publish_on) ?? '',
        expiresOn: asDay(row.expires_on),
      })),
    };
  }
}

/** `message` is the code, `details` is its parameters as JSON: the database refuses, the screen explains. */
function toProblem(error: { message: string; details?: string | null }): AnnouncementProblem {
  let params: Record<string, string> = {};
  try {
    const parsed = JSON.parse(error.details ?? '{}') as Record<string, string> | null;
    params = parsed ?? {};
  } catch {
    params = {};
  }
  return { code: error.message, params };
}

function toWritten(data: unknown): { id: string; status: string; state: AnnouncementState } {
  const body = (data ?? {}) as Record<string, unknown>;
  return {
    id: String(body.announcement_id ?? ''),
    status: String(body.status ?? ''),
    state: asState(String(body.state ?? '')),
  };
}

let cached: AnnouncementRepository | null = null;

export function getAnnouncementRepository(): AnnouncementRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseAnnouncementRepository(env) : new UnconfiguredAnnouncementRepository();
  return cached;
}

/** Test and preview seam: replace the repository without touching the environment. */
export function setAnnouncementRepository(repository: AnnouncementRepository | null): void {
  cached = repository;
}
