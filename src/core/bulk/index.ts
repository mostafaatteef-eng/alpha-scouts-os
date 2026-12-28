import { getSupabaseClient } from '../supabase/client';
import { readAuthEnv, type AuthEnv } from '../auth/env';

/**
 * The bulk paths: many members, one submit, all or nothing.
 *
 * The rule lives in the database (`0171`), not here. Every function validates the whole batch before it writes any
 * row and raises on the first that is wrong, so a batch with one bad member leaves the database exactly as it was.
 * This layer's only job is to carry the batch up and bring the refusal back with enough detail for the screen to
 * name the row — the screen must never pre-filter, because a screen that filters is a screen whose rules can drift
 * from the server's.
 */
export type BulkFailure = {
  ok: false;
  code: string;
  row: number | null;
  member: string | null;
  messageKey: string;
};
export type BulkResult<T> = { ok: true; data: T } | BulkFailure;

export interface BulkApplied {
  applied: number;
}

export interface MissingGuardian {
  memberId: string;
  scoutCode: string;
  fullNameAr: string;
  stageNameAr: string;
  unitNameAr: string;
  status: string;
}

export interface BulkRepository {
  readonly isConfigured: boolean;
  missingGuardians(unit: string | null): Promise<BulkResult<MissingGuardian[]>>;
  assignUnit(unit: string, members: string[]): Promise<BulkResult<BulkApplied>>;
  linkGuardian(guardian: string, members: string[], relation: string, primary: boolean): Promise<BulkResult<BulkApplied>>;
  createGuardians(rows: { member: string; name: string; phone?: string; relation?: string }[]): Promise<BulkResult<BulkApplied>>;
  recordConsent(rows: { member: string; kind: string; textVersion: string; activity?: string }[]): Promise<BulkResult<BulkApplied>>;
  upsertHealth(rows: { member: string; allergies?: string; conditions?: string; medication?: string; emergencyContact?: string }[]): Promise<BulkResult<BulkApplied>>;
  subscribe(plan: string, members: string[]): Promise<BulkResult<BulkApplied>>;
}

/** The codes the database raises. A code the screen does not know still lands on `failed`, never on a blank. */
export const BULK_CODES = [
  'bulk_empty', 'bulk_member_not_found', 'bulk_member_not_active', 'bulk_member_wrong_stage',
  'bulk_unit_not_found', 'bulk_guardian_not_found', 'bulk_relation_required', 'bulk_name_required',
  'bulk_phone_invalid', 'bulk_member_no_guardian', 'bulk_text_version_required', 'bulk_health_empty_row',
  'bulk_plan_not_found', 'bulk_plan_inactive', 'bulk_member_already_subscribed', 'forbidden', 'failed',
] as const;

/** The first row the database complained about, when it named one. */
export function bulkProblem(error: { message?: string; details?: string } | null): { code: string; row: number | null; member: string | null } {
  const message = (error?.message ?? '').trim();
  const code = (BULK_CODES as readonly string[]).includes(message) ? message : 'failed';
  let row: number | null = null;
  let member: string | null = null;
  try {
    const detail = error?.details ? (JSON.parse(error.details) as Record<string, unknown>) : {};
    if (typeof detail.row === 'number') row = detail.row;
    if (typeof detail.member === 'string') member = detail.member;
  } catch {
    /* a detail that is not JSON is a detail this layer cannot use; the code still carries the refusal */
  }
  return { code, row, member };
}

let injected: BulkRepository | null = null;
let built: BulkRepository | null = null;

export function setBulkRepository(repository: BulkRepository | null): void {
  injected = repository;
  built = null;
}

export function getBulkRepository(): BulkRepository {
  if (injected) return injected;
  if (!built) built = new SupabaseBulkRepository(readAuthEnv());
  return built;
}

class SupabaseBulkRepository implements BulkRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async call<T>(fn: string, args: Record<string, unknown>, map: (data: unknown) => T): Promise<BulkResult<T>> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc(fn, args);
    if (error) {
      if (error.code === '42501') return { ok: false, code: 'forbidden', row: null, member: null, messageKey: 'bulk.problem.forbidden' };
      const problem = bulkProblem(error);
      return { ok: false, ...problem, messageKey: `bulk.problem.${problem.code}` };
    }
    return { ok: true, data: map(data) };
  }

  missingGuardians = (unit: string | null) =>
    this.call('members_without_guardian', { p_unit: unit }, (data) =>
      (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map((r) => ({
        memberId: String(r.member_id ?? ''),
        scoutCode: String(r.scout_code ?? ''),
        fullNameAr: String(r.full_name_ar ?? ''),
        stageNameAr: String(r.stage_name_ar ?? ''),
        unitNameAr: String(r.unit_name_ar ?? ''),
        status: String(r.status ?? ''),
      })),
    );

  assignUnit = (unit: string, members: string[]) =>
    this.call('bulk_assign_unit', { p_unit: unit, p_members: members }, applied);

  linkGuardian = (guardian: string, members: string[], relation: string, primary: boolean) =>
    this.call('bulk_link_guardian', { p_guardian: guardian, p_members: members, p_relation: relation, p_is_primary: primary }, applied);

  createGuardians = (rows: { member: string; name: string; phone?: string; relation?: string }[]) =>
    this.call('bulk_create_guardians', { p_rows: rows }, applied);

  recordConsent = (rows: { member: string; kind: string; textVersion: string; activity?: string }[]) =>
    this.call('bulk_record_consent', { p_rows: rows }, applied);

  upsertHealth = (rows: { member: string; allergies?: string; conditions?: string; medication?: string; emergencyContact?: string }[]) =>
    this.call('bulk_upsert_health', { p_rows: rows }, applied);

  subscribe = (plan: string, members: string[]) =>
    this.call('bulk_subscribe', { p_plan: plan, p_members: members }, applied);
}

const applied = (data: unknown): BulkApplied => ({ applied: Number((data as { applied?: number } | null)?.applied ?? 0) });
