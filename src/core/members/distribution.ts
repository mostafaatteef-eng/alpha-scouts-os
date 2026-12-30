/**
 * Distributing members into units.
 *
 * The registry could only edit one member at a time, and the members list had no unit filter, so handing forty imported
 * members out to their units meant forty screens. This module is the data half of the screen that does it in one act.
 *
 * Three things are the database's, not this file's:
 *
 *  * **Who has not been placed yet.** `unit_id` is `not null`, so there is no empty place to sit: a stage's intake unit
 *    (`INTAKE-<stage code>`, computed by `app.intake_unit_code`) is where unplaced members wait, and the read model says
 *    which unit that is. This file never builds the code itself.
 *  * **Every rule of a move.** Stage, gender and capacity are the placement trigger's, and the function asks them the
 *    same way; a refusal arrives as a code and the screen writes the sentence (`members.distribution.problem.*`).
 *  * **The record.** One audited row per member per move, with who, when, from and to, written in the same transaction.
 *
 * There is no fake path here: with no backend the screen says so, and it never draws a member it did not read.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { MemberProblem } from './form';

export interface DistributionUnit {
  unitId: string;
  unitCode: string;
  unitNameAr: string;
  unitNameEn: string;
  sectionId: string;
  sectionNameAr: string;
  capacity: number;
  active: boolean;
  /** The stage's intake unit: where the members who are not placed yet are sitting. */
  isIntake: boolean;
  /** True when the owner named this unit the waiting room, rather than the code naming it (0095). */
  intakeDesignated: boolean;
  /** Every member in the unit, whatever their status. */
  members: number;
  /** The ones capacity applies to. */
  activeMembers: number;
  capacityLeft: number;
}

export interface DistributionStage {
  stageId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  sort: number;
  /** The code a unit of this stage must carry to be its intake unit, as the database computes it. */
  intakeCode: string;
  units: DistributionUnit[];
}

export interface DistributionSnapshot {
  stages: DistributionStage[];
}

export type DistributionFailureReason = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type DistributionResult =
  | { ok: true; snapshot: DistributionSnapshot }
  | { ok: false; reason: DistributionFailureReason; messageKey: string };

export interface MoveOutcome {
  moved: number;
  unchanged: number;
  batch: string;
  toUnit: string;
  /** How many came from each unit code. */
  from: Record<string, number>;
}

export type MoveResult =
  | { ok: true; outcome: MoveOutcome }
  | { ok: false; problem: MemberProblem };

export interface MoveRecord {
  occurredAt: string;
  actorName: string | null;
  batch: string;
  memberId: string;
  memberName: string;
  scoutCode: string;
  /** The unit's name, because a log is read by a person; the code travels beside it. */
  fromUnit: string | null;
  fromUnitCode: string | null;
  toUnit: string | null;
  toUnitCode: string | null;
}

export type MovesResult =
  | { ok: true; moves: MoveRecord[] }
  | { ok: false; reason: DistributionFailureReason; messageKey: string };

export type IntakeResult = { ok: true; unitId: string } | { ok: false; problem: MemberProblem };

export interface IntakeInput {
  stageId: string;
  /** The code the database computed for this stage's intake unit. */
  code: string;
  sectionId: string;
  nameAr: string;
  nameEn: string;
}

/**
 * An intake unit is a waiting room, not a working unit: its capacity must never be the reason a member cannot be
 * registered. `units.capacity` stops at 500, which is the ceiling this product plans to hold in one organisation.
 */
export const INTAKE_CAPACITY = 500;

export interface DistributionRepository {
  readonly isConfigured: boolean;
  load(): Promise<DistributionResult>;
  move(memberIds: string[], unitId: string, reason?: string | null): Promise<MoveResult>;
  moves(limit?: number): Promise<MovesResult>;
  createIntakeUnit(input: IntakeInput): Promise<IntakeResult>;
  /**
   * Names the unit a stage's unplaced members wait in — or clears it with `null`, which returns the stage to the code
   * default. This is the fix for the live organisation: its waiting rooms are units it named itself (`UN-ASHBAL`, …),
   * and no convention in the code could have known that.
   */
  designateIntake(stageId: string, unitId: string | null): Promise<IntakeResult>;
}

interface DistributionRow {
  stage_id: string;
  stage_code: string;
  stage_name_ar: string;
  stage_name_en: string;
  stage_sort: number;
  stage_intake_code: string;
  unit_id: string;
  unit_code: string;
  unit_name_ar: string;
  unit_name_en: string;
  section_id: string;
  section_name_ar: string;
  unit_capacity: number;
  unit_active: boolean;
  is_intake: boolean;
  intake_designated: boolean;
  members: number;
  active_members: number;
  capacity_left: number;
}

/** One row per unit in, one stage with its units out, in the order the database returned them. */
export function groupByStage(rows: DistributionRow[]): DistributionStage[] {
  const stages = new Map<string, DistributionStage>();
  for (const row of rows) {
    let stage = stages.get(row.stage_id);
    if (!stage) {
      stage = {
        stageId: row.stage_id,
        code: row.stage_code,
        nameAr: row.stage_name_ar,
        nameEn: row.stage_name_en,
        sort: Number(row.stage_sort ?? 0),
        intakeCode: row.stage_intake_code,
        units: [],
      };
      stages.set(row.stage_id, stage);
    }
    stage.units.push({
      unitId: row.unit_id,
      unitCode: row.unit_code,
      unitNameAr: row.unit_name_ar,
      unitNameEn: row.unit_name_en,
      sectionId: row.section_id,
      sectionNameAr: row.section_name_ar,
      capacity: Number(row.unit_capacity ?? 0),
      active: row.unit_active !== false,
      isIntake: row.is_intake === true,
      intakeDesignated: row.intake_designated === true,
      members: Number(row.members ?? 0),
      activeMembers: Number(row.active_members ?? 0),
      capacityLeft: Number(row.capacity_left ?? 0),
    });
  }
  return [...stages.values()];
}

const failure = (reason: DistributionFailureReason): DistributionResult => ({
  ok: false,
  reason,
  messageKey: `members.distribution.states.${reason}`,
});

export class UnconfiguredDistributionRepository implements DistributionRepository {
  readonly isConfigured = false;
  async load(): Promise<DistributionResult> {
    return failure('not_configured');
  }
  async move(): Promise<MoveResult> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async moves(): Promise<MovesResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'members.distribution.states.not_configured' };
  }
  async createIntakeUnit(): Promise<IntakeResult> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
  async designateIntake(): Promise<IntakeResult> {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  }
}

/** A refusal is a code and its parameters, exactly as `app.save_problem` writes it. */
function refusal(error: { code?: string; message?: string; details?: string | null }): MemberProblem {
  let params: Record<string, string> = {};
  try {
    const parsed = JSON.parse(error.details ?? '{}') as Record<string, string>;
    params = parsed ?? {};
  } catch {
    params = {};
  }
  if (error.code === '42501') return { code: 'forbidden', params };
  return { code: error.message ?? 'unknown', params };
}

export class SupabaseDistributionRepository implements DistributionRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async load(): Promise<DistributionResult> {
    try {
      const { db, org, signedIn } = await this.client();
      if (!signedIn) return failure('no_session');
      if (!org) return { ok: true, snapshot: { stages: [] } };

      const { data, error } = await db.rpc('unit_distribution', { p_organization: org.id });
      if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

      return { ok: true, snapshot: { stages: groupByStage((data ?? []) as DistributionRow[]) } };
    } catch {
      return failure('error');
    }
  }

  async move(memberIds: string[], unitId: string, reason?: string | null): Promise<MoveResult> {
    try {
      const { db, signedIn } = await this.client();
      if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };

      const { data, error } = await db.rpc('members_move', {
        p_members: memberIds,
        p_unit: unitId,
        p_reason: reason?.trim() ? reason.trim() : null,
      });
      if (error) return { ok: false, problem: refusal(error) };

      const body = (data ?? {}) as Record<string, unknown>;
      return {
        ok: true,
        outcome: {
          moved: Number(body.moved ?? 0),
          unchanged: Number(body.unchanged ?? 0),
          batch: String(body.batch ?? ''),
          toUnit: String(body.to_unit ?? ''),
          from: (body.from ?? {}) as Record<string, number>,
        },
      };
    } catch {
      return { ok: false, problem: { code: 'unknown', params: {} } };
    }
  }

  async moves(limit = 50): Promise<MovesResult> {
    try {
      const { db, org, signedIn } = await this.client();
      if (!signedIn) return { ok: false, reason: 'no_session', messageKey: 'members.distribution.states.no_session' };
      if (!org) return { ok: true, moves: [] };

      const { data, error } = await db.rpc('members_moves', { p_organization: org.id, p_limit: limit });
      if (error) return { ok: false, reason: error.code === '42501' ? 'forbidden' : 'error', messageKey: 'members.distribution.states.error' };

      return {
        ok: true,
        moves: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
          occurredAt: String(row.occurred_at ?? ''),
          actorName: (row.actor_name as string | null) ?? null,
          batch: String(row.batch ?? ''),
          memberId: String(row.member_id ?? ''),
          memberName: String(row.member_name ?? ''),
          scoutCode: String(row.scout_code ?? ''),
          fromUnit: (row.from_unit as string | null) ?? null,
          fromUnitCode: (row.from_unit_code as string | null) ?? null,
          toUnit: (row.to_unit as string | null) ?? null,
          toUnitCode: (row.to_unit_code as string | null) ?? null,
        })),
      };
    } catch {
      return { ok: false, reason: 'error', messageKey: 'members.distribution.states.error' };
    }
  }

  async createIntakeUnit(input: IntakeInput): Promise<IntakeResult> {
    try {
      const { db, signedIn } = await this.client();
      if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };

      const { data, error } = await db.rpc('create_unit', {
        p_section: input.sectionId,
        p_stage: input.stageId,
        p_code: input.code,
        p_name_ar: input.nameAr,
        p_name_en: input.nameEn,
        p_capacity: INTAKE_CAPACITY,
      });
      if (error) return { ok: false, problem: refusal(error) };
      return { ok: true, unitId: String(data ?? '') };
    } catch {
      return { ok: false, problem: { code: 'unknown', params: {} } };
    }
  }

  async designateIntake(stageId: string, unitId: string | null): Promise<IntakeResult> {
    try {
      const { db, signedIn } = await this.client();
      if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };

      const { data, error } = await db.rpc('set_intake_unit', { p_stage: stageId, p_unit: unitId });
      if (error) {
        // The refusal is a code the screen turns into a sentence: a 42501 is the configuration gate, anything else is
        // the store refusing the shape, and neither is a crash.
        if (error.code === '42501') return { ok: false, problem: { code: 'intake_forbidden', params: {} } };
        return { ok: false, problem: { code: 'designate_failed', params: {} } };
      }
      const body = (data ?? {}) as Record<string, unknown>;
      const designated = (body[stageId] as { unit?: string } | undefined)?.unit;
      return { ok: true, unitId: designated ?? '' };
    } catch {
      return { ok: false, problem: { code: 'unknown', params: {} } };
    }
  }
}

let cached: DistributionRepository | null = null;

export function getDistributionRepository(): DistributionRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseDistributionRepository(env) : new UnconfiguredDistributionRepository();
  return cached;
}

/** Test and preview seam. */
export function setDistributionRepository(repository: DistributionRepository | null): void {
  cached = repository;
}
