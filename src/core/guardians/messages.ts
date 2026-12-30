/**
 * The messages the organisation wrote to its guardians.
 *
 * `app.guardian_messages()` (0325) takes no argument and answers for the organisation of the caller's own children. A
 * guardian is not a participant of a conversation — that is the decision the whole audience rests on — so this is a
 * read of broadcasts addressed to guardians, not an inbox: there is nothing to reply to, and nothing to mark read.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { MemberPortalRead } from '../member/portal';

export interface GuardianMessage {
  conversationId: string;
  subjectAr: string;
  body: string;
  sentAt: string;
  senderName: string | null;
}

export interface GuardianMessageRepository {
  readonly isConfigured: boolean;
  load(): Promise<MemberPortalRead<GuardianMessage[]>>;
}

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const failure = (reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): MemberPortalRead<never> => ({
  ok: false,
  reason,
  messageKey: `parent.states.${reason}`,
});

export class UnconfiguredGuardianMessageRepository implements GuardianMessageRepository {
  readonly isConfigured = false;
  async load() { return failure('not_configured'); }
}

export class SupabaseGuardianMessageRepository implements GuardianMessageRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async load(): Promise<MemberPortalRead<GuardianMessage[]>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');
    const { data, error } = await db.rpc('guardian_messages');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Row;
    return {
      ok: true,
      data: rows(body.messages).map((row) => ({
        conversationId: text(row.conversation_id),
        subjectAr: text(row.subject_ar),
        body: text(row.body),
        sentAt: text(row.sent_at),
        senderName: row.sender_name ? String(row.sender_name) : null,
      })),
    };
  }
}

let cached: GuardianMessageRepository | null = null;

export function getGuardianMessageRepository(): GuardianMessageRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env)
    ? new SupabaseGuardianMessageRepository(env)
    : new UnconfiguredGuardianMessageRepository();
  return cached;
}

export function setGuardianMessageRepository(repository: GuardianMessageRepository | null): void {
  cached = repository;
}
