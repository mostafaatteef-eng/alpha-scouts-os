/**
 * Reading a member file, and sending it to the server.
 *
 * The file never leaves the browser as a file: it is parsed here and the rows travel as JSON to one function, so
 * nothing is uploaded to storage (file upload is still an open blocker, B-26) and nothing is written before the person
 * presses the button.
 *
 * Two formats, because the file that comes from a school is an Excel sheet and not a CSV export:
 *  * `.csv` is read here — the format is small enough that a dependency would cost more than it saves;
 *  * `.xlsx` is read by a parser loaded **on demand**, so a build that never imports a sheet never ships the parser.
 *
 * The preview and the write call the same server function, so what the preview says is what the write does.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

/** The columns the server reads. A file may carry more; the extra ones are ignored. */
export const IMPORT_COLUMNS = [
  'first_name_ar',
  'father_name_ar',
  'grandfather_name_ar',
  'last_name_ar',
  'first_name_en',
  'father_name_en',
  'grandfather_name_en',
  'last_name_en',
  'gender',
  'birth_date',
  'stage_code',
  'section_code',
  'unit_code',
  'scout_code',
  'joined_on',
  'status',
  'school',
  'notes',
  'guardian_name',
  'guardian_phone',
  'guardian_relation',
  'guardian_email',
] as const;

/** Columns a file cannot be imported without. Everything else may be absent. */
export const REQUIRED_COLUMNS = ['first_name_ar', 'father_name_ar', 'grandfather_name_ar', 'last_name_ar', 'gender', 'birth_date', 'stage_code', 'section_code', 'unit_code'] as const;

export type ImportRow = Record<string, string>;

export interface ParsedFile {
  headers: string[];
  rows: ImportRow[];
  missing: string[];
  unknown: string[];
}

export type FileRead =
  | { ok: true; file: ParsedFile }
  | { ok: false; reason: 'empty' | 'unreadable' | 'no_header'; message: string };

/** The header names a person is likely to type, mapped to the column the server reads. */
const HEADER_ALIASES: Record<string, string> = {
  'الاسم الأول': 'first_name_ar',
  'الاسم الاول': 'first_name_ar',
  'الاسم': 'first_name_ar',
  'اسم العضو': 'first_name_ar',
  'اسم': 'first_name_ar',
  'اسم الأب': 'father_name_ar',
  'اسم الاب': 'father_name_ar',
  'اسم الجد': 'grandfather_name_ar',
  'اسم العائلة': 'last_name_ar',
  'العائلة': 'last_name_ar',
  'النسب': 'last_name_ar',
  'first name': 'first_name_ar',
  'firstname': 'first_name_ar',
  'father name': 'father_name_ar',
  'grandfather name': 'grandfather_name_ar',
  'last name': 'last_name_ar',
  'lastname': 'last_name_ar',
  'الجنس': 'gender',
  'النوع': 'gender',
  'تاريخ الميلاد': 'birth_date',
  'الميلاد': 'birth_date',
  'المرحلة': 'stage_code',
  'القطاع': 'section_code',
  'القسم': 'section_code',
  'الفرقة': 'unit_code',
  'الوحدة': 'unit_code',
  'رقم العضوية': 'scout_code',
  'كود العضو': 'scout_code',
  'تاريخ الانضمام': 'joined_on',
  'الحالة': 'status',
  'المدرسة': 'school',
  'ملاحظات': 'notes',
  'ولي الأمر': 'guardian_name',
  'ولي الامر': 'guardian_name',
  'اسم ولي الأمر': 'guardian_name',
  'تليفون ولي الأمر': 'guardian_phone',
  'هاتف ولي الأمر': 'guardian_phone',
  'رقم ولي الأمر': 'guardian_phone',
  'تليفون': 'guardian_phone',
  'هاتف': 'guardian_phone',
  'صلة القرابة': 'guardian_relation',
  'القرابة': 'guardian_relation',
  'بريد ولي الأمر': 'guardian_email',
};

const normaliseHeader = (raw: string): string => {
  const trimmed = raw.replace(/^\uFEFF/, '').trim();
  const lower = trimmed.toLowerCase().replace(/[\s_]+/g, '_');
  if ((IMPORT_COLUMNS as readonly string[]).includes(lower)) return lower;
  return HEADER_ALIASES[trimmed] ?? HEADER_ALIASES[lower.replace(/_/g, ' ')] ?? lower;
};

/** A CSV reader that honours quotes, so a name with a comma in it is one field and not two. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];
    if (quoted) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/** Turns a grid of cells into named rows, and says which required columns the file is missing. */
export function toRows(grid: string[][]): FileRead {
  if (grid.length === 0) return { ok: false, reason: 'empty', message: 'import.errors.empty' };
  const headers = grid[0].map(normaliseHeader);
  const known = headers.filter((header) => header !== '');
  if (known.length === 0) return { ok: false, reason: 'no_header', message: 'import.errors.noHeader' };

  const rows = grid.slice(1).map((cells) => {
    const row: ImportRow = {};
    headers.forEach((header, index) => {
      if (header === '') return;
      row[header] = (cells[index] ?? '').trim();
    });
    return row;
  });

  const missing = REQUIRED_COLUMNS.filter((column) => !headers.includes(column));
  const unknown = headers.filter((header) => header !== '' && !(IMPORT_COLUMNS as readonly string[]).includes(header));
  return { ok: true, file: { headers, rows, missing, unknown } };
}

/** The file's text, through whichever reader this browser gives us. */
async function fileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export async function readFile(file: File): Promise<FileRead> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    // Loaded on demand: a build that never opens a sheet never downloads the parser.
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    // The parser types its result as sheets; a single-sheet file is a grid of cells.
    const grid = (await readXlsxFile(file)) as unknown as unknown[][];
    return toRows(grid.map((cells) => cells.map((cell) => (cell === null || cell === undefined ? '' : String(cell)))));
  }
  const text = await fileText(file);
  return toRows(parseCsv(text));
}

// ---------------------------------------------------------------- the server half

export type ImportMode = 'active' | 'applicant';

/** A refusal is a code and its parameters. The sentence is written by the interface, never by the database. */
export interface ImportProblem {
  code: string;
  params?: Record<string, string | null>;
}

export interface RowProblem {
  row: number;
  problems: ImportProblem[];
}

/** Every code `app.members_import_validate` can return. A code with no sentence in the locales is a screen defect. */
export const PROBLEM_CODES = [
  'first_name_required',
  'father_name_required',
  'grandfather_name_required',
  'last_name_required',
  'gender_invalid',
  'birth_date_required',
  'birth_date_format',
  'birth_date_invalid',
  'joined_on_format',
  'status_unknown',
  'stage_not_found',
  'section_not_found',
  'unit_not_in_section',
  'stage_not_unit_stage',
  'gender_not_stage',
  'gender_not_unit',
  'scout_code_format',
  'scout_code_taken',
  'guardian_name_required',
  'guardian_phone_required',
  'guardian_relation_required',
  'guardian_phone_invalid',
  'duplicate_in_file',
  'member_exists',
] as const;

export interface ImportPreview {
  rows: number;
  valid: number;
  invalid: number;
  errors: RowProblem[];
  clean: Record<string, unknown>[];
  statusCounts: Record<string, number>;
  capacity: Record<string, number>;
}

export interface ImportResult {
  importId: string;
  inserted: number;
  guardians: number;
}

export interface ImportBatch {
  importId: string;
  filename: string | null;
  rowCount: number;
  insertedCount: number;
  status: string;
  createdAt: string;
}

export type ImportFailure = 'not_configured' | 'no_session' | 'forbidden' | 'invalid' | 'unknown' | 'error';

export type ImportRead<T> = { ok: true; data: T } | { ok: false; reason: ImportFailure; messageKey: string };

export interface ImportRepository {
  readonly isConfigured: boolean;
  preview(rows: ImportRow[], mode: ImportMode): Promise<ImportRead<ImportPreview>>;
  commit(rows: ImportRow[], mode: ImportMode, filename: string): Promise<ImportRead<ImportResult>>;
  batches(): Promise<ImportRead<ImportBatch[]>>;
  undo(importId: string): Promise<ImportRead<{ removedMembers: number; removedGuardians: number }>>;
}

/** The mode the person chose decides the status of a row that does not name one. */
export function applyMode(rows: ImportRow[], mode: ImportMode): ImportRow[] {
  return rows.map((row) => (row.status && row.status.trim() !== '' ? row : { ...row, status: mode }));
}

const failure = (reason: ImportFailure): ImportRead<never> => ({
  ok: false,
  reason,
  messageKey: `import.errors.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason === 'forbidden' ? 'forbidden' : reason === 'invalid' ? 'invalid' : reason === 'unknown' ? 'unknown' : 'error'}`,
});

export class UnconfiguredImportRepository implements ImportRepository {
  readonly isConfigured = false;
  async preview() {
    return failure('not_configured');
  }
  async commit() {
    return failure('not_configured');
  }
  async batches() {
    return failure('not_configured');
  }
  async undo() {
    return failure('not_configured');
  }
}

export class SupabaseImportRepository implements ImportRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async preview(rows: ImportRow[], mode: ImportMode): Promise<ImportRead<ImportPreview>> {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('members_import_preview', {
      p_organization: org.id,
      p_rows: applyMode(rows, mode),
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : error.code === '22023' ? 'invalid' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        rows: Number(body.rows ?? 0),
        valid: Number(body.valid ?? 0),
        invalid: Number(body.invalid ?? 0),
        errors: (body.errors as RowProblem[]) ?? [],
        clean: (body.clean as Record<string, unknown>[]) ?? [],
        statusCounts: (body.status_counts as Record<string, number>) ?? {},
        capacity: (body.capacity as Record<string, number>) ?? {},
      },
    };
  }

  async commit(rows: ImportRow[], mode: ImportMode, filename: string): Promise<ImportRead<ImportResult>> {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('members_import_commit', {
      p_organization: org.id,
      p_rows: applyMode(rows, mode),
      p_filename: filename,
    });
    if (error) {
      if (error.code === '42501') return failure('forbidden');
      if (error.code === '22023') return failure('invalid');
      if (!error.code) return failure('unknown');
      return failure('error');
    }
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        importId: String(body.import_id),
        inserted: Number(body.inserted ?? 0),
        guardians: Number(body.guardians ?? 0),
      },
    };
  }

  async batches(): Promise<ImportRead<ImportBatch[]>> {
    const { db, org, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');
    const { data, error } = await db.rpc('members_imports', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        importId: String(row.import_id),
        filename: (row.filename as string | null) ?? null,
        rowCount: Number(row.row_count ?? 0),
        insertedCount: Number(row.inserted_count ?? 0),
        status: String(row.status),
        createdAt: String(row.created_at),
      })),
    };
  }

  async undo(importId: string): Promise<ImportRead<{ removedMembers: number; removedGuardians: number }>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('members_import_undo', { p_import: importId });
    if (error) {
      if (error.code === '42501') return failure('forbidden');
      if (error.code === '22023') return failure('invalid');
      if (!error.code) return failure('unknown');
      return failure('error');
    }
    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { removedMembers: Number(body.removed_members ?? 0), removedGuardians: Number(body.removed_guardians ?? 0) } };
  }
}

let cached: ImportRepository | null = null;

export function getImportRepository(): ImportRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseImportRepository(env) : new UnconfiguredImportRepository();
  return cached;
}

export function setImportRepository(repository: ImportRepository | null): void {
  cached = repository;
}
