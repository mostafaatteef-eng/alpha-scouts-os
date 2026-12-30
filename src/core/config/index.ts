/**
 * Configuration the product reads at runtime.
 *
 * A published configuration is data: it can be changed by an administrator without a build. The rules that
 * make that safe live in the database (0043); this layer reads the published payload and, when there is
 * none, says exactly why rather than quietly substituting something else.
 *
 * The distinction that matters on screen:
 *   - `not_published` — the configuration exists but nothing is published yet. A person can act on that.
 *   - `error` — the read failed. A different sentence, a different next step.
 *   - `not_configured` — this build has no database at all.
 * None of them is "empty", and none of them is silent: the caller shows which one it got.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { getPermissionRepository, type PermissionSet } from '../permissions';

export interface ConfigItem {
  code: string;
  labelAr: string;
  labelEn: string | null;
  sort: number;
  enabled: boolean;
}

export type ConfigSource = 'published' | 'not_published' | 'error' | 'not_configured';

export interface ConfigRead {
  items: ConfigItem[];
  source: ConfigSource;
}

export interface ConfigVersion {
  id: string;
  revision: number;
  status: string;
  changeReason: string;
  authorId: string | null;
  approvedBy: string | null;
  publishedAt: string | null;
  createdAt: string;
  payload: { items?: ConfigItem[] };
  isActive: boolean;
  /** Set when this revision was created by restoring an earlier one: the version it came from. */
  restoredFromVersionId: string | null;
}

export interface ConfigAdminState {
  domain: string;
  key: string;
  definitionId: string | null;
  activeVersionId: string | null;
  versions: ConfigVersion[];
  canPropose: boolean;
  canPublish: boolean;
}

export type ConfigFailure = 'not_configured' | 'no_session' | 'error' | 'forbidden';

export type ConfigWrite = { ok: true; id?: string } | { ok: false; reason: 'forbidden' | 'error' | 'not_configured'; message: string };

export interface ConfigRepository {
  readonly isConfigured: boolean;
  activityTypes(): Promise<ConfigRead>;
  admin(domain: string, key: string): Promise<{ ok: true; state: ConfigAdminState } | { ok: false; reason: ConfigFailure; messageKey: string }>;
  propose(domain: string, key: string, items: ConfigItem[], reason: string): Promise<ConfigWrite>;
  publish(versionId: string): Promise<ConfigWrite>;
  rollback(definitionId: string, versionId: string, reason: string): Promise<ConfigWrite>;
}

/** What the form shows when the configuration cannot be read. Six types, same codes as the published list. */
export const FALLBACK_ACTIVITY_TYPES: ConfigItem[] = [
  { code: 'trip', labelAr: 'رحلة', labelEn: 'Trip', sort: 10, enabled: true },
  { code: 'camp', labelAr: 'معسكر', labelEn: 'Camp', sort: 20, enabled: true },
  { code: 'meeting', labelAr: 'اجتماع', labelEn: 'Meeting', sort: 30, enabled: true },
  { code: 'service', labelAr: 'خدمة', labelEn: 'Service', sort: 40, enabled: true },
  { code: 'training', labelAr: 'تدريب', labelEn: 'Training', sort: 50, enabled: true },
  { code: 'other', labelAr: 'أخرى', labelEn: 'Other', sort: 60, enabled: true },
];

/** The payload is data, so it is read defensively: a malformed item is dropped, never rendered as a broken one. */
export function readItems(payload: unknown): ConfigItem[] {
  const items = (payload as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  return items
    .filter((raw): raw is Record<string, unknown> => Boolean(raw) && typeof raw === 'object')
    .filter((raw) => typeof raw.code === 'string' && raw.code !== '' && typeof raw.label_ar === 'string')
    .map((raw) => ({
      code: String(raw.code),
      labelAr: String(raw.label_ar),
      labelEn: typeof raw.label_en === 'string' ? raw.label_en : null,
      sort: typeof raw.sort === 'number' ? raw.sort : 100,
      enabled: raw.enabled !== false,
    }))
    .sort((a, b) => a.sort - b.sort);
}

/** How a `config_value` result becomes a screen state. Exported so the four branches are tested as data. */
export function interpretConfigValue(result: { error: unknown; data: unknown }): ConfigRead {
  if (result.error) return { items: FALLBACK_ACTIVITY_TYPES, source: 'error' };
  // null is an answer, not a failure: the definition exists but nothing is published.
  if (result.data === null || result.data === undefined) return { items: FALLBACK_ACTIVITY_TYPES, source: 'not_published' };
  const items = readItems(result.data);
  // A published payload with nothing usable in it is not a list anyone can choose from.
  if (items.length === 0) return { items: FALLBACK_ACTIVITY_TYPES, source: 'not_published' };
  return { items, source: 'published' };
}

/**
 * The list a person may choose from, with the value already stored on their draft kept in it.
 *
 * The published list is what a *new* activity may choose from. A draft that already holds a kind the
 * organisation has since disabled or dropped must still show that kind: hiding it would silently rewrite the
 * record on the next save, which is the opposite of what a configuration change should do.
 */
export function withStoredKind(items: ConfigItem[], storedKind: string): ConfigItem[] {
  const listed = items.filter((item) => item.enabled || item.code === storedKind);
  if (!storedKind || listed.some((item) => item.code === storedKind)) return listed;
  return [...listed, { code: storedKind, labelAr: storedKind, labelEn: null, sort: Number.MAX_SAFE_INTEGER, enabled: true }];
}

export class UnconfiguredConfigRepository implements ConfigRepository {
  readonly isConfigured = false;
  async activityTypes(): Promise<ConfigRead> {
    return { items: FALLBACK_ACTIVITY_TYPES, source: 'not_configured' };
  }
  async admin() {
    return { ok: false as const, reason: 'not_configured' as const, messageKey: 'config.states.notConfigured' };
  }
  async propose(): Promise<ConfigWrite> {
    return { ok: false, reason: 'not_configured', message: 'config.writes.notConfigured' };
  }
  async publish(): Promise<ConfigWrite> {
    return { ok: false, reason: 'not_configured', message: 'config.writes.notConfigured' };
  }
  async rollback(): Promise<ConfigWrite> {
    return { ok: false, reason: 'not_configured', message: 'config.writes.notConfigured' };
  }
}

interface VersionRow {
  id: string;
  revision: number;
  status: string;
  change_reason: string;
  author_id: string | null;
  approved_by: string | null;
  published_at: string | null;
  created_at: string;
  payload: unknown;
  restored_from_version_id: string | null;
}

export class SupabaseConfigRepository implements ConfigRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async activityTypes(): Promise<ConfigRead> {
    const db = getSupabaseClient(this.env);
    return interpretConfigValue(
      await db.rpc('config_value', { p_domain: 'activity', p_config_key: 'activity_types' }),
    );
  }

  async admin(domain: string, key: string) {
    const db = getSupabaseClient(this.env);
    const sessionData = await currentSession(db);
    if (!sessionData.session) return { ok: false as const, reason: 'no_session' as const, messageKey: 'config.states.noSession' };

    const permissions: PermissionSet = await getPermissionRepository().load();
    const canPropose = permissions.canAnywhere('configuration.propose');
    const canPublish = permissions.canAnywhere('configuration.publish');
    if (!canPropose && !canPublish) return { ok: false as const, reason: 'forbidden' as const, messageKey: 'config.states.forbidden' };

    const { data: definition, error: definitionError } = await db
      .from('configuration_definitions')
      .select('id, active_version_id')
      .eq('domain', domain)
      .eq('config_key', key)
      .maybeSingle();
    if (definitionError) return { ok: false as const, reason: 'error' as const, messageKey: 'config.states.error' };
    if (!definition) {
      return {
        ok: true as const,
        state: { domain, key, definitionId: null, activeVersionId: null, versions: [], canPropose, canPublish },
      };
    }

    const { data: versions, error } = await db
      .from('configuration_versions')
      .select(
        'id, revision, status, change_reason, author_id, approved_by, published_at, created_at, payload, restored_from_version_id',
      )
      .eq('definition_id', definition.id)
      .order('revision', { ascending: false });
    if (error) return { ok: false as const, reason: 'error' as const, messageKey: 'config.states.error' };

    return {
      ok: true as const,
      state: {
        domain,
        key,
        definitionId: definition.id,
        activeVersionId: definition.active_version_id,
        versions: ((versions ?? []) as VersionRow[]).map((row) => ({
          id: row.id,
          revision: row.revision,
          status: row.status,
          changeReason: row.change_reason,
          authorId: row.author_id,
          approvedBy: row.approved_by,
          publishedAt: row.published_at,
          createdAt: row.created_at,
          payload: { items: readItems(row.payload) },
          isActive: row.id === definition.active_version_id,
          restoredFromVersionId: row.restored_from_version_id ?? null,
        })),
        canPropose,
        canPublish,
      },
    };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<ConfigWrite> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc(fn, args);
    if (!error) return { ok: true, id: typeof data === 'string' ? data : undefined };
    if (error.code === '42501') return { ok: false, reason: 'forbidden', message: 'config.writes.forbidden' };
    return { ok: false, reason: 'error', message: error.message };
  }

  propose(domain: string, key: string, items: ConfigItem[], reason: string): Promise<ConfigWrite> {
    return this.call('propose_configuration', {
      p_domain: domain,
      p_config_key: key,
      p_payload: { items: items.map((item) => ({ code: item.code, label_ar: item.labelAr, label_en: item.labelEn ?? undefined, sort: item.sort, enabled: item.enabled })) },
      p_change_reason: reason,
      p_value_type: 'list',
    });
  }

  publish(versionId: string): Promise<ConfigWrite> {
    return this.call('publish_configuration', { p_version_id: versionId });
  }

  rollback(definitionId: string, versionId: string, reason: string): Promise<ConfigWrite> {
    return this.call('rollback_configuration', { p_definition_id: definitionId, p_target_version_id: versionId, p_reason: reason });
  }
}

let cached: ConfigRepository | null = null;

export function getConfigRepository(): ConfigRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseConfigRepository(env) : new UnconfiguredConfigRepository();
  return cached;
}

/** Test seam. */
export function setConfigRepository(repository: ConfigRepository | null): void {
  cached = repository;
}
