import { z } from 'zod';
import { currentSession } from '../supabase/session';
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv } from '../auth/env';

const count = z.number().int().nonnegative();
const rate = z.number().int().min(0).max(100).nullable();
const weeklyAttendanceSchema = z.object({
  weekStart: z.string(),
  stageId: z.string(),
  stageNameAr: z.string(),
  stageNameEn: z.string(),
  unitId: z.string(),
  unitNameAr: z.string(),
  unitNameEn: z.string(),
  eligibleCount: count,
  attendedCount: count,
  presentCount: count,
  lateCount: count,
  absentCount: count,
  excusedCount: count,
  unrecordedCount: count,
  ratePercent: rate,
}).refine(row => row.attendedCount === row.presentCount + row.lateCount &&
  row.eligibleCount === row.presentCount + row.lateCount + row.absentCount + row.excusedCount + row.unrecordedCount &&
  (row.eligibleCount === 0 ? row.ratePercent === null : row.ratePercent === Math.round(100 * row.attendedCount / row.eligibleCount)));

const attendanceSchema = z.object({
  periodWeeks: z.literal(12),
  meetingsCount: count,
  membersTracked: count,
  eligibleCount: count,
  attendedCount: count,
  presentCount: count,
  lateCount: count,
  absentCount: count,
  excusedCount: count,
  unrecordedCount: count,
  ratePercent: rate,
  weekly: z.array(weeklyAttendanceSchema).max(2000),
}).refine(row => row.attendedCount === row.presentCount + row.lateCount &&
  row.eligibleCount === row.presentCount + row.lateCount + row.absentCount + row.excusedCount + row.unrecordedCount &&
  (row.eligibleCount === 0 ? row.ratePercent === null : row.ratePercent === Math.round(100 * row.attendedCount / row.eligibleCount)));

const emptyAttendance = {
  periodWeeks: 12 as const, meetingsCount: 0, membersTracked: 0, eligibleCount: 0, attendedCount: 0,
  presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0, unrecordedCount: 0,
  ratePercent: null, weekly: [],
};
const emptyActivityTotals = { registered: 0, registeredWithCapacity: 0, capacity: 0, capacityActivities: 0 };
const emptyTasks = { open: 0, overdue: 0, totalVisible: 0 };

const summarySchema = z.object({
  memberTotal: count,
  activeTotal: count,
  // Absent on an older server, and then the counts mean what they always meant.
  membersReadable: z.boolean().optional(),
  stages: z.array(z.object({ id: z.string(), nameAr: z.string(), nameEn: z.string(), count })),
  upcomingTotal: count,
  upcoming: z.array(z.object({
    activityId: z.string(), titleAr: z.string(), titleEn: z.string().nullable(),
    status: z.enum(['approved','open','closed']), startsAt: z.string(),
    capacity: count.nullable(), registered: count,
  })).max(5),
  draftTotal: count,
  activityTotals: z.object({ registered: count, registeredWithCapacity: count, capacity: count, capacityActivities: count }).optional(),
  attendance: attendanceSchema.optional(),
  tasks: z.object({ open: count, overdue: count, totalVisible: count }).refine(row => row.overdue <= row.open && row.open <= row.totalVisible).optional(),
}).transform(s => ({
  ...s,
  membersReadable: s.membersReadable ?? true,
  analyticsAvailable: Boolean(s.activityTotals && s.attendance && s.tasks),
  activityTotals: s.activityTotals ?? emptyActivityTotals,
  attendance: s.attendance ?? emptyAttendance,
  tasks: s.tasks ?? emptyTasks,
})).refine(s => s.activeTotal <= s.memberTotal &&
  s.stages.reduce((n, stage) => n + stage.count, 0) === s.activeTotal &&
  s.upcoming.length === Math.min(s.upcomingTotal, 5) &&
  (!s.analyticsAvailable || (
    s.activityTotals.registered >= s.upcoming.reduce((n, activity) => n + activity.registered, 0) &&
    s.activityTotals.registeredWithCapacity <= s.activityTotals.registered &&
    s.activityTotals.registeredWithCapacity >= s.upcoming.filter(activity => activity.capacity !== null).reduce((n, activity) => n + activity.registered, 0) &&
    s.activityTotals.capacityActivities <= s.upcomingTotal
  )));

export type DashboardSummary = z.infer<typeof summarySchema>;
export const parseDashboardSummary = (value: unknown) => summarySchema.safeParse(value);
type Result = { ok: true; data: DashboardSummary } | { ok: false; reason: 'not_configured' | 'no_session' | 'error' };

/** A development harness can answer in place of the server; production never sets this source. */
let summarySource: (() => Promise<Result>) | null = null;
export function setDashboardSummarySource(source: (() => Promise<Result>) | null): void {
  summarySource = source;
}
export const isSampleSummary = (): boolean => summarySource !== null;

export async function getDashboardSummary(): Promise<Result> {
  if (summarySource) return summarySource();
  try {
    const env = readAuthEnv();
    if (!isAuthConfigured(env)) return { ok: false, reason: 'not_configured' };
    const db = getSupabaseClient(env);
    const session = await currentSession(db);
    const sessionError = session.session ? null : new Error('no session');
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
