/**
 * The guardian's own answers about his children's camps (0353).
 *
 * Two calls, and neither takes an id it does not have to:
 *
 *   * `guardian_camp_consents()` takes no argument at all. It answers with the caller's own children and the camps
 *     they are registered on that have not finished — so there is no member id for this layer to get wrong.
 *   * `guardian_camp_consent_answer(member, activity, answer)` takes the child and the camp because the guardian is
 *     answering about a specific trip. The server proves the child is linked to the caller's own guardian row before
 *     it writes anything; a child of another family and a child that does not exist get the same refusal.
 *
 * The answer is `granted` or `refused` and nothing else — the same two words the camp screen records, written with
 * `recorded_channel = 'guardian_portal'` so the administration can tell an answer the guardian gave from one it took
 * down on paper. This is not the consent system the owner withdrew on 28 December (0189): nothing here publishes a
 * legal text or gates a registration. It is one answer about one trip.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type GuardianConsentAnswer = 'granted' | 'refused';

export interface GuardianCampConsent {
  memberId: string;
  childName: string;
  scoutCode: string;
  activityId: string;
  activityTitle: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  costMinor: number;
  registrationState: string;
  /** `null` means the guardian has not answered yet — which is not the same fact as "said no". */
  answer: GuardianConsentAnswer | null;
  answeredAt: string | null;
  /** True when the administration recorded the answer the guardian gave rather than the guardian giving it here. */
  answeredByStaff: boolean;
}

export type GuardianConsentResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'; messageKey: string };

export interface GuardianConsentsRepository {
  readonly isConfigured: boolean;
  list(): Promise<GuardianConsentResult<GuardianCampConsent[]>>;
  answer(memberId: string, activityId: string, answer: GuardianConsentAnswer): Promise<GuardianConsentResult<GuardianConsentAnswer>>;
}

const failure = <T,>(reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): GuardianConsentResult<T> => ({
  ok: false,
  reason,
  messageKey: `parentConsents.states.${reason}`,
});

type RawRow = Record<string, unknown>;

const toConsent = (row: RawRow): GuardianCampConsent => ({
  memberId: String(row.member_id ?? ''),
  childName: String(row.child_name ?? ''),
  scoutCode: String(row.scout_code ?? ''),
  activityId: String(row.activity_id ?? ''),
  activityTitle: String(row.activity_title ?? ''),
  startsAt: String(row.starts_at ?? ''),
  endsAt: (row.ends_at as string | null) ?? null,
  location: (row.location as string | null) ?? null,
  costMinor: Number(row.cost_minor ?? 0),
  registrationState: String(row.registration_state ?? ''),
  answer: row.answer === 'granted' || row.answer === 'refused' ? row.answer : null,
  answeredAt: (row.answered_at as string | null) ?? null,
  answeredByStaff: row.answered_by_staff === true,
});

export class UnconfiguredGuardianConsentsRepository implements GuardianConsentsRepository {
  readonly isConfigured = false;
  async list() {
    return failure<GuardianCampConsent[]>('not_configured');
  }
  async answer() {
    return failure<GuardianConsentAnswer>('not_configured');
  }
}

export class SupabaseGuardianConsentsRepository implements GuardianConsentsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async list(): Promise<GuardianConsentResult<GuardianCampConsent[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('guardian_camp_consents');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const rows = Array.isArray(data) ? (data as RawRow[]) : [];
    return { ok: true, data: rows.map(toConsent) };
  }

  async answer(memberId: string, activityId: string, answer: GuardianConsentAnswer): Promise<GuardianConsentResult<GuardianConsentAnswer>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('guardian_camp_consent_answer', {
      p_member: memberId,
      p_activity: activityId,
      p_answer: answer,
    });
    if (error) {
      // 42501 is the server saying this child is not linked to this account; 23503 is a child who is not on that camp.
      // Both are refusals a parent can act on, and neither is an outage.
      if (error.code === '42501') return failure('forbidden');
      return failure('error');
    }
    return { ok: true, data: (data as GuardianConsentAnswer) ?? answer };
  }
}

let cached: GuardianConsentsRepository | null = null;

export function getGuardianConsentsRepository(): GuardianConsentsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseGuardianConsentsRepository(env) : new UnconfiguredGuardianConsentsRepository();
  return cached;
}

export function setGuardianConsentsRepository(repository: GuardianConsentsRepository | null): void {
  cached = repository;
}
