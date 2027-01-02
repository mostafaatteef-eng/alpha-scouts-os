/**
 * The leader's plan: a sheet of meetings, activities and camps for the unit's year.
 *
 * The file never leaves the browser as a file. It is read here (`.xlsx` through a parser loaded on demand, `.csv`
 * through the reader the member import already uses) and the rows travel as JSON to one function, so what the preview
 * shows is what the write does — the same rule the member import follows.
 *
 * A plan row is an intention, not a meeting: the screen says so, and the database stores it as a plan (0265) rather
 * than creating meetings nobody held.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { parseCsv } from '../import';
import { problemFrom, type MeetingsProblem } from '../meetings';

export const PLAN_KINDS = ['meeting', 'activity', 'camp'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export type PlansFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type PlansResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: PlansFailure; messageKey: string };

export interface PlanUnit {
  id: string;
  nameAr: string;
  scope?: string;
}

export interface PlanRow {
  kind: PlanKind;
  titleAr: string;
  /** `YYYY-MM-DD`, in Cairo's calendar: a plan is a date, not an instant. */
  scheduledOn: string;
  endsOn: string | null;
  place: string | null;
  notes: string | null;
}

export interface PlanRecord extends PlanRow {
  planId: string;
  uploadedByName: string | null;
  uploadedAt: string | null;
}

/** A line of the file that could not become a row, with the reason the screen names beside it. */
export interface PlanLineProblem {
  /** The line in the sheet, counting the header as line 1 — the number a person sees in Excel. */
  line: number;
  reason: 'kind' | 'title' | 'date';
}

export interface ParsedPlan {
  rows: PlanRow[];
  problems: PlanLineProblem[];
  /** Lines that carried nothing at all and were skipped, so a padded sheet is not reported as broken. */
  blank: number;
}

export type PlanFileRead =
  | { ok: true; plan: ParsedPlan }
  | { ok: false; reason: 'empty' | 'no_header' | 'unreadable'; messageKey: string };

export type PlanWrite =
  | { ok: true; rows: number }
  | { ok: false; problem: MeetingsProblem }
  | { ok: false; reason: 'unknown'; messageKey: string };

export interface PlansRepository {
  readonly isConfigured: boolean;
  units(): Promise<PlansResult<PlanUnit[]>>;
  rows(unitId: string): Promise<PlansResult<PlanRecord[]>>;
  save(unitId: string, rows: PlanRow[]): Promise<PlanWrite>;
}

function failure<T>(reason: PlansFailure): PlansResult<T> {
  const key =
    reason === 'no_session' ? 'noSession' : reason === 'forbidden' ? 'forbidden' : reason === 'not_configured' ? 'notConfigured' : 'error';
  return { ok: false, reason, messageKey: `plans.states.${key}` };
}

// ---------------------------------------------------------------- reading the sheet

/** The header names a leader is likely to type, mapped to the column this module reads. */
const HEADER_ALIASES: Record<string, keyof PlanRow | 'endsOn'> = {
  النوع: 'kind',
  نوع: 'kind',
  الحدث: 'kind',
  البند: 'kind',
  kind: 'kind',
  type: 'kind',
  العنوان: 'titleAr',
  عنوان: 'titleAr',
  الاسم: 'titleAr',
  الموضوع: 'titleAr',
  title: 'titleAr',
  name: 'titleAr',
  التاريخ: 'scheduledOn',
  تاريخ: 'scheduledOn',
  اليوم: 'scheduledOn',
  date: 'scheduledOn',
  ينتهي: 'endsOn',
  الانتهاء: 'endsOn',
  حتى: 'endsOn',
  نهاية: 'endsOn',
  ends_on: 'endsOn',
  end: 'endsOn',
  المكان: 'place',
  مكان: 'place',
  الموقع: 'place',
  place: 'place',
  location: 'place',
  ملاحظات: 'notes',
  ملاحظة: 'notes',
  notes: 'notes',
  note: 'notes',
};

const KIND_WORDS: Record<string, PlanKind> = {
  meeting: 'meeting',
  meetings: 'meeting',
  اجتماع: 'meeting',
  اجتماعات: 'meeting',
  اجتماع_شهري: 'meeting',
  activity: 'activity',
  activities: 'activity',
  نشاط: 'activity',
  أنشطة: 'activity',
  انشطة: 'activity',
  camp: 'camp',
  camps: 'camp',
  معسكر: 'camp',
  معسكرات: 'camp',
};

// Arabic-Indic and Persian digits, by code point: this file never carries one of those characters itself.
const NON_LATIN_DIGIT = /[\u0660-\u0669\u06F0-\u06F9]/;

/** Arabic-Indic digits are what an Arabic keyboard produces; a date is still a date. */
export function normaliseDigits(raw: string): string {
  return raw.replace(NON_LATIN_DIGIT, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x0660 && code <= 0x0669 ? code - 0x0660 : code - 0x06f0);
  });
}

const pad = (value: string) => value.padStart(2, '0');

/**
 * A date as the sheet holds it, in `YYYY-MM-DD`, or null.
 *
 * Two shapes are accepted because both are in use: the ISO date an export writes, and the day-first date an Egyptian
 * sheet is typed in (`17/12/2026`). A day-first date whose first number cannot be a month is read day-first even in the
 * slash form, so `17/12/2026` is not silently refused as an invalid month.
 */
export function normalisePlanDate(raw: string): string | null {
  const value = normaliseDigits(raw).trim().replace(/[.\-]/g, '/');
  if (value === '') return null;
  const iso = value.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dayFirst = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dayFirst) return validDate(Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1]));
  return null;
}

function validDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(String(month))}-${pad(String(day))}`;
}

/** A date cell the parser handed back as a `Date`, kept in its own calendar day rather than shifted by the offset. */
function dateCellToIso(value: Date): string {
  return `${value.getFullYear()}-${pad(String(value.getMonth() + 1))}-${pad(String(value.getDate()))}`;
}

const cellText = (cell: unknown): string => {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return dateCellToIso(cell);
  return String(cell).trim();
};

const normaliseHeader = (raw: unknown): string => {
  const trimmed = cellText(raw).replace(/^\uFEFF/, '').trim();
  const lower = trimmed.toLowerCase().replace(/[\s_]+/g, '_');
  return HEADER_ALIASES[trimmed] ?? HEADER_ALIASES[lower] ?? HEADER_ALIASES[lower.replace(/_/g, ' ')] ?? '';
};

export function normaliseKind(raw: string): PlanKind | null {
  const value = cellText(raw).trim().toLowerCase();
  return KIND_WORDS[value] ?? null;
}

/** Turns the grid into plan rows, naming the line of every row it could not read. */
export function toPlan(grid: unknown[][]): PlanFileRead {
  const anyCell = grid.some((cells) => cells.some((cell) => cellText(cell) !== ''));
  if (!anyCell) return { ok: false, reason: 'empty', messageKey: 'plans.errors.empty' };

  const headers = (grid[0] ?? []).map(normaliseHeader);
  if (headers.every((header) => header === '')) {
    return { ok: false, reason: 'no_header', messageKey: 'plans.errors.noHeader' };
  }

  const parsed: PlanRow[] = [];
  const problems: PlanLineProblem[] = [];
  let blank = 0;

  // The rows are not filtered before they are read: a blank line in the middle of a sheet must not shift the line
  // numbers of the rows below it, because the number the screen prints is the number the person sees in Excel.
  grid.slice(1).forEach((cells, index) => {
    const line = index + 2;
    if (!cells.some((cell) => cellText(cell) !== '')) {
      blank += 1;
      return;
    }

    const record: Partial<Record<keyof PlanRow, string>> = {};
    headers.forEach((header, column) => {
      if (header === '') return;
      record[header as keyof PlanRow] = cellText(cells[column]);
    });

    const kind = normaliseKind(record.kind ?? '');
    const title = (record.titleAr ?? '').trim();
    const scheduledOn = normalisePlanDate(record.scheduledOn ?? '');

    if (kind === null) {
      problems.push({ line, reason: 'kind' });
      return;
    }
    if (title === '') {
      problems.push({ line, reason: 'title' });
      return;
    }
    if (scheduledOn === null) {
      problems.push({ line, reason: 'date' });
      return;
    }
    const endsOn = normalisePlanDate(record.endsOn ?? '');
    if ((record.endsOn ?? '') !== '' && endsOn === null) {
      problems.push({ line, reason: 'date' });
      return;
    }
    if (endsOn !== null && endsOn < scheduledOn) {
      problems.push({ line, reason: 'date' });
      return;
    }

    parsed.push({
      kind,
      titleAr: title,
      scheduledOn,
      endsOn,
      place: (record.place ?? '').trim() === '' ? null : (record.place ?? '').trim(),
      notes: (record.notes ?? '').trim() === '' ? null : (record.notes ?? '').trim(),
    });
  });

  return { ok: true, plan: { rows: parsed, problems, blank } };
}

async function fileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Reads the file the person chose. The parser for a sheet is loaded only when a sheet is opened. */
export async function readPlanFile(file: File): Promise<PlanFileRead> {
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      const { default: readXlsxFile } = await import('read-excel-file/browser');
      const grid = (await readXlsxFile(file)) as unknown as unknown[][];
      return toPlan(grid);
    }
    return toPlan(parseCsv(await fileText(file)));
  } catch {
    return { ok: false, reason: 'unreadable', messageKey: 'plans.errors.unreadable' };
  }
}

// ---------------------------------------------------------------- the template

/**
 * The six columns the reader reads, in the order it reads them.
 *
 * A template whose headers are the reader's own headers in the reader's own order is a template a leader can fill in
 * and upload without the screen naming a single line back at him. The order is written here once, so the file and the
 * reader cannot drift apart.
 */
export const PLAN_TEMPLATE_HEADERS = ['النوع', 'العنوان', 'التاريخ', 'ينتهي', 'المكان', 'ملاحظات'] as const;

/** One filled line, so the shape of a kind and of a date is shown rather than described. */
const PLAN_TEMPLATE_EXAMPLE = ['اجتماع', 'اجتماع شهري', '2026-12-17', '', 'مقر المجموعة', ''];

const csvCell = (value: string): string => `"${value.replace(/"/g, '""')}"`;

/**
 * The template as a file: the headers, one filled line, CRLF endings and a byte-order mark.
 *
 * Excel on Windows reads a comma-separated Arabic file as mojibake unless the file starts with the mark, and it writes
 * its own files with CRLF; both are here so that the file a leader downloads is the file Excel opens. Every cell is
 * quoted, which is what keeps a title that carries a comma or a quote in one column.
 */
export function planTemplateCsv(): string {
  const lines: readonly (readonly string[])[] = [PLAN_TEMPLATE_HEADERS, PLAN_TEMPLATE_EXAMPLE];
  const body = lines.map((cells) => cells.map(csvCell).join(',')).join('\r\n');
  return `\uFEFF${body}\r\n`;
}

// ---------------------------------------------------------------- the server half

const str = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const nullable = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

export class UnconfiguredPlansRepository implements PlansRepository {
  readonly isConfigured = false;
  async units() {
    return failure<PlanUnit[]>('not_configured');
  }
  async rows() {
    return failure<PlanRecord[]>('not_configured');
  }
  async save(): Promise<PlanWrite> {
    return { ok: false, reason: 'unknown', messageKey: 'plans.states.notConfigured' };
  }
}

export class SupabasePlansRepository implements PlansRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async units(): Promise<PlansResult<PlanUnit[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_plan_units');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: str(row.unit_id),
        nameAr: str(row.unit_name_ar),
        scope: nullable(row.scope) ?? undefined,
      })),
    };
  }

  async rows(unitId: string): Promise<PlansResult<PlanRecord[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('unit_leader_plans', { p_unit: unitId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        planId: str(row.plan_id),
        kind: (PLAN_KINDS as readonly string[]).includes(str(row.kind)) ? (str(row.kind) as PlanKind) : 'meeting',
        titleAr: str(row.title_ar),
        scheduledOn: str(row.scheduled_on).slice(0, 10),
        endsOn: nullable(row.ends_on) === null ? null : str(row.ends_on).slice(0, 10),
        place: nullable(row.place),
        notes: nullable(row.notes),
        uploadedByName: nullable(row.uploaded_by_name),
        uploadedAt: nullable(row.uploaded_at),
      })),
    };
  }

  async save(unitId: string, rows: PlanRow[]): Promise<PlanWrite> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'unknown', messageKey: 'plans.states.noSession' };
    const { data, error } = await db.rpc('leader_plan_save', {
      p_unit: unitId,
      p_payload: {
        rows: rows.map((row) => ({
          kind: row.kind,
          title_ar: row.titleAr,
          scheduled_on: row.scheduledOn,
          ends_on: row.endsOn,
          place: row.place,
          notes: row.notes,
        })),
      },
    });
    if (error) {
      const problem = problemFrom(error);
      if (problem) return { ok: false, problem };
      if (error.code === '42501') return { ok: false, problem: { code: 'forbidden', params: {} } };
      if (!error.code) return { ok: false, reason: 'unknown', messageKey: 'plans.states.error' };
      return { ok: false, problem: { code: 'error', params: {} } };
    }
    const body = (data ?? {}) as { rows?: number };
    return { ok: true, rows: typeof body.rows === 'number' ? body.rows : 0 };
  }
}

let cached: PlansRepository | null = null;

export function getPlansRepository(): PlansRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabasePlansRepository(env) : new UnconfiguredPlansRepository();
  return cached;
}

export function setPlansRepository(repository: PlansRepository | null): void {
  cached = repository;
}
