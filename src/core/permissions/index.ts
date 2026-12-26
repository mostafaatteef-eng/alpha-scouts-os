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

/**
 * A scope type is a code from the organisation's own entity-type reference, not a fixed list.
 *
 * `organization` is the one structural name this layer knows: it means "the whole organisation" and covers
 * every node inside it. Everything else — section, unit, sub-unit, patrol, six, rover team, and whatever
 * type an administrator defines next — is a code the database returns, passed through untouched. A client
 * that compared types against a hardcoded list would break the moment the organisation builder created a
 * type it had never heard of.
 */
export type ScopeType = string;

/** The one scope type with structural meaning here: a grant that covers everything beneath it. */
export const ORGANIZATION_SCOPE: ScopeType = 'organization';

/**
 * Where scope types come from.
 *
 * A check has to establish that the type is real before it compares an id: a grant on `{type:'unit', id:X}`
 * and a question about `{type:'activity', id:X}` would otherwise match on the id alone if the two tables
 * ever shared a value. Today the source is a constant; when `organizational_entity_types` exists it becomes
 * one query against that reference, and this interface is the only thing that changes.
 */
export interface ScopeTypeSource {
  /** Is this a known, enabled entity type? */
  isKnown(type: ScopeType): boolean;
}

/** The types this build knows about. Replaced by the organisation's own reference when it lands. */
const KNOWN_SCOPE_TYPES: readonly ScopeType[] = [ORGANIZATION_SCOPE, 'section', 'unit', 'activity'];

export const STATIC_SCOPE_TYPES: ScopeTypeSource = {
  isKnown: (type) => KNOWN_SCOPE_TYPES.includes(type),
};

export interface PermissionScope {
  /** The entity type code, as the database reports it. */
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

const ORG_WIDE: ScopeType = ORGANIZATION_SCOPE;

function toSet(rows: PermissionGrant[], types: ScopeTypeSource = STATIC_SCOPE_TYPES): PermissionSet {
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
    // Step 1 and 2 of the check: the type must be declared before any id is compared. A type this build
    // does not know is refused rather than guessed at.
    if (!types.isKnown(scope.type)) return false;
    return grants.some((grant) => {
      if (grant.type === ORG_WIDE) return true; // an organisation grant covers every node inside it
      // The type is compared, never interpreted: whatever code the caller passed is what has to match.
      return grant.type === scope.type && grant.id === scope.id;
    });
  };

  const canAnywhere = (code: string): boolean => (byCode.get(code)?.length ?? 0) > 0;

  const scopeFor = (code: string): PermissionScope[] => {
    const grants = byCode.get(code) ?? [];
    // Organisation-wide first, then the rest in the order the database gave them. Ordering by a
    // hardcoded hierarchy would be the same mistake as filtering by one.
    const ordered = [...grants].sort((a, b) => Number(b.type === ORG_WIDE) - Number(a.type === ORG_WIDE));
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
export function permissionSetFrom(rows: PermissionGrant[], types: ScopeTypeSource = STATIC_SCOPE_TYPES): PermissionSet {
  return toSet(rows, types);
}
