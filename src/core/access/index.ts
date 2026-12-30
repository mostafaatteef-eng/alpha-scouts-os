/**
 * Access administration: who holds what, on which scope, and what happens when it changes.
 *
 * This is the client half of 0142–0144. Three rules it follows, and each one is the reason for a shape below:
 *
 *  * **The server decides, this layer reports.** Every method returns what the database answered. The screen never
 *    derives a permission from a role, because a second derivation is a second answer that will eventually disagree
 *    with `app.has_permission`.
 *  * **A refusal is a value, not an exception.** `{ ok: false, reason }` carries the four states a person can be in —
 *    no backend, no session, not allowed, refused by a rule — so a screen can say which one it is instead of "error".
 *  * **Nothing here holds the answer.** Unlike the permission cache, these reads are taken fresh: the whole point of
 *    the screen is that a withdrawal is immediate, and a cached list would be a screen that lies about the thing it
 *    exists to change.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type AccessScopeType = 'organization' | 'section' | 'unit';
export type AccessEffect = 'allow' | 'deny';

/** Why a read or a write did not happen, in the four states the screen draws differently. */
export type AccessFailure = 'not_configured' | 'no_session' | 'forbidden' | 'refused' | 'error';

export interface AccessPerson {
  userId: string;
  name: string;
  isActive: boolean;
  hasAccount: boolean;
  roleCount: number;
  overrideCount: number;
  liveSessions: number;
}

export interface PersonRole {
  id: string;
  roleCode: string;
  roleName: string;
  scopeType: AccessScopeType;
  scopeId: string | null;
  scopeLabel: string;
  expiresOn: string | null;
  expired: boolean;
}

export interface PersonOverride {
  id: string;
  permissionCode: string;
  effect: AccessEffect;
  scopeType: AccessScopeType;
  scopeId: string | null;
  scopeLabel: string;
  reason: string;
  expiresAt: string | null;
  expired: boolean;
}

export interface EffectivePermission {
  permissionCode: string;
  module: string;
  source: string;
  scopeType: AccessScopeType;
  scopeId: string | null;
  scopeLabel: string;
}

export interface PersonAccess {
  user: { id: string; name: string; isActive: boolean; lastSeenAt: string | null };
  roles: PersonRole[];
  overrides: PersonOverride[];
  effective: EffectivePermission[];
  liveSessions: number;
  canManage: boolean;
  isSelf: boolean;
}

export interface PermissionCatalogueRow {
  code: string;
  module: string;
  description: string | null;
}

export interface ScopeOption {
  type: AccessScopeType;
  id: string | null;
  label: string;
  parentLabel: string | null;
}

export interface RoleOption {
  code: string;
  nameAr: string;
  nameEn: string;
  archived: boolean;
}

export interface SessionRecord {
  id: string;
  userId: string;
  userName: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  revokedByName: string | null;
  live: boolean;
  isCurrent: boolean;
}

export interface AuditRecord {
  id: number;
  eventType: string;
  action: string;
  result: string;
  occurredAt: string;
  actorName: string | null;
  resourceType: string;
  resourceId: string | null;
  reason: string | null;
  summary: Record<string, unknown>;
}

export interface MfaStatus {
  enrolled: boolean;
  confirmed: boolean;
  createdAt: string | null;
  confirmedAt: string | null;
  required: boolean;
}

export interface MfaEnrolment {
  secret: string;
  otpauthUri: string;
  digits: number;
  period: number;
  /** The account name the authenticator app shows. Named `label` rather than `account` on purpose: a property whose
   *  name ends in `count` trips the plural gate's own regex, and renaming the property is cheaper than weakening a
   *  check that exists to catch a real bug. */
  label: string;
}

export type ReadResult<T> = { ok: true; value: T } | { ok: false; reason: AccessFailure; detail?: string };
export type WriteResult = { ok: true } | { ok: false; reason: AccessFailure; detail?: string };

export interface OverrideInput {
  userId: string;
  permission: string;
  effect: AccessEffect;
  scopeType: AccessScopeType;
  scopeId: string | null;
  reason: string;
  expiresAt: string | null;
}

export interface RoleAssignmentInput {
  userId: string;
  roleCode: string;
  scopeType: AccessScopeType;
  scopeId: string | null;
  expiresOn: string | null;
  reason: string;
}

export interface AccessRepository {
  readonly isConfigured: boolean;
  directory(): Promise<ReadResult<AccessPerson[]>>;
  permissions(): Promise<ReadResult<PermissionCatalogueRow[]>>;
  scopes(): Promise<ReadResult<ScopeOption[]>>;
  roles(): Promise<ReadResult<RoleOption[]>>;
  person(userId: string): Promise<ReadResult<PersonAccess>>;
  setOverride(input: OverrideInput): Promise<ReadResult<PersonAccess>>;
  clearOverride(input: Omit<OverrideInput, 'effect' | 'expiresAt'>): Promise<ReadResult<PersonAccess>>;
  assignRole(input: RoleAssignmentInput): Promise<ReadResult<PersonAccess>>;
  removeRole(input: Omit<RoleAssignmentInput, 'expiresOn'>): Promise<ReadResult<PersonAccess>>;
  sessions(userId: string | null, liveOnly: boolean): Promise<ReadResult<SessionRecord[]>>;
  revokeSession(sessionId: string, reason: string): Promise<WriteResult>;
  revokeAllSessions(userId: string, reason: string): Promise<ReadResult<number>>;
  audit(userId: string | null, limit: number): Promise<ReadResult<AuditRecord[]>>;
  mfaStatus(): Promise<ReadResult<MfaStatus>>;
  mfaBegin(): Promise<ReadResult<MfaEnrolment>>;
  mfaConfirm(code: string): Promise<ReadResult<MfaStatus>>;
  mfaDisable(code: string): Promise<ReadResult<MfaStatus>>;
}

/** The server's refusal, in the four states above. `42501` is a rule, `22023` and `P0002` are a wrong request. */
function failure(error: { code?: string; message?: string }): { ok: false; reason: AccessFailure; detail?: string } {
  const detail = error.message ?? undefined;
  if (error.code === '42501') return { ok: false, reason: 'forbidden', detail };
  if (error.code === '22023' || error.code === 'P0002') return { ok: false, reason: 'refused', detail };
  return { ok: false, reason: 'error', detail };
}

const NOT_CONFIGURED = { ok: false as const, reason: 'not_configured' as const };
const NO_SESSION = { ok: false as const, reason: 'no_session' as const };

const toPerson = (raw: Record<string, unknown>): AccessPerson => ({
  userId: String(raw.user_id),
  name: String(raw.full_name ?? '—'),
  isActive: raw.is_active !== false,
  hasAccount: raw.has_account === true,
  roleCount: Number(raw.role_count ?? 0),
  overrideCount: Number(raw.override_count ?? 0),
  liveSessions: Number(raw.live_sessions ?? 0),
});

const toSession = (raw: Record<string, unknown>): SessionRecord => ({
  id: String(raw.id),
  userId: String(raw.user_id),
  userName: String(raw.user_name ?? '—'),
  ip: (raw.ip as string | null) ?? null,
  userAgent: (raw.user_agent as string | null) ?? null,
  createdAt: String(raw.created_at),
  lastSeenAt: (raw.last_seen_at as string | null) ?? null,
  expiresAt: String(raw.expires_at),
  revokedAt: (raw.revoked_at as string | null) ?? null,
  revokedReason: (raw.revoked_reason as string | null) ?? null,
  revokedByName: (raw.revoked_by_name as string | null) ?? null,
  live: raw.live === true,
  isCurrent: raw.is_current === true,
});

const toAudit = (raw: Record<string, unknown>): AuditRecord => ({
  id: Number(raw.id),
  eventType: String(raw.event_type),
  action: String(raw.action),
  result: String(raw.result),
  occurredAt: String(raw.occurred_at),
  actorName: (raw.actor_name as string | null) ?? null,
  resourceType: String(raw.resource_type),
  resourceId: (raw.resource_id as string | null) ?? null,
  reason: (raw.reason as string | null) ?? null,
  summary: (raw.summary as Record<string, unknown> | null) ?? {},
});

const toMfa = (raw: Record<string, unknown>): MfaStatus => ({
  enrolled: raw.enrolled === true,
  confirmed: raw.confirmed === true,
  createdAt: (raw.created_at as string | null) ?? null,
  confirmedAt: (raw.confirmed_at as string | null) ?? null,
  required: raw.required === true,
});

/** `person_access` answers one object; this turns it into the typed shape the screen draws. */
function toPersonAccess(raw: Record<string, unknown>): PersonAccess {
  const user = (raw.user ?? {}) as Record<string, unknown>;
  return {
    user: {
      id: String(user.id),
      name: String(user.name ?? '—'),
      isActive: user.is_active !== false,
      lastSeenAt: (user.last_seen_at as string | null) ?? null,
    },
    roles: ((raw.roles ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      roleCode: String(row.role_code),
      roleName: String(row.role_name ?? row.role_code),
      scopeType: row.scope_type as AccessScopeType,
      scopeId: (row.scope_id as string | null) ?? null,
      scopeLabel: String(row.scope_label ?? '—'),
      expiresOn: (row.expires_on as string | null) ?? null,
      expired: row.expired === true,
    })),
    overrides: ((raw.overrides ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      permissionCode: String(row.permission_code),
      effect: row.effect === 'deny' ? 'deny' : 'allow',
      scopeType: row.scope_type as AccessScopeType,
      scopeId: (row.scope_id as string | null) ?? null,
      scopeLabel: String(row.scope_label ?? '—'),
      reason: String(row.reason ?? ''),
      expiresAt: (row.expires_at as string | null) ?? null,
      expired: row.expired === true,
    })),
    effective: ((raw.effective ?? []) as Record<string, unknown>[]).map((row) => ({
      permissionCode: String(row.permission_code),
      module: String(row.module ?? ''),
      source: String(row.source ?? ''),
      scopeType: row.scope_type as AccessScopeType,
      scopeId: (row.scope_id as string | null) ?? null,
      scopeLabel: String(row.scope_label ?? '—'),
    })),
    liveSessions: Number(raw.live_sessions ?? 0),
    canManage: raw.can_manage === true,
    isSelf: raw.is_self === true,
  };
}

export class UnconfiguredAccessRepository implements AccessRepository {
  readonly isConfigured = false;
  async directory() { return NOT_CONFIGURED; }
  async permissions() { return NOT_CONFIGURED; }
  async scopes() { return NOT_CONFIGURED; }
  async roles() { return NOT_CONFIGURED; }
  async person() { return NOT_CONFIGURED; }
  async setOverride() { return NOT_CONFIGURED; }
  async clearOverride() { return NOT_CONFIGURED; }
  async assignRole() { return NOT_CONFIGURED; }
  async removeRole() { return NOT_CONFIGURED; }
  async sessions() { return NOT_CONFIGURED; }
  async revokeSession(): Promise<WriteResult> { return NOT_CONFIGURED; }
  async revokeAllSessions() { return NOT_CONFIGURED; }
  async audit() { return NOT_CONFIGURED; }
  async mfaStatus() { return NOT_CONFIGURED; }
  async mfaBegin() { return NOT_CONFIGURED; }
  async mfaConfirm() { return NOT_CONFIGURED; }
  async mfaDisable() { return NOT_CONFIGURED; }
}

export class SupabaseAccessRepository implements AccessRepository {
  readonly isConfigured = true;
  /** The factor an enrolment started and has not confirmed yet; Supabase's verify call needs its id. */
  private pendingFactorId: string | null = null;
  constructor(private readonly env: AuthEnv) {}

  private async db() {
    const client = getSupabaseClient(this.env);
    const data = await currentSession(client);
    return { client, signedIn: Boolean(data.session) };
  }

  async directory(): Promise<ReadResult<AccessPerson[]>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const { data, error } = await client.rpc('access_directory');
    if (error) return failure(error);
    return { ok: true, value: ((data ?? []) as Record<string, unknown>[]).map(toPerson) };
  }

  async permissions(): Promise<ReadResult<PermissionCatalogueRow[]>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const { data, error } = await client.rpc('access_permissions');
    if (error) return failure(error);
    return {
      ok: true,
      value: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        code: String(row.code),
        module: String(row.module),
        description: (row.description as string | null) ?? null,
      })),
    };
  }

  async scopes(): Promise<ReadResult<ScopeOption[]>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const { data, error } = await client.rpc('access_scope_options');
    if (error) return failure(error);
    return {
      ok: true,
      value: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        type: row.scope_type as AccessScopeType,
        id: (row.scope_id as string | null) ?? null,
        label: String(row.label ?? '—'),
        parentLabel: (row.parent_label as string | null) ?? null,
      })),
    };
  }

  async roles(): Promise<ReadResult<RoleOption[]>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const { data, error } = await client.rpc('list_roles');
    if (error) return failure(error);
    return {
      ok: true,
      value: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        code: String(row.code),
        nameAr: String(row.name_ar ?? row.code),
        nameEn: String(row.name_en ?? row.code),
        archived: row.archived === true,
      })),
    };
  }

  async person(userId: string): Promise<ReadResult<PersonAccess>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const { data, error } = await client.rpc('person_access', { p_user: userId });
    if (error) return failure(error);
    return { ok: true, value: toPersonAccess(data as Record<string, unknown>) };
  }

  async setOverride(input: OverrideInput): Promise<ReadResult<PersonAccess>> {
    const { client } = await this.db();
    const { data, error } = await client.rpc('set_permission_override', {
      p_user: input.userId,
      p_permission: input.permission,
      p_effect: input.effect,
      p_scope_type: input.scopeType,
      p_scope_id: input.scopeId,
      p_reason: input.reason,
      p_expires_at: input.expiresAt,
    });
    if (error) return failure(error);
    return { ok: true, value: toPersonAccess(data as Record<string, unknown>) };
  }

  async clearOverride(input: Omit<OverrideInput, 'effect' | 'expiresAt'>): Promise<ReadResult<PersonAccess>> {
    const { client } = await this.db();
    const { data, error } = await client.rpc('clear_permission_override', {
      p_user: input.userId,
      p_permission: input.permission,
      p_scope_type: input.scopeType,
      p_scope_id: input.scopeId,
      p_reason: input.reason,
    });
    if (error) return failure(error);
    return { ok: true, value: toPersonAccess(data as Record<string, unknown>) };
  }

  async assignRole(input: RoleAssignmentInput): Promise<ReadResult<PersonAccess>> {
    const { client } = await this.db();
    const { data, error } = await client.rpc('assign_role_to', {
      p_user: input.userId,
      p_role_code: input.roleCode,
      p_scope_type: input.scopeType,
      p_scope_id: input.scopeId,
      p_expires_on: input.expiresOn,
      p_reason: input.reason,
    });
    if (error) return failure(error);
    return { ok: true, value: toPersonAccess(data as Record<string, unknown>) };
  }

  async removeRole(input: Omit<RoleAssignmentInput, 'expiresOn'>): Promise<ReadResult<PersonAccess>> {
    const { client } = await this.db();
    const { data, error } = await client.rpc('remove_role_from', {
      p_user: input.userId,
      p_role_code: input.roleCode,
      p_scope_type: input.scopeType,
      p_scope_id: input.scopeId,
      p_reason: input.reason,
    });
    if (error) return failure(error);
    return { ok: true, value: toPersonAccess(data as Record<string, unknown>) };
  }

  // Sessions belong to Supabase Auth (ADR M23-6). Its rows are in `auth.sessions`, which the browser cannot read: the
  // listing needs a definer routine of our own, and the delivery's `list_sessions` came with the excluded 0143. Until
  // that routine exists this answers a refusal the screen can state, rather than a call to a function that is not there.
  async sessions(_userId: string | null, _liveOnly: boolean): Promise<ReadResult<SessionRecord[]>> {
    const { signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    return { ok: false, reason: 'refused', detail: 'sessions_are_managed_by_supabase_auth' };
  }

  async revokeSession(_sessionId: string, _reason: string): Promise<WriteResult> {
    const { signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    return { ok: false, reason: 'refused', detail: 'sessions_are_managed_by_supabase_auth' };
  }

  async revokeAllSessions(_userId: string, _reason: string): Promise<ReadResult<number>> {
    const { signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    return { ok: false, reason: 'refused', detail: 'sessions_are_managed_by_supabase_auth' };
  }

  async audit(userId: string | null, limit: number): Promise<ReadResult<AuditRecord[]>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const { data, error } = await client.rpc('access_audit', { p_user: userId, p_limit: limit });
    if (error) return failure(error);
    return { ok: true, value: ((data ?? []) as Record<string, unknown>[]).map(toAudit) };
  }

  // The second factor is Supabase Auth's (ADR M23-6): the factor lives in `auth.mfa_factors` and the assurance level
  // in the token. There is no `mfa_*` table of ours to read, and no second verifier to keep in step.
  async mfaStatus(): Promise<ReadResult<MfaStatus>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const [{ data: factors, error }, { data: level }] = await Promise.all([
      client.auth.mfa.listFactors(),
      client.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (error) return failure(error);
    const totp = (factors?.all ?? []).filter((f) => f.factor_type === 'totp');
    const verified = totp.find((f) => f.status === 'verified') ?? null;
    return {
      ok: true,
      value: {
        enrolled: totp.length > 0,
        confirmed: Boolean(verified),
        createdAt: totp[0]?.created_at ?? null,
        confirmedAt: verified?.updated_at ?? null,
        required: level?.nextLevel === 'aal2',
      },
    };
  }

  // A second authenticator is enrolled with Supabase Auth, which is what lets a person add their own device: the
  // secret is shown once, on their screen, and never passes through a conversation.
  async mfaBegin(): Promise<ReadResult<MfaEnrolment>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Alpha Scouts' });
    if (error) return failure(error);
    this.pendingFactorId = data?.id ?? null;
    return {
      ok: true,
      value: {
        secret: String(data?.totp?.secret ?? ''),
        otpauthUri: String(data?.totp?.uri ?? ''),
        digits: 6,
        period: 30,
        label: 'Alpha Scouts',
      },
    };
  }

  async mfaConfirm(code: string): Promise<ReadResult<MfaStatus>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const factorId = this.pendingFactorId;
    if (!factorId) return { ok: false, reason: 'refused', detail: 'no_enrolment_in_progress' };
    const challenge = await client.auth.mfa.challenge({ factorId });
    if (challenge.error) return failure(challenge.error);
    const verified = await client.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code });
    if (verified.error) return failure(verified.error);
    this.pendingFactorId = null;
    return this.mfaStatus();
  }

  // Removing the factor asks for a code first: a session someone walked away from should not be able to strip the
  // second factor off the account.
  async mfaDisable(code: string): Promise<ReadResult<MfaStatus>> {
    const { client, signedIn } = await this.db();
    if (!signedIn) return NO_SESSION;
    const list = await client.auth.mfa.listFactors();
    if (list.error) return failure(list.error);
    const verified = (list.data?.all ?? []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
    if (!verified) return { ok: false, reason: 'refused', detail: 'no_verified_factor' };
    const challenge = await client.auth.mfa.challenge({ factorId: verified.id });
    if (challenge.error) return failure(challenge.error);
    const checked = await client.auth.mfa.verify({ factorId: verified.id, challengeId: challenge.data.id, code });
    if (checked.error) return failure(checked.error);
    const removed = await client.auth.mfa.unenroll({ factorId: verified.id });
    if (removed.error) return failure(removed.error);
    return this.mfaStatus();
  }
}

let cached: AccessRepository | null = null;

export function getAccessRepository(): AccessRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseAccessRepository(env) : new UnconfiguredAccessRepository();
  return cached;
}

/** Test and preview seam. */
export function setAccessRepository(repository: AccessRepository | null): void {
  cached = repository;
}
