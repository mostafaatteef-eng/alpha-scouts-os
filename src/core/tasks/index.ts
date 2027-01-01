import { z } from 'zod';
import { currentSession } from '../supabase/session';
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv } from '../auth/env';

/**
 * What is waiting on a decision, in one read (0351/0352).
 *
 * The four queues keep their own screens and their own rules; this module only asks the one question a person who
 * decides actually asks — "what is waiting on me, and where do I go to decide it". The state on each row is the one its
 * module already uses, so the screen shows it as it is and does not translate it into a vocabulary of its own.
 */

export const TASK_KINDS = ['admission', 'badge', 'certificate', 'activity'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export interface TaskRow {
  kind: TaskKind;
  itemId: string;
  titleAr: string;
  subtitleAr: string;
  state: string;
  scopeNameAr: string | null;
  occurredAt: string;
}

const rowSchema = z.object({
  kind: z.enum(TASK_KINDS),
  item_id: z.string(),
  title_ar: z.string().nullable(),
  subtitle_ar: z.string().nullable(),
  state: z.string(),
  scope_name_ar: z.string().nullable(),
  occurred_at: z.string().nullable(),
});

const rowsSchema = z.array(rowSchema);

export type TasksResult =
  | { ok: true; rows: TaskRow[] }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'; messageKey: string };

export interface TasksFilters {
  kind?: TaskKind | null;
  scope?: string | null;
}

export interface TasksRepository {
  list(filters?: TasksFilters): Promise<TasksResult>;
}

const failure = (reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): TasksResult => ({
  ok: false,
  reason,
  messageKey: `tasks.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

class UnconfiguredTasksRepository implements TasksRepository {
  async list(): Promise<TasksResult> {
    return failure('not_configured');
  }
}

class SupabaseTasksRepository implements TasksRepository {
  async list(filters: TasksFilters = {}): Promise<TasksResult> {
    const env = readAuthEnv();
    if (!isAuthConfigured(env)) return failure('not_configured');
    const db = getSupabaseClient(env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');

    const { data, error } = await db.rpc('task_queue', {
      p_kind: filters.kind ?? null,
      p_scope: filters.scope ?? null,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    const parsed = rowsSchema.safeParse(data);
    if (!parsed.success) return failure('error');

    return {
      ok: true,
      rows: parsed.data.map((row) => ({
        kind: row.kind,
        itemId: row.item_id,
        titleAr: row.title_ar ?? '',
        subtitleAr: row.subtitle_ar ?? '',
        state: row.state,
        scopeNameAr: row.scope_name_ar,
        occurredAt: row.occurred_at ?? '',
      })),
    };
  }
}

let repository: TasksRepository | null = null;

export function getTasksRepository(): TasksRepository {
  if (!repository) repository = new SupabaseTasksRepository();
  return repository;
}

/** A development harness answers in place of the server; production never sets this. */
export function setTasksRepository(next: TasksRepository | null): void {
  repository = next ?? new SupabaseTasksRepository();
}

/** Where a row is decided: the module that owns it, opened on the item when it has a page for one. */
export function taskHref(base: string, row: TaskRow): string {
  switch (row.kind) {
    case 'admission':
      return `${base}/admissions/${row.itemId}`;
    case 'certificate':
      return `${base}/certificates/queue`;
    case 'badge':
      return `${base}/badges`;
    case 'activity':
      return `${base}/activities`;
  }
}
