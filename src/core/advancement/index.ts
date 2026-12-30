/**
 * Stage advancement: moving a scout to the stage their birthday puts them in, and the record of every move.
 *
 * The database owns the rule and the record (`app.promote_member_stage`, 0126): the target stage is the age ladder's,
 * never a choice, and a move is refused with a code and its numbers rather than with a sentence. This module carries
 * that answer through unchanged and turns a refusal into a message key, so a rule lives in one place and its wording
 * in another.
 *
 * Why it is a module of its own rather than more methods on the programme repository: the programme answers "where
 * does this scout stand", and this answers "move them, and show every move ever made". The two are read at different
 * moments, and the second one is the only one that writes a member's placement.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { todayInCairo } from '../service';
import type { ProgrammeState } from '../programme';

export type AdvanceFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type AdvanceRead<T> = { ok: true; data: T } | { ok: false; reason: AdvanceFailure; messageKey: string };

/** What the server refused: a code and its values. The screen writes the sentence. */
export interface AdvanceProblem {
  code: string;
  params: Record<string, unknown>;
}

export type AdvanceWrite = { ok: true; data: ProgrammeState } | { ok: false; problem: AdvanceProblem };

export interface AdvanceUnit {
  id: string;
  code: string;
  nameAr: string;
  capacity: number;
  taken: number;
  /** The server's own count: a unit with no place is shown with its numbers and cannot be chosen. */
  fits: boolean;
}

export interface AdvanceTarget {
  level: number;
  stageCode: string;
  stageNameAr: string;
  stageNameEn: string | null;
  unitNameAr: string | null;
  journeyKind: string | null;
  minAge: number;
  maxAge: number;
}

export interface StageMove {
  id: string;
  fromStageAr: string | null;
  toStageAr: string | null;
  fromUnitAr: string | null;
  toUnitAr: string | null;
  /** `YYYY-MM-DD`: the day the move takes effect. */
  effectiveOn: string;
  reason: string;
  recordedByName: string | null;
  recordedAt: string | null;
  reversedOn: string | null;
  reversedReason: string | null;
  live: boolean;
}

export interface MemberAdvancement {
  memberId: string;
  placedLevel: number | null;
  placedStageAr: string | null;
  ageLevel: number | null;
  /** The placement and the birthday disagree — there is a move to make. The server's answer, not the screen's. */
  due: boolean;
  /** Whether this person may make it. Also the server's answer. */
  canPromote: boolean;
  target: AdvanceTarget | null;
  units: AdvanceUnit[];
  history: StageMove[];
}

export interface PromoteInput {
  /** The unit to move into; empty means the server picks the first one with a place. */
  toUnit: string;
  /** `YYYY-MM-DD`, or empty for today in Cairo. */
  effectiveOn: string;
  reason: string;
}

export interface AdvancementRepository {
  readonly isConfigured: boolean;
  read(memberId: string): Promise<AdvanceRead<MemberAdvancement>>;
  promote(memberId: string, input: PromoteInput): Promise<AdvanceWrite>;
  reverse(memberId: string, reason: string): Promise<AdvanceWrite>;
}

type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

export function toAdvancement(raw: Row): MemberAdvancement {
  const target = (raw.target ?? null) as Row | null;
  return {
    memberId: text(raw.member_id),
    placedLevel: num(raw.placed_level),
    placedStageAr: textOrNull(raw.placed_stage_ar),
    ageLevel: num(raw.age_level),
    due: raw.due === true,
    canPromote: raw.can_promote === true,
    target: target
      ? {
          level: Number(target.level),
          stageCode: text(target.stage_code),
          stageNameAr: text(target.stage_name_ar),
          stageNameEn: textOrNull(target.stage_name_en),
          unitNameAr: textOrNull(target.unit_name_ar),
          journeyKind: textOrNull(target.journey_kind),
          minAge: Number(target.min_age),
          maxAge: Number(target.max_age),
        }
      : null,
    units: (Array.isArray(raw.units) ? (raw.units as Row[]) : []).map((unit) => ({
      id: text(unit.id),
      code: text(unit.code),
      nameAr: text(unit.name_ar),
      capacity: Number(unit.capacity ?? 0),
      taken: Number(unit.taken ?? 0),
      fits: unit.fits === true,
    })),
    history: (Array.isArray(raw.history) ? (raw.history as Row[]) : []).map((move) => ({
      id: text(move.id),
      fromStageAr: textOrNull(move.from_stage_ar),
      toStageAr: textOrNull(move.to_stage_ar),
      fromUnitAr: textOrNull(move.from_unit_ar),
      toUnitAr: textOrNull(move.to_unit_ar),
      effectiveOn: text(move.effective_on),
      reason: text(move.reason),
      recordedByName: textOrNull(move.recorded_by_name),
      recordedAt: textOrNull(move.recorded_at),
      reversedOn: textOrNull(move.reversed_on),
      reversedReason: textOrNull(move.reversed_reason),
      live: move.live === true,
    })),
  };
}

/** The refusal the server sent, or a generic one. `app.save_problem` raises with the code as the message. */
export function problemFrom(error: { message?: string; details?: string } | null): AdvanceProblem {
  const message = error?.message ?? '';
  const code = /^[a-z_]{3,60}$/.test(message) ? message : 'failed';
  let params: Record<string, unknown> = {};
  try {
    params = error?.details ? (JSON.parse(error.details) as Record<string, unknown>) : {};
  } catch {
    params = {};
  }
  return { code, params };
}

export class UnconfiguredAdvancementRepository implements AdvancementRepository {
  readonly isConfigured = false;
  private fail = async (): Promise<AdvanceRead<never>> => ({
    ok: false,
    reason: 'not_configured',
    messageKey: 'advancement.states.notConfigured',
  });
  private write = async (): Promise<AdvanceWrite> => ({ ok: false, problem: { code: 'not_configured', params: {} } });
  read = this.fail;
  promote = this.write;
  reverse = this.write;
}

export class SupabaseAdvancementRepository implements AdvancementRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async read(memberId: string): Promise<AdvanceRead<MemberAdvancement>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'advancement.states.noSession' };
    const { data, error } = await db.rpc('member_advancement', { p_member: memberId });
    if (error) {
      return {
        ok: false,
        reason: error.code === '42501' ? 'forbidden' : 'error',
        messageKey: error.code === '42501' ? 'advancement.states.forbidden' : 'advancement.states.failed',
      };
    }
    return { ok: true, data: toAdvancement((data ?? {}) as Row) };
  }

  private async write(fn: string, args: Record<string, unknown>): Promise<AdvanceWrite> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc(fn, args);
    if (error) return { ok: false, problem: problemFrom(error) };
    return { ok: true, data: (data ?? {}) as ProgrammeState };
  }

  promote(memberId: string, input: PromoteInput): Promise<AdvanceWrite> {
    return this.write('promote_member_stage', {
      p_member: memberId,
      p_to_unit: input.toUnit === '' ? null : input.toUnit,
      p_effective_on: input.effectiveOn === '' ? null : input.effectiveOn,
      p_reason: input.reason,
    });
  }

  reverse(memberId: string, reason: string): Promise<AdvanceWrite> {
    return this.write('reverse_member_stage', { p_member: memberId, p_reason: reason });
  }
}

/**
 * The repository a preview hands in. Production never calls this: it exists so the panel can be looked at over fixed
 * rows without a backend, which is the project's rule for every screen that needs data to be judged.
 */
let injected: AdvancementRepository | null = null;
let built: AdvancementRepository | null = null;

export function setAdvancementRepository(repository: AdvancementRepository | null): void {
  injected = repository;
}

export function getAdvancementRepository(): AdvancementRepository {
  if (injected) return injected;
  // Built once, like the other factories: a screen memoises its load on [repo], so a new instance per call is a new
  // load per render, and the effect re-runs for ever.
  if (built) return built;
  const env = readAuthEnv();
  built = isAuthConfigured(env) ? new SupabaseAdvancementRepository(env) : new UnconfiguredAdvancementRepository();
  return built;
}

/** The day the form opens on, in Cairo — the same day the server uses when the field is left empty. */
export function todayInCairoForPromotion(): string {
  return todayInCairo();
}
