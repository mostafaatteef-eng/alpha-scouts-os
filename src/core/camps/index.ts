/**
 * The camp screen's data: one camp, its three sections, and the writes it needs.
 *
 * A camp is a row in `activities` with `kind = 'camp'`; the camps list is the activities read filtered to that kind, so
 * this layer does not repeat it. What lives here is what hangs off the camp:
 *
 *  * risks (`app.camp_risks`, 0289) — hazard, likelihood, severity, mitigation, owner, reviewed on;
 *  * budget (`app.camp_budget` + `app.camp_budget_totals`, 0290) — planned against actual, per line and in total;
 *  * the evaluation (`app.camp_evaluation`, 0291) — one per camp, written after it.
 *
 * The guardian-consent read and write (`camp_consents`, `camp_consent_record`, 0320/0353) came out on 2027-01-01 with
 * the rest of the consent system, by the owner's decision. Nothing here reads a consent row any more.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface CampHeader {
  activityId: string;
  titleAr: string;
  status: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  capacity: number | null;
  registered: number;
  responsibleName: string | null;
  costMinor: number;
  unitNameAr: string | null;
}

export interface CampRisk {
  id: string;
  hazardAr: string;
  likelihood: number;
  severity: number;
  mitigationAr: string;
  ownerName: string | null;
  reviewedOn: string | null;
}

export interface CampBudgetLine {
  id: string;
  category: string;
  labelAr: string;
  plannedEgp: number;
  /** Null means not yet known — different from zero, which means nothing was spent. */
  actualEgp: number | null;
  note: string | null;
}

export interface CampBudgetTotals {
  plannedEgp: number;
  actualEgp: number;
  remainingEgp: number;
  lines: number;
  linesWithoutActual: number;
}


export interface CampEvaluation {
  summaryAr: string;
  whatWorkedAr: string | null;
  whatToChangeAr: string | null;
  attendanceCount: number | null;
  incidentsCount: number | null;
  evaluatedByName: string | null;
  evaluatedOn: string;
}

export interface CampMove {
  to: string;
  permission: string;
  labelAr: string;
}

/**
 * What the published workflow lets *this* reader do from the camp's current status. `moves` is already filtered by the
 * permission each edge names (0052), so the screen shows a button only for a move the database would accept, and shows
 * the reason instead when the list is empty.
 */
export interface CampWorkflow {
  published: boolean;
  from: string;
  moves: CampMove[];
  selfApprovalAllowed: boolean;
}

/** One row of the risk register, as the save function reads it (0289). */
export interface CampRiskInput {
  hazardAr: string;
  likelihood: number;
  severity: number;
  mitigationAr: string;
  reviewedOn?: string | null;
}

/** One budget line, as the save function reads it (0290). */
export interface CampBudgetInput {
  category: string;
  labelAr: string;
  plannedEgp: number;
  actualEgp: number | null;
  note?: string | null;
}

/** The post-camp evaluation, as the save function reads it (0291). */
export interface CampEvaluationInput {
  summaryAr: string;
  whatWorkedAr?: string | null;
  whatToChangeAr?: string | null;
  attendanceCount?: number | null;
  incidentsCount?: number | null;
}

export type CampsResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'; messageKey: string };

export interface CampsRepository {
  readonly isConfigured: boolean;
  detail(activityId: string): Promise<CampsResult<CampHeader>>;
  risks(activityId: string): Promise<CampsResult<CampRisk[]>>;
  budget(activityId: string): Promise<CampsResult<{ lines: CampBudgetLine[]; totals: CampBudgetTotals }>>;
  evaluation(activityId: string): Promise<CampsResult<CampEvaluation | null>>;
  /** Whether this account may write the camp's registers at all — the same `activities.update` the saves check. */
  canWrite(): Promise<CampsResult<boolean>>;
  /** The moves the published workflow allows from where this camp stands, already filtered by permission. */
  workflow(activityId: string): Promise<CampsResult<CampWorkflow>>;
  /** One move (approve, open registration…), made by the product's own transition function — never a direct status write. */
  transition(activityId: string, to: string, reason?: string | null): Promise<CampsResult<string>>;
  saveRisks(activityId: string, rows: CampRiskInput[]): Promise<CampsResult<number>>;
  saveBudget(activityId: string, rows: CampBudgetInput[]): Promise<CampsResult<number>>;
  saveEvaluation(activityId: string, payload: CampEvaluationInput): Promise<CampsResult<string>>;
}

const failure = <T,>(reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): CampsResult<T> => ({
  ok: false,
  reason,
  messageKey: `camps.states.${reason}`,
});

type Raw = Record<string, unknown>;

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const orNull = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

const toHeader = (row: Raw): CampHeader => ({
  activityId: text(row.activity_id),
  titleAr: text(row.title_ar),
  status: text(row.status),
  startsAt: text(row.starts_at),
  endsAt: orNull(row.ends_at),
  location: orNull(row.location),
  capacity: row.capacity === null || row.capacity === undefined ? null : Number(row.capacity),
  registered: num(row.registered),
  responsibleName: orNull(row.responsible_name),
  costMinor: num(row.cost_minor),
  unitNameAr: orNull(row.unit_name_ar),
});

const toRisk = (row: Raw): CampRisk => ({
  id: text(row.id),
  hazardAr: text(row.hazard_ar),
  likelihood: num(row.likelihood),
  severity: num(row.severity),
  mitigationAr: text(row.mitigation_ar),
  ownerName: orNull(row.owner_name),
  reviewedOn: orNull(row.reviewed_on),
});

const toLine = (row: Raw): CampBudgetLine => ({
  id: text(row.id),
  category: text(row.category),
  labelAr: text(row.label_ar),
  plannedEgp: num(row.planned_egp),
  actualEgp: row.actual_egp === null || row.actual_egp === undefined ? null : Number(row.actual_egp),
  note: orNull(row.note),
});


const toEvaluation = (row: Raw): CampEvaluation => ({
  summaryAr: text(row.summary_ar),
  whatWorkedAr: orNull(row.what_worked_ar),
  whatToChangeAr: orNull(row.what_to_change_ar),
  attendanceCount: row.attendance_count === null || row.attendance_count === undefined ? null : Number(row.attendance_count),
  incidentsCount: row.incidents_count === null || row.incidents_count === undefined ? null : Number(row.incidents_count),
  evaluatedByName: orNull(row.evaluated_by_name),
  evaluatedOn: text(row.evaluated_on),
});

export class UnconfiguredCampsRepository implements CampsRepository {
  readonly isConfigured = false;
  async detail() { return failure<CampHeader>('not_configured'); }
  async risks() { return failure<CampRisk[]>('not_configured'); }
  async budget() { return failure<{ lines: CampBudgetLine[]; totals: CampBudgetTotals }>('not_configured'); }
  async evaluation() { return failure<CampEvaluation | null>('not_configured'); }
  async canWrite() { return failure<boolean>('not_configured'); }
  async workflow() { return failure<CampWorkflow>('not_configured'); }
  async transition() { return failure<string>('not_configured'); }
  async saveRisks() { return failure<number>('not_configured'); }
  async saveBudget() { return failure<number>('not_configured'); }
  async saveEvaluation() { return failure<string>('not_configured'); }
}

export class SupabaseCampsRepository implements CampsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  private readonly reasonOf = (code: string | undefined): 'forbidden' | 'error' => (code === '42501' ? 'forbidden' : 'error');

  async detail(activityId: string): Promise<CampsResult<CampHeader>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('camp_detail', { p_activity: activityId });
    if (error) return failure(this.reasonOf(error.code));
    if (!data) return failure('error');
    return { ok: true, data: toHeader(data as Raw) };
  }

  async risks(activityId: string): Promise<CampsResult<CampRisk[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('camp_risks', { p_activity: activityId });
    if (error) return failure(this.reasonOf(error.code));
    return { ok: true, data: ((data ?? []) as Raw[]).map(toRisk) };
  }

  async budget(activityId: string): Promise<CampsResult<{ lines: CampBudgetLine[]; totals: CampBudgetTotals }>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const [lines, totals] = await Promise.all([
      db.rpc('camp_budget', { p_activity: activityId }),
      db.rpc('camp_budget_totals', { p_activity: activityId }),
    ]);
    if (lines.error) return failure(this.reasonOf(lines.error.code));
    if (totals.error) return failure(this.reasonOf(totals.error.code));
    const totalRow = ((totals.data ?? []) as Raw[])[0] ?? {};
    return {
      ok: true,
      data: {
        lines: ((lines.data ?? []) as Raw[]).map(toLine),
        totals: {
          plannedEgp: num(totalRow.planned_egp),
          actualEgp: num(totalRow.actual_egp),
          remainingEgp: num(totalRow.remaining_egp),
          lines: num(totalRow.lines),
          linesWithoutActual: num(totalRow.lines_without_actual),
        },
      },
    };
  }


  async evaluation(activityId: string): Promise<CampsResult<CampEvaluation | null>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('camp_evaluation', { p_activity: activityId });
    if (error) return failure(this.reasonOf(error.code));
    const row = ((data ?? []) as Raw[])[0];
    return { ok: true, data: row ? toEvaluation(row) : null };
  }


  async canWrite(): Promise<CampsResult<boolean>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    // The same door the three save functions check (0289/0290/0291). A screen that offers a form the database refuses
    // is a screen that lies; asking the database first is cheaper than a refusal the reader has to interpret.
    const { data, error } = await db.rpc('has_permission', { p_permission: 'activities.update', p_scope: null });
    if (error) return failure(this.reasonOf(error.code));
    return { ok: true, data: data === true };
  }

  async workflow(activityId: string): Promise<CampsResult<CampWorkflow>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('activity_workflow_for', { p_activity: activityId });
    if (error) return failure(this.reasonOf(error.code));
    const raw = (data ?? {}) as Raw;
    const moves = Array.isArray(raw.moves) ? (raw.moves as Raw[]) : [];
    const workflow = (raw.workflow ?? null) as Raw | null;
    return {
      ok: true,
      data: {
        published: raw.published === true,
        from: text(raw.from),
        moves: moves.map((move) => ({
          to: text(move.to),
          permission: text(move.permission),
          labelAr: text(move.label_ar),
        })),
        // The setting is data (0052): a camp whose responsible person may not approve their own work says so here
        // rather than failing at the button with a sentence the reader cannot act on.
        selfApprovalAllowed: workflow?.self_approval_allowed !== false,
      },
    };
  }

  async transition(activityId: string, to: string, reason?: string | null): Promise<CampsResult<string>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('transition_activity', {
      p_activity: activityId,
      p_to: to,
      p_reason: reason ?? null,
    });
    if (error) {
      // The self-approval refusal first: its sentence also contains "does not allow", so the order decides whether the
      // reader is told the workflow forbids approving his own camp or told the step is not allowed from this state.
      if ((error.message ?? '').includes('does not allow approving your own work')) {
        return { ok: false, reason: 'error', messageKey: 'camps.move.selfApproval' };
      }
      if ((error.message ?? '').includes('does not allow')) {
        return { ok: false, reason: 'error', messageKey: 'camps.move.notAllowed' };
      }
      return failure(this.reasonOf(error.code));
    }
    return { ok: true, data: text((data as Raw | null)?.status) };
  }

  async saveRisks(activityId: string, rows: CampRiskInput[]): Promise<CampsResult<number>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('camp_risk_save', {
      p_activity: activityId,
      p_rows: rows.map((row) => ({
        hazard_ar: row.hazardAr,
        likelihood: row.likelihood,
        severity: row.severity,
        mitigation_ar: row.mitigationAr,
        reviewed_on: row.reviewedOn ?? null,
      })),
    });
    if (error) return failure(this.reasonOf(error.code));
    return { ok: true, data: num(data) };
  }

  async saveBudget(activityId: string, rows: CampBudgetInput[]): Promise<CampsResult<number>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('camp_budget_save', {
      p_activity: activityId,
      p_rows: rows.map((row) => ({
        category: row.category,
        label_ar: row.labelAr,
        planned_egp: row.plannedEgp,
        // An unknown actual is null, never 0: the totals read "not counted" rather than "nothing spent".
        actual_egp: row.actualEgp,
        note: row.note ?? null,
      })),
    });
    if (error) return failure(this.reasonOf(error.code));
    return { ok: true, data: num(data) };
  }

  async saveEvaluation(activityId: string, payload: CampEvaluationInput): Promise<CampsResult<string>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('camp_evaluation_save', {
      p_activity: activityId,
      p_payload: {
        summary_ar: payload.summaryAr,
        what_worked_ar: payload.whatWorkedAr ?? null,
        what_to_change_ar: payload.whatToChangeAr ?? null,
        attendance_count: payload.attendanceCount ?? null,
        incidents_count: payload.incidentsCount ?? null,
      },
    });
    if (error) return failure(this.reasonOf(error.code));
    return { ok: true, data: text(data) };
  }
}

let cached: CampsRepository | null = null;

export function getCampsRepository(): CampsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseCampsRepository(env) : new UnconfiguredCampsRepository();
  return cached;
}

export function setCampsRepository(repository: CampsRepository | null): void {
  cached = repository;
}
