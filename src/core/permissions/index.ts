/**
 * What the signed-in caller may do, and where.
 *
 * A permission is not a boolean. `organization.assign` held on one unit and the same permission held on
 * the organisation are different powers, and a flat list of codes cannot tell them apart — which is how a
 * unit leader and a group scout leader ended up looking identical on screen.
 *
 * Two ways to ask, and the difference matters:
 *   - `can(code, { type, id })` — the real question, about one node. Use it before acting on that node.
 *   - `canAnywhere(code)` — "do they hold this at all?" Only for showing or hiding a screen, an empty
 *     state or a way in. It is deliberately not called `can(code)`: a check with no scope that silently
 *     means "any scope" is how the appointment hole was opened in the first place.
 *
 * This layer is a cache of the database's answer, never a second opinion. The database still refuses
 * what it refuses; the client only avoids offering what it knows will be refused.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type ScopeType = 'organization' | 'section' | 'unit' | 'activity';

export interface PermissionScope {
  type: ScopeType;
  /** Null only for an organisation-wide grant, where the organisation is the scope itself. */
  id: string | null;
}

export interface PermissionGrant extends PermissionScope {
  code: string;
  source: string;
}

export interface PermissionSet {
  /** Every grant the caller holds, as the database reported it. */
  readonly grants: PermissionGrant[];
  /** The real check: does this permission apply to this node? */
  can(code: string, scope?: PermissionScope): boolean;
  /** "Held anywhere" — for affordances, not for decisions. */
  canAnywhere(code: string): boolean;
  /** The scopes a permission applies to, narrowest first. Empty when it is not held. */
  scopeFor(code: string): PermissionScope[];
}

const ORG_WIDE: ScopeType = 'organization';

function toSet(rows: PermissionGrant[]): PermissionSet {
  const byCode = new Map<string, PermissionGrant[]>();
  for (const row of rows) {
    const list = byCode.get(row.code) ?? [];
    list.push(row);
    byCode.set(row.code, list);
  }

  const can = (code: string, scope?: PermissionScope): boolean => {
    const grants = byCode.get(code);
    if (!grants?.length) return false;
    // No scope given means "anywhere" only through canAnywhere; here an absent scope is a caller that
    // has not said where, and answering "yes" would be the flat check wearing a scope's clothes.
    if (!scope) return false;
    return grants.some((grant) => {
      if (grant.type === ORG_WIDE) return true; // an organisation grant covers every node inside it
      return grant.type === scope.type && grant.id === scope.id;
    });
  };

  const canAnywhere = (code: string): boolean => (byCode.get(code)?.length ?? 0) > 0;

  const scopeFor = (code: string): PermissionScope[] => {
    const grants = byCode.get(code) ?? [];
    const ordered = [...grants].sort((a, b) => {
      const rank = (t: ScopeType) => (t === ORG_WIDE ? 0 : t === 'section' ? 1 : t === 'unit' ? 2 : 3);
      return rank(a.type) - rank(b.type);
    });
    return ordered.map(({ type, id }) => ({ type, id }));
  };

  return { grants: rows, can, canAnywhere, scopeFor };
}

export const EMPTY_PERMISSIONS: PermissionSet = toSet([]);

export interface PermissionRepository {
  readonly isConfigured: boolean;
  load(): Promise<PermissionSet>;
  /** Drops the cached answer, for a sign-out or a role change. */
  reset(): void;
}

interface ScopeRow {
  permission_code: string;
  scope_type: string;
  scope_id: string | null;
  source: string;
}

export class SupabasePermissionRepository implements PermissionRepository {
  readonly isConfigured = true;
  private cached: Promise<PermissionSet> | null = null;

  constructor(private readonly env: AuthEnv) {}

  load(): Promise<PermissionSet> {
    // Cached per session, not per call: every screen asks, and the answer only changes when the
    // appointment or the role does.
    this.cached ??= this.fetch();
    return this.cached;
  }

  reset(): void {
    this.cached = null;
  }

  private async fetch(): Promise<PermissionSet> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc('my_permission_scopes');
    if (error) {
      // Transitional: a database that has not had 0037 applied yet has no scoped function. Falling back
      // to the flat one keeps every screen exactly as it was instead of hiding every action — an empty
      // permission set would read as "you may do nothing", which is a lie with visible consequences.
      // Removed in phase B, once 0037 is deployed everywhere.
      const flat = await db.rpc('my_permissions');
      if (flat.error) return EMPTY_PERMISSIONS;
      return toSet(
        ((flat.data ?? []) as { permission_code: string }[]).map((row) => ({
          code: row.permission_code,
          type: ORG_WIDE,
          id: null,
          source: 'flat',
        })),
      );
    }
    return toSet(
      ((data ?? []) as ScopeRow[]).map((row) => ({
        code: row.permission_code,
        type: row.scope_type as ScopeType,
        id: row.scope_id,
        source: row.source,
      })),
    );
  }
}

export class UnconfiguredPermissionRepository implements PermissionRepository {
  readonly isConfigured = false;
  async load(): Promise<PermissionSet> {
    return EMPTY_PERMISSIONS;
  }
  reset(): void {}
}

let cached: PermissionRepository | null = null;

export function getPermissionRepository(): PermissionRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabasePermissionRepository(env) : new UnconfiguredPermissionRepository();
  return cached;
}

/** Test seam. */
export function setPermissionRepository(repository: PermissionRepository | null): void {
  cached = repository;
}

/** Builds a set from rows, for tests and harnesses. */
export function permissionSetFrom(rows: PermissionGrant[]): PermissionSet {
  return toSet(rows);
}
