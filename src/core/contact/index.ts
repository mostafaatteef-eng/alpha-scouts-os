/**
 * Contact requests: the browser side of 0280.
 *
 * Two callers, two shapes. The landing page writes through `submit`, which needs no session because the visitor has none;
 * the staff screen reads `board` and writes `markHandled`, and both of those refuse without a staff capability in the
 * database, not here. Nothing in this module decides who may do what.
 *
 * Every read carries a deadline and never throws: a screen that waits forever tells the reader their data is still
 * coming, and the last two times that happened it was a repository method that rejected instead of answering.
 */
import { classifyFailure, type FailureKind } from '../errors';
import { currentSession } from '../supabase/session';
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface ContactRequest {
  id: string;
  name: string;
  /** The address the sender gave, when the form was given one (0374). */
  contactEmail: string | null;
  /** The number the sender gave, when the form was given one (0374). */
  contactPhone: string | null;
  message: string;
  locale: string;
  createdAt: string;
  handledAt: string | null;
}

export interface ContactBoard { open: number; requests: ContactRequest[] }

export type ContactRead<T> = { ok: true; data: T } | { ok: false; reason: FailureKind; messageKey: string };

export interface ContactDraft { name: string; email: string; phone: string; message: string; locale: 'ar' | 'en'; website?: string }

export interface ContactRepository {
  readonly isConfigured: boolean;
  submit(draft: ContactDraft): Promise<ContactRead<'recorded' | 'rate_limited'>>;
  board(includeHandled?: boolean): Promise<ContactRead<ContactBoard>>;
  markHandled(id: string): Promise<ContactRead<boolean>>;
}

const failure = <T>(reason: FailureKind): ContactRead<T> => ({
  ok: false,
  reason,
  messageKey: `contact.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

export function toContactRequests(raw: unknown): ContactRequest[] {
  const rows = Array.isArray(raw) ? raw : [];
  return rows.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    return {
      id: str(r.id),
      name: str(r.name),
      contactEmail: r.contactEmail ? str(r.contactEmail) : null,
      contactPhone: r.contactPhone ? str(r.contactPhone) : null,
      message: str(r.message),
      locale: str(r.locale) || 'ar',
      createdAt: str(r.createdAt),
      handledAt: (r.handledAt as string | null) ?? null,
    };
  });
}

export class UnconfiguredContactRepository implements ContactRepository {
  readonly isConfigured = false;
  async submit() { return failure<'recorded' | 'rate_limited'>('not_configured'); }
  async board() { return failure<ContactBoard>('not_configured'); }
  async markHandled() { return failure<boolean>('not_configured'); }
}

export class SupabaseContactRepository implements ContactRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async submit(draft: ContactDraft): Promise<ContactRead<'recorded' | 'rate_limited'>> {
    try {
      const db = getSupabaseClient(this.env);
      // The honeypot travels with the payload; the function reads it and answers like a success without writing.
      const { data, error } = await db.rpc('submit_contact_request', {
        p_organization: null,
        p_payload: {
          name: draft.name,
          contact_email: draft.email.trim() === '' ? null : draft.email.trim(),
          contact_phone: draft.phone.trim() === '' ? null : draft.phone.trim(),
          message: draft.message,
          locale: draft.locale,
          website: draft.website ?? '',
        },
      });
      if (error) return failure(classifyFailure(error));
      const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
      const status = str(row?.status);
      return { ok: true, data: status === 'rate_limited' ? 'rate_limited' : 'recorded' };
    } catch {
      return failure('unknown');
    }
  }

  async board(includeHandled = false): Promise<ContactRead<ContactBoard>> {
    try {
      const db = getSupabaseClient(this.env);
      const session = await currentSession(db);
      if (!session.session) return failure('no_session');
      const { data, error } = await db.rpc('contact_requests_board', { p_include_handled: includeHandled });
      if (error) return failure(classifyFailure(error));
      const body = (data ?? {}) as Record<string, unknown>;
      return { ok: true, data: { open: Number(body.open ?? 0), requests: toContactRequests(body.requests) } };
    } catch {
      return failure('unknown');
    }
  }

  async markHandled(id: string): Promise<ContactRead<boolean>> {
    try {
      const db = getSupabaseClient(this.env);
      const session = await currentSession(db);
      if (!session.session) return failure('no_session');
      const { data, error } = await db.rpc('mark_contact_request_handled', { p_id: id });
      if (error) return failure(classifyFailure(error));
      return { ok: true, data: Boolean((data as Record<string, unknown> | null)?.handledAt) };
    } catch {
      return failure('unknown');
    }
  }
}

let cached: ContactRepository | null = null;

export function getContactRepository(): ContactRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseContactRepository(env) : new UnconfiguredContactRepository();
  return cached;
}

export function setContactRepository(repository: ContactRepository | null): void {
  cached = repository;
}
