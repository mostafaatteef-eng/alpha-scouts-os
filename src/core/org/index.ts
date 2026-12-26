/**
 * Organisational module data access.
 *
 * The screen never invents a structure: it renders what the database returns, and
 * when there is no database or no session it says so instead of drawing a chart.
 * Row level security decides what comes back; this layer only maps it.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type StageGender = 'male' | 'female' | 'mixed';
export type PositionLevel = 'organization' | 'section' | 'unit';

export interface OrgUnitRow {
  sectionId: string;
  sectionCode: string;
  sectionNameAr: string;
  sectionNameEn: string;
  sectionSynthetic: boolean;
  stageId: string;
  stageCode: string;
  stageNameAr: string;
  stageNameEn: string;
  stageGender: StageGender;
  unitId: string;
  unitCode: string;
  unitNameAr: string;
  unitNameEn: string;
  unitGender: StageGender | null;
  capacity: number;
  active: boolean;
  synthetic: boolean;
  parentUnitId: string | null;
  activeMembers: number;
  subunits: number;
  capacityLeft: number;
}

export interface OrgPosition {
  code: string;
  titleAr: string | null;
  titleEn: string | null;
  level: PositionLevel | null;
  isDefined: boolean;
  source: string | null;
}

export interface OrgSnapshot {
  organization: { id: string; code: string; nameAr: string; nameEn: string } | null;
  rows: OrgUnitRow[];
  positions: OrgPosition[];
}

export type OrgFailureReason = 'not_configured' | 'no_session' | 'error';

export type OrgResult =
  | { ok: true; snapshot: OrgSnapshot }
  | { ok: false; reason: OrgFailureReason; messageKey: string };

export interface OrgRepository {
  readonly isConfigured: boolean;
  load(): Promise<OrgResult>;
}

const failure = (reason: OrgFailureReason, messageKey: string): OrgResult => ({ ok: false, reason, messageKey });

/** Used when no backend is configured: the screen reports that, it does not pretend. */
export class UnconfiguredOrgRepository implements OrgRepository {
  readonly isConfigured = false;
  async load(): Promise<OrgResult> {
    return failure('not_configured', 'org.states.notConfigured');
  }
}

interface TreeRow {
  section_id: string;
  section_code: string;
  section_name_ar: string;
  section_name_en: string;
  section_synthetic: boolean;
  stage_id: string;
  stage_code: string;
  stage_name_ar: string;
  stage_name_en: string;
  stage_gender: StageGender;
  unit_id: string;
  unit_code: string;
  unit_name_ar: string;
  unit_name_en: string;
  unit_gender: StageGender | null;
  unit_capacity: number;
  unit_active: boolean;
  unit_synthetic: boolean;
  parent_unit_id: string | null;
  active_members: number;
  subunits: number;
  capacity_left: number;
}

export class SupabaseOrgRepository implements OrgRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async load(): Promise<OrgResult> {
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) return failure('no_session', 'org.states.noSession');

    const { data: org, error: orgError } = await db
      .from('organizations')
      .select('id,code,name_ar,name_en')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (orgError) return failure('error', 'org.states.error');
    if (!org) return { ok: true, snapshot: { organization: null, rows: [], positions: [] } };

    const [tree, positions] = await Promise.all([
      db.rpc('org_tree', { p_organization: org.id }),
      db
        .from('position_definitions')
        .select('code,title_ar,title_en,level,is_defined,definition_source')
        .order('sort_order', { ascending: true }),
    ]);
    if (tree.error || positions.error) return failure('error', 'org.states.error');

    return {
      ok: true,
      snapshot: {
        organization: {
          id: org.id as string,
          code: org.code as string,
          nameAr: org.name_ar as string,
          nameEn: org.name_en as string,
        },
        rows: ((tree.data ?? []) as TreeRow[]).map((r) => ({
          sectionId: r.section_id,
          sectionCode: r.section_code,
          sectionNameAr: r.section_name_ar,
          sectionNameEn: r.section_name_en,
          sectionSynthetic: r.section_synthetic,
          stageId: r.stage_id,
          stageCode: r.stage_code,
          stageNameAr: r.stage_name_ar,
          stageNameEn: r.stage_name_en,
          stageGender: r.stage_gender,
          unitId: r.unit_id,
          unitCode: r.unit_code,
          unitNameAr: r.unit_name_ar,
          unitNameEn: r.unit_name_en,
          unitGender: r.unit_gender,
          capacity: r.unit_capacity,
          active: r.unit_active,
          synthetic: r.unit_synthetic,
          parentUnitId: r.parent_unit_id,
          activeMembers: r.active_members,
          subunits: r.subunits,
          capacityLeft: r.capacity_left,
        })),
        positions: ((positions.data ?? []) as {
          code: string;
          title_ar: string | null;
          title_en: string | null;
          level: PositionLevel | null;
          is_defined: boolean;
          definition_source: string | null;
        }[]).map((p) => ({
          code: p.code,
          titleAr: p.title_ar,
          titleEn: p.title_en,
          level: p.level,
          isDefined: p.is_defined,
          source: p.definition_source,
        })),
      },
    };
  }
}

let cached: OrgRepository | null = null;

export function getOrgRepository(): OrgRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseOrgRepository(env) : new UnconfiguredOrgRepository();
  return cached;
}

/** Test seam: replace the repository without touching the environment. */
export function setOrgRepository(repository: OrgRepository | null): void {
  cached = repository;
}
