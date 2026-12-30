/**
 * Roles and permissions.
 *
 * This is authorization data, not configuration: it is read and written as rows, behind `roles.manage`, and the
 * database — not this layer — decides whether a change is allowed. The three refusals that matter (the last holder
 * of `roles.manage`, the person's own ability, a role people hold) come back as `42501` or `22023` from the server,
 * and this file only turns them into something a person can read.
 *
 * The impact analysis is part of the same object as the role it describes: a screen that shows the role without what
 * changes if you edit it is a screen that invites a mistake.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface RoleRow {
  code: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  sortOrder: number;
  sectionId: string | null;
  sectionNameAr: string | null;
  isSystem: boolean;
  archived: boolean;
  permissionCount: number;
  holderCount: number;
}

export interface RoleHolder {
  id: string;
  name: string | null;
  expiresOn: string | null;
}

export interface RoleImpact {
  code: string;
  nameAr: string;
  isSystem: boolean;
  archived: boolean;
  permissions: number;
  permissionCodes: string[];
  activeAssignments: number;
  totalAssignments: number;
  holders: RoleHolder[];
  raciTasks: number;
  coveringRoles: string[];
  canManageRoles: boolean;
}

export interface PermissionRow {
  code: string;
  module: string;
  description: string | null;
}

export interface Explanation {
  allowed: boolean;
  permission: string;
  decidedBy: string;
  roleGrants: { role: string; scopeType: string; scopeId: string | null; expiresOn: string | null }[];
  overrides: { effect: string; reason: string; expiresAt: string | null }[];
  delegations: { from: string; role: string; endsAt: string | null }[];
}

export type RolesFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type WriteResult =
  | { ok: true; impact?: RoleImpact }
  | { ok: false; reason: 'forbidden' | 'locked' | 'held' | 'error' | 'not_configured'; message: string };

export interface RolesRepository {
  readonly isConfigured: boolean;
  list(): Promise<{ ok: true; roles: RoleRow[] } | { ok: false; reason: RolesFailure; messageKey: string }>;
  permissions(): Promise<{ ok: true; permissions: PermissionRow[] } | { ok: false; reason: RolesFailure; messageKey: string }>;
  impact(code: string): Promise<{ ok: true; impact: RoleImpact } | { ok: false; reason: RolesFailure; messageKey: string }>;
  save(input: SaveRoleInput): Promise<WriteResult>;
  archive(code: string, force: boolean): Promise<WriteResult>;
  explain(userId: string, permission: string): Promise<{ ok: true; explanation: Explanation } | { ok: false; messageKey: string }>;
}

export interface SaveRoleInput {
  code: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  sortOrder: number;
  sectionId: string | null;
  permissionCodes: string[];
}

const NOT_CONFIGURED = { ok: false as const, reason: 'not_configured' as const, messageKey: 'roles.states.notConfigured' };

interface RawRole {
  code: string;
  name_ar: string;
  name_en: string;
  description_ar: string | null;
  description_en: string | null;
  sort_order: number;
  section_id: string | null;
  section_name_ar: string | null;
  is_system: boolean;
  archived: boolean;
  permission_count: number;
  holder_count: number;
}

interface RawImpact {
  code: string;
  name_ar: string;
  is_system: boolean;
  archived: boolean;
  permissions: number;
  permission_codes: string[];
  active_assignments: number;
  total_assignments: number;
  holders: { id: string; name: string | null; expires_on: string | null }[];
  raci_tasks: number;
  covering_roles: string[];
  can_manage_roles: boolean;
}

const toRole = (row: RawRole): RoleRow => ({
  code: row.code,
  nameAr: row.name_ar,
  nameEn: row.name_en,
  descriptionAr: row.description_ar,
  descriptionEn: row.description_en,
  sortOrder: row.sort_order,
  sectionId: row.section_id,
  sectionNameAr: row.section_name_ar,
  isSystem: row.is_system,
  archived: row.archived,
  permissionCount: Number(row.permission_count),
  holderCount: Number(row.holder_count),
});

const toImpact = (raw: RawImpact): RoleImpact => ({
  code: raw.code,
  nameAr: raw.name_ar,
  isSystem: raw.is_system,
  archived: raw.archived,
  permissions: raw.permissions,
  permissionCodes: raw.permission_codes ?? [],
  activeAssignments: raw.active_assignments,
  totalAssignments: raw.total_assignments,
  holders: (raw.holders ?? []).map((h) => ({ id: h.id, name: h.name, expiresOn: h.expires_on })),
  raciTasks: raw.raci_tasks,
  coveringRoles: raw.covering_roles ?? [],
  canManageRoles: raw.can_manage_roles,
});

/** A refusal from the server, in the person's language, without inventing a reason it did not give. */
function writeFailure(error: { code?: string; message?: string }): WriteResult {
  if (error.code === '42501') return { ok: false, reason: 'locked', message: 'roles.errors.locked' };
  if (error.code === '22023') {
    return { ok: false, reason: 'held', message: 'roles.errors.held' };
  }
  return { ok: false, reason: 'error', message: error.message ?? 'roles.errors.error' };
}

export class UnconfiguredRolesRepository implements RolesRepository {
  readonly isConfigured = false;
  async list() {
    return NOT_CONFIGURED;
  }
  async permissions() {
    return NOT_CONFIGURED;
  }
  async impact() {
    return NOT_CONFIGURED;
  }
  async save(): Promise<WriteResult> {
    return { ok: false, reason: 'not_configured', message: 'roles.states.notConfigured' };
  }
  async archive(): Promise<WriteResult> {
    return { ok: false, reason: 'not_configured', message: 'roles.states.notConfigured' };
  }
  async explain() {
    return { ok: false as const, messageKey: 'roles.states.notConfigured' };
  }
}

export class SupabaseRolesRepository implements RolesRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async session() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async list() {
    const { db, signedIn } = await this.session();
    if (!signedIn) return { ok: false as const, reason: 'no_session' as const, messageKey: 'roles.states.noSession' };
    const { data, error } = await db.rpc('list_roles');
    if (error) {
      return {
        ok: false as const,
        reason: error.code === '42501' ? ('forbidden' as const) : ('error' as const),
        messageKey: error.code === '42501' ? 'roles.states.forbidden' : 'roles.states.error',
      };
    }
    return { ok: true as const, roles: ((data ?? []) as RawRole[]).map(toRole) };
  }

  async permissions() {
    const { db, signedIn } = await this.session();
    if (!signedIn) return { ok: false as const, reason: 'no_session' as const, messageKey: 'roles.states.noSession' };
    const { data, error } = await db.rpc('list_permissions');
    if (error) {
      return {
        ok: false as const,
        reason: error.code === '42501' ? ('forbidden' as const) : ('error' as const),
        messageKey: error.code === '42501' ? 'roles.states.forbidden' : 'roles.states.error',
      };
    }
    return { ok: true as const, permissions: (data ?? []) as PermissionRow[] };
  }

  async impact(code: string) {
    const { db, signedIn } = await this.session();
    if (!signedIn) return { ok: false as const, reason: 'no_session' as const, messageKey: 'roles.states.noSession' };
    const { data, error } = await db.rpc('role_impact', { p_role_code: code });
    if (error) {
      return {
        ok: false as const,
        reason: error.code === '42501' ? ('forbidden' as const) : ('error' as const),
        messageKey: error.code === '42501' ? 'roles.states.forbidden' : 'roles.states.error',
      };
    }
    return { ok: true as const, impact: toImpact(data as RawImpact) };
  }

  async save(input: SaveRoleInput): Promise<WriteResult> {
    const { db } = await this.session();
    const { data, error } = await db.rpc('save_role', {
      p_code: input.code,
      p_name_ar: input.nameAr,
      p_name_en: input.nameEn,
      p_description_ar: input.descriptionAr,
      p_description_en: input.descriptionEn,
      p_sort_order: input.sortOrder,
      p_section_id: input.sectionId,
      p_permission_codes: input.permissionCodes,
    });
    if (error) return writeFailure(error);
    return { ok: true, impact: toImpact(data as RawImpact) };
  }

  async archive(code: string, force: boolean): Promise<WriteResult> {
    const { db } = await this.session();
    const { error } = await db.rpc('archive_role', { p_code: code, p_force: force });
    if (error) return writeFailure(error);
    return { ok: true };
  }

  async explain(userId: string, permission: string) {
    const { db } = await this.session();
    const { data, error } = await db.rpc('explain_permission', {
      p_user_id: userId,
      p_permission: permission,
      p_scope: null,
    });
    if (error) return { ok: false as const, messageKey: 'roles.errors.error' };
    const raw = data as {
      allowed: boolean;
      permission: string;
      decided_by: string;
      role_grants: { role: string; scope_type: string; scope_id: string | null; expires_on: string | null }[];
      overrides: { effect: string; reason: string; expires_at: string | null }[];
      delegations: { from: string; role: string; ends_at: string | null }[];
    };
    return {
      ok: true as const,
      explanation: {
        allowed: raw.allowed,
        permission: raw.permission,
        decidedBy: raw.decided_by,
        roleGrants: (raw.role_grants ?? []).map((g) => ({
          role: g.role,
          scopeType: g.scope_type,
          scopeId: g.scope_id,
          expiresOn: g.expires_on,
        })),
        overrides: (raw.overrides ?? []).map((o) => ({ effect: o.effect, reason: o.reason, expiresAt: o.expires_at })),
        delegations: (raw.delegations ?? []).map((d) => ({ from: d.from, role: d.role, endsAt: d.ends_at })),
      },
    };
  }
}

let cached: RolesRepository | null = null;

export function getRolesRepository(): RolesRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseRolesRepository(env) : new UnconfiguredRolesRepository();
  return cached;
}

/** Test seam. */
export function setRolesRepository(repository: RolesRepository | null): void {
  cached = repository;
}
