import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface AuditEvent {
  id: number | string;
  event_type: string;
  actor_id: string | null;
  actor_role: string | null;
  actor_scope: string | null;
  resource_type: string | null;
  resource_id: string | null;
  action: string;
  result: string;
  occurred_at: string;
  correlation_id: string | null;
  request_id: string | null;
  reason: string | null;
  redacted_change_summary: Record<string, unknown> | null;
  security_classification: string;
}

export interface AuditFilters {
  search: string;
  from: string;
  to: string;
  result: string;
  actor: string;
  eventType: string;
  action: string;
  classification: string;
  page: number;
  pageSize: number;
}

export interface AuditPage {
  events: AuditEvent[];
  total: number;
}

export type AuditResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: 'not_configured' | 'invalid_actor' | 'query_failed' | 'forbidden' | 'export_denied'; message?: string };

export interface AuditRepository {
  readonly isConfigured: boolean;
  list(filters: AuditFilters): Promise<AuditResult<AuditPage>>;
  export(filters: AuditFilters): Promise<AuditResult<AuditEvent[]>>;
}

const COLUMNS = [
  'id', 'event_type', 'actor_id', 'actor_role', 'actor_scope',
  'resource_type', 'resource_id', 'action', 'result', 'occurred_at',
  'correlation_id', 'request_id', 'reason', 'redacted_change_summary',
  'security_classification',
].join(',');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isoBoundary(value: string, end = false): string | null {
  if (!value) return null;
  const date = new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function safeSearch(value: string): string {
  return value.trim().replace(/[\\\\,()%_]/g, '\\\\$&');
}

export class SupabaseAuditRepository implements AuditRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async list(filters: AuditFilters): Promise<AuditResult<AuditPage>> {
    if (filters.actor.trim() && !UUID_PATTERN.test(filters.actor.trim())) {
      return { ok: false, reason: 'invalid_actor' };
    }
    const from = isoBoundary(filters.from);
    const to = isoBoundary(filters.to, true);
    if ((filters.from && !from) || (filters.to && !to)) return { ok: false, reason: 'query_failed' };
    const db = getSupabaseClient(this.env);
    let query = db.from('audit_events')
      .select(COLUMNS, { count: 'exact' })
      .order('occurred_at', { ascending: false })
      .order('id', { ascending: false });

    if (from) query = query.gte('occurred_at', from);
    if (to) query = query.lte('occurred_at', to);
    if (filters.result) query = query.eq('result', filters.result);
    if (filters.actor.trim()) query = query.eq('actor_id', filters.actor.trim());
    if (filters.eventType.trim()) query = query.eq('event_type', filters.eventType.trim());
    if (filters.action) query = query.eq('action', filters.action);
    if (filters.classification) query = query.eq('security_classification', filters.classification);
    if (filters.search.trim()) {
      const term = safeSearch(filters.search);
      query = query.or([
        `event_type.ilike.%${term}%`,
        `resource_type.ilike.%${term}%`,
        `action.ilike.%${term}%`,
        `actor_role.ilike.%${term}%`,
        `reason.ilike.%${term}%`,
      ].join(','));
    }

    const fromRow = Math.max(0, filters.page - 1) * filters.pageSize;
    const { data, error, count } = await query.range(fromRow, fromRow + filters.pageSize - 1);
    if (error) return { ok: false, reason: error.code === '42501' ? 'forbidden' : 'query_failed', message: error.message };
    return { ok: true, value: { events: (data ?? []) as unknown as AuditEvent[], total: count ?? 0 } };
  }

  async export(filters: AuditFilters): Promise<AuditResult<AuditEvent[]>> {
    if (filters.actor.trim() && !UUID_PATTERN.test(filters.actor.trim())) {
      return { ok: false, reason: 'invalid_actor' };
    }
    const from = isoBoundary(filters.from);
    const to = isoBoundary(filters.to, true);
    if ((filters.from && !from) || (filters.to && !to)) return { ok: false, reason: 'query_failed' };
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc('audit_events_export', {
      p_from: from,
      p_to: to,
      p_search: filters.search.trim() || null,
      p_result: filters.result || null,
      p_actor: filters.actor.trim() || null,
      p_event_type: filters.eventType.trim() || null,
      p_action: filters.action || null,
      p_classification: filters.classification || null,
      p_limit: 5000,
    });
    if (error) {
      return {
        ok: false,
        reason: error.code === '42501' ? 'export_denied' : 'query_failed',
        message: error.message,
      };
    }
    return { ok: true, value: (data ?? []) as unknown as AuditEvent[] };
  }
}

export class UnconfiguredAuditRepository implements AuditRepository {
  readonly isConfigured = false;
  async list(): Promise<AuditResult<AuditPage>> {
    return { ok: false, reason: 'not_configured' };
  }
  async export(): Promise<AuditResult<AuditEvent[]>> {
    return { ok: false, reason: 'not_configured' };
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
