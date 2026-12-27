import { z } from 'zod';
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv } from '../auth/env';

const count = z.number().int().nonnegative();
const summarySchema = z.object({
  memberTotal: count,
  activeTotal: count,
  stages: z.array(z.object({ id: z.string(), nameAr: z.string(), nameEn: z.string(), count })),
  upcomingTotal: count,
  upcoming: z.array(z.object({
    activityId: z.string(), titleAr: z.string(), titleEn: z.string().nullable(),
    status: z.enum(['approved','open','closed']), startsAt: z.string(),
    capacity: count.nullable(), registered: count,
  })).max(5),
  draftTotal: count,
}).refine(s => s.activeTotal <= s.memberTotal &&
  s.stages.reduce((n, stage) => n + stage.count, 0) === s.activeTotal &&
  s.upcoming.length === Math.min(s.upcomingTotal, 5));

export type DashboardSummary = z.infer<typeof summarySchema>;
export const parseDashboardSummary = (value: unknown) => summarySchema.safeParse(value);
type Result = { ok: true; data: DashboardSummary } | { ok: false; reason: 'not_configured' | 'no_session' | 'error' };

/**
 * A harness can answer in place of the server.
 *
 * The dashboard is the one screen whose data arrives through a single function rather than a repository, so a review
 * build had no way to show it with numbers and reported "not connected" instead. This is the same seam the other
 * repositories already expose, and it is set only by a development harness.
 */
let summarySource: (() => Promise<Result>) | null = null;

export function setDashboardSummarySource(source: (() => Promise<Result>) | null): void {
  summarySource = source;
}

/** True while a harness is answering: the screen must say the numbers are not the server's. */
export const isSampleSummary = (): boolean => summarySource !== null;

export async function getDashboardSummary(): Promise<Result> {
  if (summarySource) return summarySource();
  try {
    const env = readAuthEnv();
    if (!isAuthConfigured(env)) return { ok: false, reason: 'not_configured' };
    const db = getSupabaseClient(env);
    const { data: session, error: sessionError } = await db.auth.getSession();
    if (sessionError) return { ok: false, reason: 'error' };
    if (!session.session) return { ok: false, reason: 'no_session' };
    const { data: org, error: orgError } = await getOrganizationInFlight(db, session.session.user.id);
    if (orgError || !org) return { ok: false, reason: 'error' };
    const { data, error } = await db.rpc('dashboard_summary', { p_organization: org.id });
    if (error) return { ok: false, reason: 'error' };
    const parsed = parseDashboardSummary(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
