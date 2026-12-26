/**
 * Activities data access.
 *
 * Reads go through `public.list_activities` (migration 0021), which runs with the caller's own
 * permissions: row level security decides which activities exist for this user. Nothing here
 * filters by role in the browser, because a browser filter is not an authorization boundary.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { getPermissionRepository } from '../permissions';

export type ActivityStatus = 'draft' | 'approved' | 'open' | 'closed' | 'cancelled';

export interface ActivityRow {
  activityId: string;
  titleAr: string;
  kind: string;
  status: ActivityStatus;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  capacity: number | null;
  registered: number;
  remaining: number | null;
  unitNameAr: string | null;
  responsibleName: string | null;
  costMinor: number;
  synthetic?: boolean;
}

export interface ActivitiesQuery {
  status?: ActivityStatus | null;
  kind?: string | null;
  from?: string | null;
  to?: string | null;
}

export interface ActivitiesPage {
  rows: ActivityRow[];
  total: number;
}

export type ActivitiesFailureReason = 'not_configured' | 'no_session' | 'error';

export type ActivitiesResult =
  | { ok: true; page: ActivitiesPage; canCreate: boolean }
  | { ok: false; reason: ActivitiesFailureReason; messageKey: string };

export interface ActivitiesRepository {
  readonly isConfigured: boolean;
  list(query?: ActivitiesQuery): Promise<ActivitiesResult>;
}

const failure = (reason: ActivitiesFailureReason, messageKey: string): ActivitiesResult => ({
  ok: false,
  reason,
  messageKey,
});

export class UnconfiguredActivitiesRepository implements ActivitiesRepository {
  readonly isConfigured = false;
  async list(): Promise<ActivitiesResult> {
    return failure('not_configured', 'activities.states.notConfigured');
  }
}

interface ListRow {
  activity_id: string;
  title_ar: string;
  kind: string;
  status: ActivityStatus;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  capacity: number | null;
  registered: number;
  remaining: number | null;
  unit_name_ar: string | null;
  responsible_name: string | null;
  cost_minor: number;
  total_count: number;
}

export class SupabaseActivitiesRepository implements ActivitiesRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async list(query: ActivitiesQuery = {}): Promise<ActivitiesResult> {
    const db = getSupabaseClient(this.env);
    const { data: sessionData } = await db.auth.getSession();
    if (!sessionData.session) return failure('no_session', 'activities.states.noSession');

    const { data: org, error: orgError } = await db
      .from('organizations')
      .select('id')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (orgError) return failure('error', 'activities.states.error');
    if (!org) return { ok: true, page: { rows: [], total: 0 }, canCreate: false };

    const { data, error } = await db.rpc('list_activities', {
      p_organization: org.id,
      p_status: query.status ?? null,
      p_kind: query.kind ?? null,
      p_from: query.from ?? null,
      p_to: query.to ?? null,
    });
    if (error) return failure('error', 'activities.states.error');

    const rows = ((data ?? []) as ListRow[]).map((r) => ({
      activityId: r.activity_id,
      titleAr: r.title_ar,
      kind: r.kind,
      status: r.status,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      location: r.location,
      capacity: r.capacity,
      registered: r.registered,
      remaining: r.remaining,
      unitNameAr: r.unit_name_ar,
      responsibleName: r.responsible_name,
      costMinor: r.cost_minor,
    }));
    const permissions = await getPermissionRepository().load();
    return {
      ok: true,
      page: { rows, total: rows.length > 0 ? (data as ListRow[])[0].total_count : 0 },
      // "May they create an activity anywhere?" — the way in. The unit an activity belongs to is chosen in
      // the form, and the database refuses a unit the caller does not hold.
      canCreate: permissions.canAnywhere('activities.create'),
    };
  }
}

let cached: ActivitiesRepository | null = null;

export function getActivitiesRepository(): ActivitiesRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseActivitiesRepository(env) : new UnconfiguredActivitiesRepository();
  return cached;
}

/** Test seam. */
export function setActivitiesRepository(repository: ActivitiesRepository | null): void {
  cached = repository;
}
