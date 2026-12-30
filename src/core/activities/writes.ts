/**
 * Recording an activity.
 *
 * Both writes go through the server: `public.create_activity` and
 * `public.update_activity_draft` (migration 0022) are SECURITY DEFINER functions that check the
 * permission themselves and decide what a valid row is. Nothing here decides whether the person
 * may write — the server does, and its refusal is shown as it came, not softened into a generic
 * "something went wrong".
 *
 * A draft is not a separate table: it is the same row with status 'draft'. That is what lets the
 * form save between steps and reopen the same activity afterwards.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { ActivityStatus } from './index';

export interface ActivityDraftInput {
  kind: string;
  titleAr: string;
  titleEn: string;
  /** ISO instant. */
  startsAt: string;
  /** ISO instant, or empty when the activity has no stated end. */
  endsAt: string;
  location: string;
  capacity: number | null;
  costMinor: number;
  unitId: string | null;
}

export interface UnitOption {
  id: string;
  nameAr: string;
  code: string;
}

export type ActivityWriteFailure = 'not_configured' | 'no_session' | 'not_permitted' | 'invalid' | 'error';

export type ActivityWriteResult =
  | { ok: true; activityId: string; status: ActivityStatus }
  | { ok: false; reason: ActivityWriteFailure; messageKey: string; detail?: string };

export interface ActivityWriter {
  readonly isConfigured: boolean;
  /** Creates the row the first time, then edits that same draft on every later save. */
  save(organizationId: string | null, input: ActivityDraftInput, existingId: string | null): Promise<ActivityWriteResult>;
  /** Units the activity may belong to. An empty list is a real answer, not an error. */
  units(): Promise<UnitOption[]>;
}

const MESSAGE_KEY: Record<ActivityWriteFailure, string> = {
  not_configured: 'activities.form.errors.notConfigured',
  no_session: 'activities.form.errors.noSession',
  not_permitted: 'activities.form.errors.notPermitted',
  invalid: 'activities.form.errors.invalid',
  error: 'activities.form.errors.generic',
};

const fail = (reason: ActivityWriteFailure, detail?: string): ActivityWriteResult => ({
  ok: false,
  reason,
  messageKey: MESSAGE_KEY[reason],
  ...(detail ? { detail } : {}),
});

export class UnconfiguredActivityWriter implements ActivityWriter {
  readonly isConfigured = false;
  async save(): Promise<ActivityWriteResult> {
    return fail('not_configured');
  }
  async units(): Promise<UnitOption[]> {
    return [];
  }
}

interface WriteRow {
  activity_id: string;
  status: ActivityStatus;
}

export class SupabaseActivityWriter implements ActivityWriter {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async save(
    organizationId: string | null,
    input: ActivityDraftInput,
    existingId: string | null,
  ): Promise<ActivityWriteResult> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return fail('no_session');

    let orgId = organizationId;
    if (!orgId) {
      const { data: org, error: orgError } = await db
        .from('organizations')
        .select('id')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (orgError) return fail('error', orgError.message);
      if (!org) return fail('error');
      orgId = org.id;
    }

    // Only the columns the table actually has. The form does not collect an itinerary, a budget
    // or attachments, because there is nowhere to put them yet.
    const payload = {
      kind: input.kind,
      title_ar: input.titleAr,
      title_en: input.titleEn || null,
      starts_at: input.startsAt,
      ends_at: input.endsAt || null,
      location: input.location || null,
      capacity: input.capacity,
      cost_minor: input.costMinor,
      unit_id: input.unitId,
    };

    const { data, error } = existingId
      ? await db.rpc('update_activity_draft', { p_activity: existingId, p_payload: payload })
      : await db.rpc('create_activity', { p_organization: orgId, p_payload: payload });

    if (error) {
      if (error.code === '42501') return fail('not_permitted', error.message);
      if (error.code === '22023') return fail('invalid', error.message);
      return fail('error', error.message);
    }

    const row = (Array.isArray(data) ? data[0] : data) as WriteRow | null;
    if (!row?.activity_id) return fail('error');
    return { ok: true, activityId: row.activity_id, status: row.status };
  }

  async units(): Promise<UnitOption[]> {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return [];
    const { data, error } = await db
      .from('units')
      .select('id, name_ar, code')
      .eq('is_active', true)
      .order('name_ar', { ascending: true });
    if (error || !data) return [];
    return (data as { id: string; name_ar: string; code: string }[]).map((unit) => ({
      id: unit.id,
      nameAr: unit.name_ar,
      code: unit.code,
    }));
  }
}

let cached: ActivityWriter | null = null;

export function getActivityWriter(): ActivityWriter {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseActivityWriter(env) : new UnconfiguredActivityWriter();
  return cached;
}

/** Test and harness seam. */
export function setActivityWriter(writer: ActivityWriter | null): void {
  cached = writer;
}
