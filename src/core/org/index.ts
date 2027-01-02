/**
 * Organisational module data access.
 *
 * The screen never invents a structure: it renders what the database returns, and
 * when there is no database or no session it says so instead of drawing a chart.
 * Row level security decides what comes back; this layer only maps it.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { getPermissionRepository, type PermissionScope } from '../permissions';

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

export interface ChartUnit {
  unitId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  stageId: string;
  stageNameAr: string;
  stageNameEn: string;
  capacity: number;
  active: boolean;
  members: number;
  subunits: number;
  leaderAr: string | null;
  leaderEn: string | null;
}

export interface ChartSection {
  sectionId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  active: boolean;
  units: ChartUnit[];
}

export interface OrgChartSnapshot {
  organization: { id: string; nameAr: string; nameEn: string } | null;
  sections: ChartSection[];
}

/**
 * What this user may do here, read from the database so the screen offers an action only when the
 * database would accept it. A button that fails with 403 is not a permission model.
 */
export interface OrgCapabilities {
  /** Screen-level questions: "may they do this anywhere?". */
  canCreate: boolean;
  canArchive: boolean;
  canAssign: boolean;
  canUpdate: boolean;
  /**
   * Node-level questions. A post held on one unit is not a post held everywhere, so a screen that draws
   * many nodes asks about each one instead of borrowing a single answer for the whole chart.
   */
  archive(scope: PermissionScope): boolean;
  assign(scope: PermissionScope): boolean;
  update(scope: PermissionScope): boolean;
}

export type ChartResult =
  | { ok: true; chart: OrgChartSnapshot; capabilities: OrgCapabilities }
  | { ok: false; reason: OrgFailureReason; messageKey: string };

export type StagesResult =
  | { ok: true; stages: StageOption[] }
  | { ok: false; reason: OrgFailureReason; messageKey: string };

export type WriteResult =
  | { ok: true }
  | { ok: false; reason: 'forbidden' | 'error' | 'not_configured'; message: string };

/** A stage as the unit form needs it: an id, a code and two names. Read from `scout_stages`, not from existing units. */
export interface StageOption {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  sortOrder: number;
}

export interface SectionInput {
  code: string;
  nameAr: string;
  nameEn: string;
}

export interface UnitInput {
  sectionId: string;
  stageId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  capacity: number;
}

/**
 * A patrol created from a unit.
 *
 * The stage is not a field: a patrol takes the stage of the unit it sits in, which is the rule the leader appointment
 * already enforces (`app.check_subunit_leader`). Naming the leader here is the second write, because the database
 * refuses a leader and a patrol in one statement and reports each refusal separately.
 */
export interface PatrolInput {
  unitId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  capacity: number;
  leaderMemberId: string | null;
}

export interface OrgRepository {
  readonly isConfigured: boolean;
  load(): Promise<OrgResult>;
  chart(): Promise<ChartResult>;
  /**
   * The stages of this organisation, for a form that must offer them before any unit exists.
   *
   * The unit form used to build this list out of the stages of existing units, which meant the list was empty on a
   * new organisation — the nine stages in `scout_stages` were never read. A form that asks a question only the
   * database can answer has to ask the database.
   */
  stages(): Promise<StagesResult>;
  createSection(input: SectionInput): Promise<WriteResult>;
  createUnit(input: UnitInput): Promise<WriteResult>;
  createPatrol(input: PatrolInput): Promise<WriteResult>;
  archiveUnit(unitId: string, reason: string): Promise<WriteResult>;
  restoreUnit(unitId: string): Promise<WriteResult>;
  moveUnit(unitId: string, sectionId: string, reason: string): Promise<WriteResult>;
  archiveSection(sectionId: string, reason: string): Promise<WriteResult>;
}

const failure = (reason: OrgFailureReason, messageKey: string): OrgResult => ({ ok: false, reason, messageKey });

/** Used when no backend is configured: the screen reports that, it does not pretend. */
export class UnconfiguredOrgRepository implements OrgRepository {
  readonly isConfigured = false;
  async load(): Promise<OrgResult> {
    return failure('not_configured', 'org.states.notConfigured');
  }
  async chart(): Promise<ChartResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' };
  }
  async stages(): Promise<StagesResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' };
  }
  async createSection(): Promise<WriteResult> {
    return { ok: false, reason: 'not_configured', message: 'org.states.notConfigured' };
  }
  async createUnit(): Promise<WriteResult> {
    return NOT_CONFIGURED_WRITE;
  }
  async createPatrol(): Promise<WriteResult> {
    return NOT_CONFIGURED_WRITE;
  }
  async archiveUnit(): Promise<WriteResult> {
    return NOT_CONFIGURED_WRITE;
  }
  async restoreUnit(): Promise<WriteResult> {
    return NOT_CONFIGURED_WRITE;
  }
  async moveUnit(): Promise<WriteResult> {
    return NOT_CONFIGURED_WRITE;
  }
  async archiveSection(): Promise<WriteResult> {
    return NOT_CONFIGURED_WRITE;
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
    const sessionData = await currentSession(db);
    if (!sessionData.session) return failure('no_session', 'org.states.noSession');

    const { data: org, error: orgError } = await getOrganizationInFlight(db, sessionData.session.user.id);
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
  async chart(): Promise<ChartResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { ok: false, reason: 'no_session', messageKey: 'org.states.noSession' };

    const { data: org, error: orgError } = await getOrganizationInFlight(db, sessionData.session.user.id);
    if (orgError) return { ok: false, reason: 'error', messageKey: 'org.states.error' };
    if (!org) return { ok: true, chart: { organization: null, sections: [] }, capabilities: NO_CAPABILITIES };

    const [rows, permissions] = await Promise.all([
      db.rpc('org_chart', { p_organization: org.id }),
      getPermissionRepository().load(),
    ]);
    if (rows.error) return { ok: false, reason: 'error', messageKey: 'org.states.error' };

    // Phase A: the same questions as before, asked through the scoped API. These are "held anywhere"
    // checks because the screen has not chosen a node yet; the database still refuses an action on a
    // node the caller does not hold, so no behaviour changes here.
    const capabilities: OrgCapabilities = {
      canCreate: permissions.canAnywhere('organization.create'),
      canArchive: permissions.canAnywhere('organization.archive'),
      canAssign: permissions.canAnywhere('organization.assign'),
      canUpdate: permissions.canAnywhere('organization.update'),
      archive: (scope) => permissions.can('organization.archive', scope),
      assign: (scope) => permissions.can('organization.assign', scope),
      update: (scope) => permissions.can('organization.update', scope),
    };

    const sections = new Map<string, ChartSection>();
    for (const r of (rows.data ?? []) as ChartRow[]) {
      let section = sections.get(r.section_id);
      if (!section) {
        section = {
          sectionId: r.section_id,
          code: r.section_code,
          nameAr: r.section_name_ar,
          nameEn: r.section_name_en,
          active: r.section_active,
          units: [],
        };
        sections.set(r.section_id, section);
      }
      section.units.push({
        unitId: r.unit_id,
        code: r.unit_code,
        nameAr: r.unit_name_ar,
        nameEn: r.unit_name_en,
        stageId: r.stage_id,
        stageNameAr: r.stage_name_ar,
        stageNameEn: r.stage_name_en,
        capacity: r.unit_capacity,
        active: r.unit_active,
        members: r.active_members,
        subunits: r.subunit_count,
        leaderAr: r.leader_name_ar,
        leaderEn: r.leader_name_en,
      });
    }

    return {
      ok: true,
      chart: {
        organization: { id: org.id as string, nameAr: org.name_ar as string, nameEn: org.name_en as string },
        sections: [...sections.values()],
      },
      capabilities,
    };
  }

  private async write(fn: string, args: Record<string, unknown>): Promise<WriteResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { ok: false, reason: 'not_configured', message: 'org.states.noSession' };
    const { error } = await db.rpc(fn, args);
    if (!error) return { ok: true };
    // The database is the authority on permissions: its refusal is reported as a refusal, not a crash.
    if (error.code === '42501' || /permission|not allowed/i.test(error.message)) {
      return { ok: false, reason: 'forbidden', message: 'org.writes.forbidden' };
    }
    return { ok: false, reason: 'error', message: error.message };
  }

  async stages(): Promise<StagesResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { ok: false, reason: 'no_session', messageKey: 'org.states.noSession' };

    const { data: org, error: orgError } = await getOrganizationInFlight(db, sessionData.session.user.id);
    if (orgError) return { ok: false, reason: 'error', messageKey: 'org.states.error' };
    if (!org) return { ok: true, stages: [] };

    const { data, error } = await db
      .from('scout_stages')
      .select('id, code, name_ar, name_en, sort_order')
      .eq('organization_id', org.id)
      .order('sort_order');
    if (error) return { ok: false, reason: 'error', messageKey: 'org.states.error' };

    return {
      ok: true,
      stages: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        code: String(row.code),
        nameAr: String(row.name_ar),
        nameEn: String(row.name_en),
        sortOrder: Number(row.sort_order ?? 0),
      })),
    };
  }

  createSection(input: SectionInput): Promise<WriteResult> {
    return this.sectionWrite(input);
  }

  private async sectionWrite(input: SectionInput): Promise<WriteResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { ok: false, reason: 'not_configured', message: 'org.states.noSession' };
    const { data: org, error: orgError } = await getOrganizationInFlight(db, sessionData.session.user.id);
    if (orgError || !org) return { ok: false, reason: 'error', message: 'org.states.error' };

    const { error } = await db.rpc('create_section', {
      p_organization: org.id,
      p_code: input.code,
      p_name_ar: input.nameAr,
      p_name_en: input.nameEn,
    });
    if (!error) return { ok: true };
    if (error.code === '42501') return { ok: false, reason: 'forbidden', message: 'org.writes.forbidden' };
    // 22023 carries the reason the database refused (a duplicate code, a code with a space in it): it is a message for
    // the person filling the form, not a crash.
    if (error.code === '22023') return { ok: false, reason: 'error', message: 'org.writes.invalid' };
    return { ok: false, reason: 'error', message: 'org.writes.error' };
  }

  createUnit(input: UnitInput): Promise<WriteResult> {
    return this.write('create_unit', {
      p_section: input.sectionId,
      p_stage: input.stageId,
      p_code: input.code,
      p_name_ar: input.nameAr,
      p_name_en: input.nameEn,
      p_capacity: input.capacity,
    });
  }

  /**
   * Creates a patrol inside a unit, then names its leader if one was chosen.
   *
   * Two calls, deliberately: the patrol is the row that must exist, the leader is a second decision the database
   * judges on its own (the leader has to be an active scout of the unit's stage). A leader refusal therefore leaves a
   * patrol with an empty seat rather than no patrol, and says so instead of reporting a failure that did not happen.
   */
  async createPatrol(input: PatrolInput): Promise<WriteResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { ok: false, reason: 'not_configured', message: 'org.states.noSession' };

    const { data, error } = await db.rpc('create_subunit', {
      p_unit: input.unitId,
      p_code: input.code,
      p_name_ar: input.nameAr,
      p_name_en: input.nameEn,
      p_capacity: input.capacity,
    });
    if (error) {
      if (error.code === '42501') return { ok: false, reason: 'forbidden', message: 'org.writes.forbidden' };
      if (error.code === '22023') return { ok: false, reason: 'error', message: 'org.writes.invalid' };
      return { ok: false, reason: 'error', message: 'org.writes.error' };
    }

    const subunitId = typeof data === 'string' ? data : null;
    if (subunitId && input.leaderMemberId) {
      const { error: leaderError } = await db.rpc('patrol_set_leader', {
        p_subunit: subunitId,
        p_member: input.leaderMemberId,
      });
      if (leaderError) {
        return {
          ok: false,
          reason: leaderError.code === '42501' ? 'forbidden' : 'error',
          message: 'org.writes.patrolLeaderRefused',
        };
      }
    }
    return { ok: true };
  }

  archiveUnit(unitId: string, reason: string): Promise<WriteResult> {
    return this.write('archive_unit', { p_unit: unitId, p_reason: reason });
  }

  restoreUnit(unitId: string): Promise<WriteResult> {
    return this.write('restore_unit', { p_unit: unitId });
  }

  moveUnit(unitId: string, sectionId: string, reason: string): Promise<WriteResult> {
    return this.write('move_unit', { p_unit: unitId, p_section: sectionId, p_reason: reason });
  }

  archiveSection(sectionId: string, reason: string): Promise<WriteResult> {
    return this.write('archive_section', { p_section: sectionId, p_reason: reason });
  }
}

const NO_CAPABILITIES: OrgCapabilities = {
  archive: () => false,
  assign: () => false,
  update: () => false,
  canCreate: false,
  canArchive: false,
  canAssign: false,
  canUpdate: false,
};

const NOT_CONFIGURED_WRITE: WriteResult = {
  ok: false,
  reason: 'not_configured',
  message: 'org.states.notConfigured',
};

interface ChartRow {
  section_id: string;
  section_code: string;
  section_name_ar: string;
  section_name_en: string;
  section_active: boolean;
  stage_id: string;
  stage_name_ar: string;
  stage_name_en: string;
  unit_id: string;
  unit_code: string;
  unit_name_ar: string;
  unit_name_en: string;
  unit_capacity: number;
  unit_active: boolean;
  active_members: number;
  subunit_count: number;
  leader_name_ar: string | null;
  leader_name_en: string | null;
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
