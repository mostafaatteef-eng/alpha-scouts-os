/**
 * Members registry data access.
 *
 * Reads go through `app.search_members`, which runs with the caller's own permissions:
 * row level security decides which members exist for this user. Nothing here filters by
 * role in the browser, because a browser filter is not an authorization boundary.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type MemberStatus = 'applicant' | 'active' | 'suspended' | 'alumni' | 'withdrawn';

export interface MemberRow {
  memberId: string;
  scoutCode: string;
  nameAr: string;
  nameEn: string | null;
  gender: 'male' | 'female';
  birthDate: string;
  status: MemberStatus;
  stageCode: string;
  stageNameAr: string;
  stageNameEn: string;
  unitCode: string;
  unitNameAr: string;
  unitNameEn: string;
  synthetic: boolean;
}

export interface MembersPage {
  rows: MemberRow[];
  total: number;
}

export type MembersFailureReason = 'not_configured' | 'no_session' | 'error';

export type MembersResult =
  | { ok: true; page: MembersPage }
  | { ok: false; reason: MembersFailureReason; messageKey: string };

export interface MembersQuery {
  search?: string;
  status?: MemberStatus | null;
  /** One unit, or nothing for every unit the person may see. `app.search_members` already takes it. */
  unitId?: string | null;
  limit?: number;
  offset?: number;
  /** Rows the tests made are off the roster unless the screen asks for them (0314). */
  includeSynthetic?: boolean;
}

export interface MembersRepository {
  readonly isConfigured: boolean;
  search(query: MembersQuery): Promise<MembersResult>;
}

const failure = (reason: MembersFailureReason, messageKey: string): MembersResult => ({ ok: false, reason, messageKey });

export class UnconfiguredMembersRepository implements MembersRepository {
  readonly isConfigured = false;
  async search(): Promise<MembersResult> {
    return failure('not_configured', 'members.states.notConfigured');
  }
}

interface SearchRow {
  member_id: string;
  scout_code: string;
  full_name_ar: string;
  full_name_en: string | null;
  gender: 'male' | 'female';
  birth_date: string;
  status: MemberStatus;
  stage_code: string;
  stage_name_ar: string;
  stage_name_en: string;
  unit_id: string;
  unit_code: string;
  unit_name_ar: string;
  unit_name_en: string;
  is_synthetic: boolean;
  total_count: number;
}

export class SupabaseMembersRepository implements MembersRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async search(query: MembersQuery): Promise<MembersResult> {
    try {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return failure('no_session', 'members.states.noSession');

    const { data: org, error: orgError } = await getOrganizationInFlight(db, sessionData.session.user.id);
    if (orgError) return failure('error', 'members.states.error');
    if (!org) return { ok: true, page: { rows: [], total: 0 } };

    const { data, error } = await db.rpc('search_members', {
      p_organization: org.id,
      p_query: query.search?.trim() ? query.search.trim() : null,
      p_stage: null,
      p_unit: query.unitId ?? null,
      p_status: query.status ?? null,
      p_limit: query.limit ?? 50,
      p_offset: query.offset ?? 0,
      p_include_synthetic: query.includeSynthetic === true,
    });
    if (error) return failure('error', 'members.states.error');

    const rows = ((data ?? []) as SearchRow[]).map((r) => ({
      memberId: r.member_id,
      scoutCode: r.scout_code,
      nameAr: r.full_name_ar,
      nameEn: r.full_name_en,
      gender: r.gender,
      birthDate: r.birth_date,
      status: r.status,
      stageCode: r.stage_code,
      stageNameAr: r.stage_name_ar,
      stageNameEn: r.stage_name_en,
      unitCode: r.unit_code,
      unitNameAr: r.unit_name_ar,
      unitNameEn: r.unit_name_en,
      synthetic: r.is_synthetic,
    }));
    let total = rows.length > 0 ? (data as SearchRow[])[0].total_count : 0;
    if (rows.length === 0 && (query.offset ?? 0) > 0) {
      const result = await db.rpc('count_members', {
        p_organization: org.id,
        p_query: query.search?.trim() || null,
        p_status: query.status ?? null,
        p_include_synthetic: query.includeSynthetic === true,
      });
      if (result.error || typeof result.data !== 'number') return failure('error', 'members.states.error');
      total = result.data;
    }
    return { ok: true, page: { rows, total } };
    } catch {
      return failure('error', 'members.states.error');
    }
  }
}

let cached: MembersRepository | null = null;

export function getMembersRepository(): MembersRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseMembersRepository(env) : new UnconfiguredMembersRepository();
  return cached;
}

/** Test seam. */
export function setMembersRepository(repository: MembersRepository | null): void {
  cached = repository;
}
