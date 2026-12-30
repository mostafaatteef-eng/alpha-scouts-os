/**
 * Reading the audit log: the browser side of 0277.
 *
 * `audit_log` has recorded every change since 0008 and had no reader. The database answers one page at a time
 * (`app.audit_page`) and refuses anybody who is not an administrator, which is the policy 0009 already set on the
 * table. This module carries that answer, and turns a page into the file the owner keeps when something changed and
 * nobody knows who changed it.
 *
 * Two rules travel with it:
 *  * the module list is drawn from the log itself (`app.audit_modules`), never from a list in the code — a new audit
 *    trigger appears in the filter on the day it is added;
 *  * the export is the same rows the screen shows, built by `auditCsv` here, so the file and the screen cannot disagree.
 */
import { classifyFailure, type FailureKind } from '../errors';
import { currentSession } from '../supabase/session';
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface AuditRow {
  id: number;
  at: string;
  action: string;
  entityType: string;
  entityId: string | null;
  module: string;
  actorId: string | null;
  actorName: string | null;
  fields: string[];
}

export interface AuditPage { total: number; rows: AuditRow[] }

export interface AuditModuleCount { module: string; rows: number }

export interface AuditFilter {
  module: string | null;
  from: string | null;
  to: string | null;
  limit?: number;
  offset?: number;
}

export type AuditRead<T> = { ok: true; data: T } | { ok: false; reason: FailureKind; messageKey: string };

export interface AuditRepository {
  readonly isConfigured: boolean;
  modules(): Promise<AuditRead<AuditModuleCount[]>>;
  page(filter: AuditFilter): Promise<AuditRead<AuditPage>>;
}

const failure = <T>(reason: FailureKind): AuditRead<T> => ({
  ok: false,
  reason,
  messageKey: `audit.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));

export class UnconfiguredAuditRepository implements AuditRepository {
  readonly isConfigured = false;
  async modules() { return failure<AuditModuleCount[]>('not_configured'); }
  async page() { return failure<AuditPage>('not_configured'); }
}

export class SupabaseAuditRepository implements AuditRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async modules(): Promise<AuditRead<AuditModuleCount[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('audit_modules');
    if (error) return failure(classifyFailure(error));
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        module: String(row.module), rows: num(row.rows),
      })),
    };
  }

  async page(filter: AuditFilter): Promise<AuditRead<AuditPage>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('audit_page', {
      p_module: filter.module, p_from: filter.from, p_to: filter.to,
      p_limit: filter.limit ?? 100, p_offset: filter.offset ?? 0,
    });
    if (error) return failure(classifyFailure(error));
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        total: num(body.total),
        rows: ((body.rows ?? []) as Record<string, unknown>[]).map((row) => ({
          id: num(row.id),
          at: String(row.at),
          action: String(row.action),
          entityType: String(row.entity_type),
          entityId: (row.entity_id as string | null) ?? null,
          module: String(row.module),
          actorId: (row.actor_id as string | null) ?? null,
          actorName: (row.actor_name as string | null) ?? null,
          fields: Array.isArray(row.fields) ? (row.fields as unknown[]).map(String) : [],
        })),
      },
    };
  }
}

let cached: AuditRepository | null = null;

export function getAuditRepository(): AuditRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseAuditRepository(env) : new UnconfiguredAuditRepository();
  return cached;
}

export function setAuditRepository(repository: AuditRepository | null): void {
  cached = repository;
}

/**
 * The page as a CSV file: one row per change, the same columns the table shows.
 *
 * The headers are passed in already translated, because the file is read by a person in their own language and this
 * module does not import the translator. A field list is joined with «، » inside one cell, quoted, so a comma in the
 * list cannot split the row. A cell that starts with `=`, `+`, `-` or `@` is prefixed with an apostrophe: a name is
 * data, not a formula, and a spreadsheet that runs it is the oldest export bug there is.
 */
export function auditCsv(rows: AuditRow[], headers: string[]): string {
  const escape = (value: string): string => {
    const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${guarded.replace(/"/g, '""')}"`;
  };
  const lines = [headers.map(escape).join(',')];
  for (const row of rows) {
    lines.push([
      row.at,
      row.actorName ?? '',
      row.action,
      row.module,
      row.entityType,
      row.entityId ?? '',
      row.fields.join('، '),
    ].map(escape).join(','));
  }
  // A byte order mark, so Excel opens Arabic as Arabic instead of as mojibake.
  return `\ufeff${lines.join('\r\n')}\r\n`;
}
