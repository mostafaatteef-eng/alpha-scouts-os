/**
 * The activity workflow: the edges, the permission each needs, and the two switches.
 *
 * Everything here is data from the published configuration. The browser renders what the server says it may do; it
 * never decides that a move is allowed, and it never hides a move to enforce a rule — the rule is in
 * `app.transition_activity`, and this file is only the shape of the answer.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type ActivityStatusName = 'draft' | 'approved' | 'open' | 'closed' | 'cancelled';

export const STATUSES: ActivityStatusName[] = ['draft', 'approved', 'open', 'closed', 'cancelled'];

export interface WorkflowEdge {
  from: ActivityStatusName;
  to: ActivityStatusName;
  permission: string;
  labelAr: string | null;
}

export interface Workflow {
  edges: WorkflowEdge[];
  selfApprovalAllowed: boolean;
  autoClose: { enabled: boolean; daysAfterEnd: number | null };
}

export interface Move {
  to: ActivityStatusName;
  permission: string;
  labelAr: string | null;
}

export type WorkflowFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export interface WorkflowRead {
  ok: true;
  published: boolean;
  workflow: Workflow | null;
  from: ActivityStatusName | null;
  moves: Move[];
}
export type WorkflowResult = WorkflowRead | { ok: false; reason: WorkflowFailure; messageKey: string };

export interface WorkflowVersion {
  id: string;
  revision: number;
  status: string;
  changeReason: string | null;
  createdAt: string;
  isActive: boolean;
  workflow: Workflow | null;
}

export interface WorkflowWrite {
  ok: boolean;
  reason?: 'forbidden' | 'invalid' | 'error';
  message?: string;
  id?: string;
}

export interface WorkflowRepository {
  readonly isConfigured: boolean;
  read(activityId?: string | null): Promise<WorkflowResult>;
  versions(): Promise<{ ok: true; versions: WorkflowVersion[] } | { ok: false; reason: WorkflowFailure; messageKey: string }>;
  propose(workflow: Workflow, reason: string): Promise<WorkflowWrite>;
  publish(versionId: string): Promise<WorkflowWrite>;
  move(activityId: string, to: ActivityStatusName, reason: string): Promise<WorkflowWrite & { changed?: boolean }>;
}

/** Reads a workflow out of whatever the store returned. A shape it cannot read becomes "nothing published". */
export function toWorkflow(raw: unknown): Workflow | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const edges = Array.isArray(body.edges) ? body.edges : null;
  if (!edges) return null;
  return {
    edges: edges
      .map((edge) => {
        if (!edge || typeof edge !== 'object') return null;
        const row = edge as Record<string, unknown>;
        const from = row.from;
        const to = row.to;
        if (typeof from !== 'string' || typeof to !== 'string') return null;
        if (!(STATUSES as string[]).includes(from) || !(STATUSES as string[]).includes(to)) return null;
        return {
          from: from as ActivityStatusName,
          to: to as ActivityStatusName,
          permission: typeof row.permission === 'string' ? row.permission : '',
          labelAr: typeof row.label_ar === 'string' ? row.label_ar : null,
        };
      })
      .filter((edge): edge is WorkflowEdge => edge !== null),
    selfApprovalAllowed: body.self_approval_allowed !== false,
    autoClose: {
      enabled: (body.auto_close as Record<string, unknown> | undefined)?.enabled === true,
      daysAfterEnd:
        typeof (body.auto_close as Record<string, unknown> | undefined)?.days_after_end === 'number'
          ? ((body.auto_close as Record<string, unknown>).days_after_end as number)
          : null,
    },
  };
}

export function toPayload(workflow: Workflow): Record<string, unknown> {
  return {
    edges: workflow.edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      permission: edge.permission,
      ...(edge.labelAr ? { label_ar: edge.labelAr } : {}),
    })),
    self_approval_allowed: workflow.selfApprovalAllowed,
    // `days_after_end` is only sent when there is a number: the server requires a number for a key it finds, so a
    // JSON null is a refused payload. Sending it unconditionally is what made "go back to this version" fail on the
    // screen while the same call made by hand — with the key left out — succeeded.
    auto_close: {
      enabled: workflow.autoClose.enabled,
      ...(typeof workflow.autoClose.daysAfterEnd === 'number' ? { days_after_end: workflow.autoClose.daysAfterEnd } : {}),
    },
  };
}

/** The problems the editor can name before a round trip; the server refuses the rest. */
export function problems(workflow: Workflow): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const edge of workflow.edges) {
    const key = `${edge.from}>${edge.to}`;
    if (edge.from === edge.to) out.push('workflow.errors.sameStatus');
    else if (seen.has(key)) out.push('workflow.errors.duplicate');
    if (!edge.permission.trim()) out.push('workflow.errors.permission');
    seen.add(key);
  }
  if (workflow.autoClose.enabled && (workflow.autoClose.daysAfterEnd === null || workflow.autoClose.daysAfterEnd < 0)) {
    out.push('workflow.errors.days');
  }
  return [...new Set(out)];
}

function failure(reason: WorkflowFailure): { ok: false; reason: WorkflowFailure; messageKey: string } {
  return {
    ok: false,
    reason,
    messageKey: `workflow.states.${reason === 'no_session' ? 'noSession' : reason === 'forbidden' ? 'forbidden' : reason === 'not_configured' ? 'notConfigured' : 'error'}`,
  };
}

export class UnconfiguredWorkflowRepository implements WorkflowRepository {
  readonly isConfigured = false;
  async read() {
    return failure('not_configured');
  }
  async versions() {
    return failure('not_configured');
  }
  async propose() {
    return { ok: false, reason: 'error' as const, message: 'workflow.errors.error' };
  }
  async publish() {
    return { ok: false, reason: 'error' as const, message: 'workflow.errors.error' };
  }
  async move() {
    return { ok: false, reason: 'error' as const, message: 'workflow.errors.error' };
  }
}

export class SupabaseWorkflowRepository implements WorkflowRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async read(activityId?: string | null): Promise<WorkflowResult> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('activity_workflow_for', { p_activity: activityId ?? null });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as { published?: boolean; workflow?: unknown; from?: string; moves?: unknown };
    return {
      ok: true,
      published: body.published === true,
      workflow: toWorkflow(body.workflow),
      from: typeof body.from === 'string' ? (body.from as ActivityStatusName) : null,
      moves: Array.isArray(body.moves)
        ? (body.moves as Record<string, unknown>[]).map((move) => ({
            to: String(move.to) as ActivityStatusName,
            permission: String(move.permission ?? ''),
            labelAr: (move.label_ar as string | null) ?? null,
          }))
        : [],
    };
  }

  async versions() {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data: definition, error: definitionError } = await db
      .from('configuration_definitions')
      .select('id, active_version_id')
      .eq('domain', 'activity')
      .eq('config_key', 'workflow')
      .maybeSingle();
    if (definitionError) return failure('error');
    if (!definition) return { ok: true as const, versions: [] };
    const { data, error } = await db
      .from('configuration_versions')
      .select('id, revision, status, change_reason, created_at, payload')
      .eq('definition_id', definition.id)
      .order('revision', { ascending: false });
    if (error) return failure('error');
    return {
      ok: true as const,
      versions: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        revision: Number(row.revision),
        status: String(row.status),
        changeReason: (row.change_reason as string | null) ?? null,
        createdAt: String(row.created_at),
        isActive: row.id === definition.active_version_id,
        workflow: toWorkflow(row.payload),
      })),
    };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<WorkflowWrite & { changed?: boolean }> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'forbidden', message: 'workflow.states.noSession' };
    const { data, error } = await db.rpc(fn, args);
    if (!error) {
      const body = (data ?? {}) as { changed?: boolean; id?: string };
      return { ok: true, id: typeof data === 'string' ? data : body.id, changed: body.changed };
    }
    // A code becomes a sentence in the person's language; the server's own text is kept as a title, not as the message.
    if (error.code === '42501') return { ok: false, reason: 'forbidden', message: 'workflow.errors.forbidden' };
    if (error.code === '22023') return { ok: false, reason: 'invalid', message: 'workflow.errors.invalid' };
    return { ok: false, reason: 'error', message: 'workflow.errors.error' };
  }

  propose(workflow: Workflow, reason: string): Promise<WorkflowWrite> {
    return this.call('propose_activity_workflow', { p_payload: toPayload(workflow), p_change_reason: reason });
  }

  publish(versionId: string): Promise<WorkflowWrite> {
    return this.call('publish_configuration', { p_version_id: versionId });
  }

  move(activityId: string, to: ActivityStatusName, reason: string) {
    return this.call('transition_activity', { p_activity: activityId, p_to: to, p_reason: reason });
  }
}

let cached: WorkflowRepository | null = null;

export function getWorkflowRepository(): WorkflowRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseWorkflowRepository(env) : new UnconfiguredWorkflowRepository();
  return cached;
}

export function setWorkflowRepository(repository: WorkflowRepository | null): void {
  cached = repository;
}
