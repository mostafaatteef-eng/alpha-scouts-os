/**
 * What each badge asks for, as far as the product is allowed to say it.
 *
 * `app.my_badge_requirements()` (0181) returns the badges of the caller's own stage with their requirement lines —
 * and **no lines at all** for a badge whose text nobody has read yet. `reviewed` is the flag that decides which of the
 * two a badge is; `review` says who read it (`owner_approved`, `extraction_reviewed`) and is carried only so a screen
 * can be honest about the source if it ever needs to be.
 *
 * There is no per-item state, and that is a product fact rather than an omission: a badge is signed off as a whole by
 * a leader, so the lines are a list to read, not a checklist to tick.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { MemberPortalRead } from './portal';

export type RequirementReview = 'owner_approved' | 'extraction_reviewed' | null;

export interface BadgeRequirement {
  code: string;
  nameAr: string;
  earned: boolean;
  /** False means the text is still under review: `items` is empty and the screen says so. */
  reviewed: boolean;
  review: RequirementReview;
  items: string[];
  /**
   * How many of `items` the badge asks for, or null when every item is required. `items.length` is what the guide
   * prints; this is what the badge actually asks for (0247: «اختر خمسة من ثمانية»), and the two are not the same.
   */
  requiredCount: number | null;
}

export interface BadgeRequirementsRepository {
  readonly isConfigured: boolean;
  load(): Promise<MemberPortalRead<BadgeRequirement[]>>;
}

const failure = (reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): MemberPortalRead<never> => ({
  ok: false,
  reason,
  messageKey: `memberPortal.states.${reason}`,
});

export class UnconfiguredBadgeRequirementsRepository implements BadgeRequirementsRepository {
  readonly isConfigured = false;
  async load() { return failure('not_configured'); }
}

export class SupabaseBadgeRequirementsRepository implements BadgeRequirementsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async load(): Promise<MemberPortalRead<BadgeRequirement[]>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');
    const { data, error } = await db.rpc('my_badge_requirements');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as { badges?: unknown };
    const rows = Array.isArray(body.badges) ? (body.badges as Record<string, unknown>[]) : [];
    return {
      ok: true,
      data: rows.map((row) => {
        const review = (row.review as string | null) ?? null;
        return {
          code: String(row.code ?? ''),
          nameAr: String(row.name_ar ?? ''),
          earned: row.earned === true,
          reviewed: row.reviewed === true,
          review: review === 'owner_approved' || review === 'extraction_reviewed' ? review : null,
          items: Array.isArray(row.items) ? (row.items as unknown[]).map((item) => String(item)) : [],
          requiredCount: row.required_count === null || row.required_count === undefined ? null : Number(row.required_count),
        };
      }),
    };
  }
}

let cached: BadgeRequirementsRepository | null = null;

export function getBadgeRequirementsRepository(): BadgeRequirementsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseBadgeRequirementsRepository(env) : new UnconfiguredBadgeRequirementsRepository();
  return cached;
}

export function setBadgeRequirementsRepository(repository: BadgeRequirementsRepository | null): void {
  cached = repository;
}
