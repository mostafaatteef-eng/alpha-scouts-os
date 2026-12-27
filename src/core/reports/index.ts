/**
 * The reports module, browser side: five reports over one server read (`app.report_run`, 0139).
 *
 * Two rules shape this file.
 *
 * **One definition per report, read by the screen and by the export.** The columns, their order, what kind of value
 * each holds and which totals belong above the table are declared once, in `REPORTS`. The screen renders that
 * declaration, the Excel sheet is built from it and the printed page is built from it, so a column added to the screen
 * cannot be missing from the file the leadership forwards.
 *
 * **A number is shown as the database wrote it.** Money crosses this boundary as integer piastres and is divided by
 * 100 in exactly one place (`formatMoneyMinor`); a null is never turned into a 0 here — it travels as null and the
 * screen and the export both print «مش معروف».
 */
import { z } from 'zod';
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { CellKind } from './xlsx';

export type ReportKind = 'attendance' | 'fees' | 'progression' | 'activities' | 'library';
export const REPORT_KINDS: ReportKind[] = ['attendance', 'fees', 'progression', 'activities', 'library'];

/** A value a report cell can hold. `null` is «not known» and is never rendered as 0. */
export type ReportValue = string | number | null;
export type ReportRecord = Record<string, ReportValue>;

const record = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));
const count = z.number().int().nonnegative().nullable();

const payloadSchema = z.object({
  kind: z.enum(['attendance', 'fees', 'progression', 'activities', 'library']),
  period: z.object({ from: z.string(), to: z.string() }),
  filters: z.object({ stageId: z.string().nullable(), unitId: z.string().nullable(), yearId: z.string().nullable() }),
  yearCode: z.string().nullable().optional(),
  totals: z.record(z.string(), z.union([z.number(), z.null()])),
  groups: z.array(record),
  rows: z.array(record),
  generatedAt: z.string(),
});

export interface ReportPayload {
  kind: ReportKind;
  period: { from: string; to: string };
  filters: { stageId: string | null; unitId: string | null; yearId: string | null };
  yearCode?: string | null;
  totals: Record<string, number | null>;
  groups: ReportRecord[];
  rows: ReportRecord[];
  generatedAt: string;
}

export interface ReportStage { id: string; nameAr: string; nameEn: string | null }
export interface ReportUnit { id: string; code: string; nameAr: string; nameEn: string; stageId: string }
export interface ReportYear { id: string; code: string; isCurrent: boolean; startsOn: string; endsOn: string }

export interface ReportFilters {
  can: Record<ReportKind, boolean>;
  stages: ReportStage[];
  units: ReportUnit[];
  years: ReportYear[];
  /** Today in Cairo, as the database computed it — the screen's default period ends here, not on the browser's clock. */
  today: string;
}

export const NO_CAPABILITIES: Record<ReportKind, boolean> = {
  attendance: false, fees: false, progression: false, activities: false, library: false,
};

export type ReportFailure = 'not_configured' | 'no_session' | 'forbidden' | 'unknown';
export type ReportRead<T> = { ok: true; data: T } | { ok: false; reason: ReportFailure; messageKey: string };
export interface ReportProblem { code: string; params: Record<string, string> }

export interface ReportQuery {
  from: string;
  to: string;
  stageId: string | null;
  unitId: string | null;
  yearId: string | null;
}

export interface ReportsRepository {
  readonly isConfigured: boolean;
  filters(): Promise<ReportRead<ReportFilters>>;
  run(kind: ReportKind, query: ReportQuery): Promise<ReportRead<ReportPayload>>;
  /** Records that a report left the system as a file. Best effort: a failed audit never blocks the export. */
  logExport(kind: ReportKind, query: ReportQuery, rows: number, format: 'xlsx' | 'pdf'): Promise<void>;
}

const failure = <T>(reason: ReportFailure): ReportRead<T> => ({
  ok: false,
  reason,
  messageKey: `reports.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export class UnconfiguredReportsRepository implements ReportsRepository {
  readonly isConfigured = false;
  async filters() { return failure<ReportFilters>('not_configured'); }
  async run() { return failure<ReportPayload>('not_configured'); }
  async logExport() { /* nothing to record without a database */ }
}

export class SupabaseReportsRepository implements ReportsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const { data } = await db.auth.getSession();
    if (!data.session) return { db, signedIn: false, orgId: null as string | null };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, signedIn: true, orgId: org?.id ?? null };
  }

  async filters(): Promise<ReportRead<ReportFilters>> {
    const { db, signedIn, orgId } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!orgId) return failure('unknown');
    const { data, error } = await db.rpc('report_filters', { p_organization: orgId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    const body = (data ?? {}) as Record<string, unknown>;
    const can = (body.can ?? {}) as Record<string, unknown>;
    const list = <T,>(value: unknown, map: (row: Record<string, unknown>) => T): T[] =>
      ((value ?? []) as Record<string, unknown>[]).map(map);
    return {
      ok: true,
      data: {
        can: {
          attendance: can.attendance === true, fees: can.fees === true, progression: can.progression === true,
          activities: can.activities === true, library: can.library === true,
        },
        stages: list(body.stages, (row) => ({
          id: String(row.id), nameAr: String(row.nameAr), nameEn: (row.nameEn as string | null) ?? null,
        })),
        units: list(body.units, (row) => ({
          id: String(row.id), code: String(row.code), nameAr: String(row.nameAr),
          nameEn: String(row.nameEn), stageId: String(row.stageId),
        })),
        years: list(body.years, (row) => ({
          id: String(row.id), code: String(row.code), isCurrent: row.isCurrent === true,
          startsOn: String(row.startsOn), endsOn: String(row.endsOn),
        })),
        today: String(body.today ?? ''),
      },
    };
  }

  async run(kind: ReportKind, query: ReportQuery): Promise<ReportRead<ReportPayload>> {
    const { db, signedIn, orgId } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!orgId) return failure('unknown');
    const { data, error } = await db.rpc('report_run', {
      p_organization: orgId,
      p_kind: kind,
      p_from: query.from === '' ? null : query.from,
      p_to: query.to === '' ? null : query.to,
      p_stage: query.stageId,
      p_unit: query.unitId,
      p_year: query.yearId,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    const parsed = payloadSchema.safeParse(data);
    if (!parsed.success) return failure('unknown');
    return { ok: true, data: parsed.data as ReportPayload };
  }

  async logExport(kind: ReportKind, query: ReportQuery, rows: number, format: 'xlsx' | 'pdf'): Promise<void> {
    try {
      const { db, signedIn, orgId } = await this.client();
      if (!signedIn || !orgId) return;
      await db.rpc('report_export_log', {
        p_organization: orgId, p_kind: kind, p_from: query.from, p_to: query.to,
        p_stage: query.stageId, p_unit: query.unitId, p_rows: rows, p_format: format,
      });
    } catch {
      // The file is already on its way to the person. A failed audit row is reported by the server, not thrown at them.
    }
  }
}

let cached: ReportsRepository | null = null;

export function getReportsRepository(): ReportsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseReportsRepository(env) : new UnconfiguredReportsRepository();
  return cached;
}

export function setReportsRepository(repository: ReportsRepository | null): void {
  cached = repository;
}

/** The counts a report may carry, so a screen never invents one that the server did not answer. */
export const isCount = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isInteger(value);
export { count, num };
