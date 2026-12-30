/**
 * Internal messaging (M12).
 *
 * A conversation between two staff accounts, or one message to a unit, a section or the leadership. Everything the
 * screen needs is decided on the server, and this layer carries the answer without re-deciding it:
 *
 *   * `app.messaging_capabilities` says which controls exist for this account, and the screen draws nothing else;
 *   * `app.messaging_unread` is the only unread count — the header total and the row badges come from the same
 *     function, so two numbers on one screen cannot disagree;
 *   * a refusal is a code and its parameters (`app.save_problem`), so the sentence lives in the locales;
 *   * a message is written once. There is no edit and no delete here because there is none in the database.
 *
 * A member and a guardian are not addressable in this version: the server refuses them by name
 * (`recipient_not_staff`) and a trigger refuses to add one to a conversation at all.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type ConversationKind = 'direct' | 'broadcast';
export type AudienceKind = 'unit' | 'section' | 'leadership' | 'guardians';

export interface MessagingCapabilities {
  view: boolean;
  send: boolean;
  broadcast: boolean;
  read: boolean;
}

export interface MessagingSummary {
  unread: number;
  unreadConversations: number;
  conversations: number;
  direct: number;
  broadcast: number;
}

export interface InboxRow {
  conversationId: string;
  kind: ConversationKind;
  subjectAr: string | null;
  audienceKind: AudienceKind | null;
  audienceNameAr: string | null;
  otherName: string | null;
  participantCount: number;
  lastBody: string | null;
  lastAt: string | null;
  lastSenderName: string | null;
  lastIsMine: boolean;
  unread: number;
}

export interface ReadReceipt {
  userId: string;
  name: string;
  readAt: string;
}

export interface ThreadMessage {
  messageId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
  mine: boolean;
  readBy: ReadReceipt[];
}

export interface ThreadParticipant {
  userId: string;
  name: string;
  isMe: boolean;
}

export interface ConversationThread {
  id: string;
  kind: ConversationKind;
  subjectAr: string | null;
  audienceKind: AudienceKind | null;
  audienceNameAr: string | null;
  createdAt: string;
  participants: ThreadParticipant[];
}

export interface Thread {
  conversation: ConversationThread;
  messages: ThreadMessage[];
}

export interface Recipient {
  userId: string;
  fullNameAr: string;
  roleNameAr: string | null;
}

export interface Audience {
  kind: AudienceKind;
  targetId: string | null;
  labelAr: string | null;
  /** The server's answer. The screen draws the allowed ones and never decides this itself. */
  allowed: boolean;
}

/** A refusal as the database writes it: a code, and the values the sentence needs. */
export interface MessagingProblem {
  code: string;
  params: Record<string, string>;
}

export type MessagingFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type MessagingRead<T> =
  | { ok: true; data: T }
  | { ok: false; reason: MessagingFailure; messageKey: string };

export type MessagingWrite =
  | { ok: true; data: { conversationId: string; messageId: string; recipients?: number } }
  | { ok: false; problem: MessagingProblem };

export interface MessagingRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<MessagingRead<MessagingCapabilities>>;
  summary(): Promise<MessagingRead<MessagingSummary>>;
  inbox(): Promise<MessagingRead<InboxRow[]>>;
  thread(conversationId: string): Promise<MessagingRead<Thread>>;
  recipients(): Promise<MessagingRead<Recipient[]>>;
  audiences(): Promise<MessagingRead<Audience[]>>;
  sendDirect(otherUserId: string, body: string): Promise<MessagingWrite>;
  send(conversationId: string, body: string): Promise<MessagingWrite>;
  broadcast(kind: AudienceKind, targetId: string | null, subject: string, body: string): Promise<MessagingWrite>;
  markRead(conversationId: string): Promise<MessagingRead<number>>;
}

/**
 * The reason is snake_case because it is also a database code; the locale key is camelCase like every other key in the
 * product. Mapping it here is what stops a raw `messaging.states.not_configured` reaching a screen as its own heading.
 */
const FAILURE_KEY: Record<MessagingFailure, string> = {
  not_configured: 'notConfigured',
  no_session: 'noSession',
  forbidden: 'forbidden',
  error: 'error',
};

const failure = (reason: MessagingFailure): MessagingRead<never> => ({
  ok: false,
  reason,
  messageKey: `messaging.states.${FAILURE_KEY[reason]}`,
});

const refused = (code: string): MessagingWrite => ({ ok: false, problem: { code, params: {} } });

export class UnconfiguredMessagingRepository implements MessagingRepository {
  readonly isConfigured = false;
  async capabilities() {
    return failure('not_configured');
  }
  async summary() {
    return failure('not_configured');
  }
  async inbox() {
    return failure('not_configured');
  }
  async thread() {
    return failure('not_configured');
  }
  async recipients() {
    return failure('not_configured');
  }
  async audiences() {
    return failure('not_configured');
  }
  async sendDirect() {
    return refused('not_configured');
  }
  async send() {
    return refused('not_configured');
  }
  async broadcast() {
    return refused('not_configured');
  }
  async markRead() {
    return failure('not_configured');
  }
}

interface CapabilityRow {
  capability: string;
  allowed: boolean;
}

interface SummaryBody {
  unread?: number;
  unread_conversations?: number;
  conversations?: number;
  direct?: number;
  broadcast?: number;
}

interface InboxBody {
  conversation_id: string;
  kind: ConversationKind;
  subject_ar: string | null;
  audience_kind: AudienceKind | null;
  audience_name_ar: string | null;
  other_name: string | null;
  participant_count: number;
  last_body: string | null;
  last_at: string | null;
  last_sender_name: string | null;
  last_is_mine: boolean | null;
  unread: number;
}

interface ThreadBody {
  conversation: {
    id: string;
    kind: ConversationKind;
    subject_ar: string | null;
    audience_kind: AudienceKind | null;
    audience_name_ar: string | null;
    created_at: string;
    participants?: { user_id: string; name: string; is_me: boolean }[];
  };
  messages?: {
    message_id: string;
    sender_id: string;
    sender_name: string;
    body: string;
    created_at: string;
    mine: boolean;
    read_by?: { user_id: string; name: string; read_at: string }[];
  }[];
}

export class SupabaseMessagingRepository implements MessagingRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async context() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { db, org: null, signedIn: false };
    const { data: org } = await getOrganizationInFlight(db, data.session.user.id);
    return { db, org, signedIn: true };
  }

  async capabilities(): Promise<MessagingRead<MessagingCapabilities>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');

    const { data, error } = await db.rpc('messaging_capabilities');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    const rows = (data ?? []) as CapabilityRow[];
    const on = (key: string) => rows.some((row) => row.capability === key && row.allowed === true);
    return { ok: true, data: { view: on('view'), send: on('send'), broadcast: on('broadcast'), read: on('read') } };
  }

  async summary(): Promise<MessagingRead<MessagingSummary>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('messaging_summary', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    const body = (data ?? {}) as SummaryBody;
    return {
      ok: true,
      data: {
        unread: Number(body.unread ?? 0),
        unreadConversations: Number(body.unread_conversations ?? 0),
        conversations: Number(body.conversations ?? 0),
        direct: Number(body.direct ?? 0),
        broadcast: Number(body.broadcast ?? 0),
      },
    };
  }

  async inbox(): Promise<MessagingRead<InboxRow[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('messaging_inbox', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as InboxBody[]).map((row) => ({
        conversationId: row.conversation_id,
        kind: row.kind,
        subjectAr: row.subject_ar,
        audienceKind: row.audience_kind,
        audienceNameAr: row.audience_name_ar,
        otherName: row.other_name,
        participantCount: Number(row.participant_count ?? 0),
        lastBody: row.last_body,
        lastAt: row.last_at,
        lastSenderName: row.last_sender_name,
        lastIsMine: row.last_is_mine === true,
        unread: Number(row.unread ?? 0),
      })),
    };
  }

  async thread(conversationId: string): Promise<MessagingRead<Thread>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');

    const { data, error } = await db.rpc('messaging_thread', { p_conversation: conversationId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    const body = (data ?? null) as ThreadBody | null;
    if (!body?.conversation) return failure('error');

    return {
      ok: true,
      data: {
        conversation: {
          id: body.conversation.id,
          kind: body.conversation.kind,
          subjectAr: body.conversation.subject_ar,
          audienceKind: body.conversation.audience_kind,
          audienceNameAr: body.conversation.audience_name_ar,
          createdAt: body.conversation.created_at,
          participants: (body.conversation.participants ?? []).map((row) => ({
            userId: row.user_id,
            name: row.name,
            isMe: row.is_me === true,
          })),
        },
        messages: (body.messages ?? []).map((row) => ({
          messageId: row.message_id,
          senderId: row.sender_id,
          senderName: row.sender_name,
          body: row.body,
          createdAt: row.created_at,
          mine: row.mine === true,
          readBy: (row.read_by ?? []).map((receipt) => ({
            userId: receipt.user_id,
            name: receipt.name,
            readAt: receipt.read_at,
          })),
        })),
      },
    };
  }

  async recipients(): Promise<MessagingRead<Recipient[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('messaging_recipients', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as { user_id: string; full_name_ar: string; role_name_ar: string | null }[]).map((row) => ({
        userId: row.user_id,
        fullNameAr: row.full_name_ar,
        roleNameAr: row.role_name_ar,
      })),
    };
  }

  async audiences(): Promise<MessagingRead<Audience[]>> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');
    if (!org) return failure('not_configured');

    const { data, error } = await db.rpc('messaging_audiences', { p_organization: org.id });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');

    return {
      ok: true,
      data: ((data ?? []) as { kind: AudienceKind; target_id: string | null; label_ar: string | null; allowed: boolean }[])
        .map((row) => ({ kind: row.kind, targetId: row.target_id, labelAr: row.label_ar, allowed: row.allowed === true })),
    };
  }

  async sendDirect(otherUserId: string, body: string): Promise<MessagingWrite> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');
    if (!org) return refused('not_configured');

    const { data, error } = await db.rpc('messaging_start_direct', {
      p_organization: org.id,
      p_other: otherUserId,
      p_body: body,
    });
    if (error) return { ok: false, problem: toProblem(error) };
    return { ok: true, data: readWriteResult(data) };
  }

  async send(conversationId: string, body: string): Promise<MessagingWrite> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');

    const { data, error } = await db.rpc('messaging_send', { p_conversation: conversationId, p_body: body });
    if (error) return { ok: false, problem: toProblem(error) };
    return { ok: true, data: readWriteResult(data) };
  }

  async broadcast(
    kind: AudienceKind,
    targetId: string | null,
    subject: string,
    body: string,
  ): Promise<MessagingWrite> {
    const { db, org, signedIn } = await this.context();
    if (!signedIn) return refused('no_session');
    if (!org) return refused('not_configured');

    const { data, error } = await db.rpc('messaging_broadcast', {
      p_organization: org.id,
      p_kind: kind,
      p_target: targetId,
      p_subject: subject,
      p_body: body,
    });
    if (error) return { ok: false, problem: toProblem(error) };
    return { ok: true, data: readWriteResult(data) };
  }

  async markRead(conversationId: string): Promise<MessagingRead<number>> {
    const { db, signedIn } = await this.context();
    if (!signedIn) return failure('no_session');

    const { data, error } = await db.rpc('messaging_mark_read', { p_conversation: conversationId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: Number(data ?? 0) };
  }
}

function readWriteResult(data: unknown): { conversationId: string; messageId: string; recipients?: number } {
  const body = (data ?? {}) as Record<string, unknown>;
  return {
    conversationId: String(body.conversation_id ?? ''),
    messageId: String(body.message_id ?? ''),
    recipients: body.recipients === undefined ? undefined : Number(body.recipients),
  };
}

/** `message` is the code, `details` is its parameters as JSON: the database refuses, the screen explains. */
function toProblem(error: { message: string; details?: string | null }): MessagingProblem {
  let params: Record<string, string> = {};
  try {
    const parsed = JSON.parse(error.details ?? '{}') as Record<string, string> | null;
    params = parsed ?? {};
  } catch {
    params = {};
  }
  return { code: error.message, params };
}

let cached: MessagingRepository | null = null;

export function getMessagingRepository(): MessagingRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseMessagingRepository(env) : new UnconfiguredMessagingRepository();
  return cached;
}

/** Test and preview seam: replace the repository without touching the environment. */
export function setMessagingRepository(repository: MessagingRepository | null): void {
  cached = repository;
}
