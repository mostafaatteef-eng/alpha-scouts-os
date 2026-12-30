/**
 * Custom fields on an activity.
 *
 * The definition is published configuration (`domain = 'activity'`, `config_key = 'fields'`), and the values are
 * checked by the database against that definition. This file is the browser's half: it maps between the shape the
 * editor holds and the payload the server validates, and it never decides on its own whether a value is acceptable —
 * a browser that validates is a browser that can be bypassed, and a browser that rejects is a browser that disagrees.
 *
 * Everything that turns a field list into a payload, or a payload into rows, is a pure function here so the rules can
 * be tested without a network.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type FieldType = 'text' | 'number' | 'select' | 'boolean' | 'date' | 'file';

export const FIELD_TYPES: FieldType[] = ['text', 'number', 'select', 'boolean', 'date', 'file'];

/** A type the server accepts. Anything else in a payload is a definition the server will refuse. */
export function isFieldType(value: unknown): value is FieldType {
  return typeof value === 'string' && (FIELD_TYPES as string[]).includes(value);
}

export interface FieldDefinition {
  code: string;
  labelAr: string;
  labelEn: string | null;
  type: FieldType;
  required: boolean;
  enabled: boolean;
  options: string[];
  sort: number;
}

export type FieldValue = string | number | boolean | null;
export type FieldValues = Record<string, FieldValue>;

export type FieldsFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export interface FieldListRead {
  ok: true;
  fields: FieldDefinition[];
  values: FieldValues;
}
export type FieldListResult = FieldListRead | { ok: false; reason: FieldsFailure; messageKey: string };

export interface FieldWrite {
  ok: boolean;
  reason?: 'forbidden' | 'invalid' | 'error';
  message?: string;
  id?: string;
}

export interface FieldsRepository {
  readonly isConfigured: boolean;
  /** The published definitions, and the values stored on one activity when an id is given. */
  read(activityId?: string | null): Promise<FieldListResult>;
  /** The versions of the definition, newest first, with the one that is live marked. */
  versions(): Promise<{ ok: true; versions: FieldVersion[]; canPublish: boolean } | { ok: false; reason: FieldsFailure; messageKey: string }>;
  propose(fields: FieldDefinition[], reason: string): Promise<FieldWrite>;
  publish(versionId: string): Promise<FieldWrite>;
  saveValues(activityId: string, values: FieldValues): Promise<FieldWrite>;
}

export interface FieldVersion {
  id: string;
  revision: number;
  status: string;
  changeReason: string | null;
  createdAt: string;
  isActive: boolean;
  fields: FieldDefinition[];
}

/** A code the server will accept: lowercase, digits and underscores, starting with a letter. */
export function isFieldCode(value: string): boolean {
  return /^[a-z][a-z0-9_]*$/.test(value);
}

/** Reads one definition out of whatever the configuration store returned. Unknown types are dropped, not guessed. */
export function toField(raw: unknown, index = 0): FieldDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const code = typeof row.code === 'string' ? row.code : '';
  const labelAr = typeof row.label_ar === 'string' ? row.label_ar : '';
  if (!code || !labelAr || !isFieldType(row.type)) return null;
  return {
    code,
    labelAr,
    labelEn: typeof row.label_en === 'string' && row.label_en ? row.label_en : null,
    type: row.type,
    required: row.required === true,
    enabled: row.enabled !== false,
    options: Array.isArray(row.options) ? row.options.filter((o): o is string => typeof o === 'string') : [],
    sort: typeof row.sort === 'number' ? row.sort : (index + 1) * 10,
  };
}

export function toFields(payload: unknown): FieldDefinition[] {
  const items = Array.isArray(payload) ? payload : [];
  return items.map((item, index) => toField(item, index)).filter((f): f is FieldDefinition => f !== null);
}

/** The payload the server validates. `options` is sent only for a select, because the validator refuses it elsewhere. */
export function toPayload(fields: FieldDefinition[]): { items: unknown[] } {
  return {
    items: fields.map((field, index) => ({
      code: field.code,
      label_ar: field.labelAr,
      ...(field.labelEn ? { label_en: field.labelEn } : {}),
      type: field.type,
      required: field.required,
      enabled: field.enabled,
      ...(field.type === 'select' ? { options: field.options } : {}),
      sort: field.sort || (index + 1) * 10,
    })),
  };
}

/**
 * What is wrong with a field list, as a list of i18n keys, so the editor can say it before a round trip.
 *
 * This does not replace the server's validation and does not pretend to: the server refuses a bad payload whatever
 * the browser thought. It exists so a person sees the problem next to the field instead of as a failed save.
 */
export function problems(fields: FieldDefinition[]): { index: number; key: string }[] {
  const out: { index: number; key: string }[] = [];
  const seen = new Set<string>();
  fields.forEach((field, index) => {
    if (!isFieldCode(field.code)) out.push({ index, key: 'fields.errors.code' });
    else if (seen.has(field.code)) out.push({ index, key: 'fields.errors.duplicate' });
    seen.add(field.code);
    if (!field.labelAr.trim()) out.push({ index, key: 'fields.errors.label' });
    if (field.type === 'select' && field.options.length === 0) out.push({ index, key: 'fields.errors.options' });
  });
  return out;
}

/** The value a form control holds, narrowed to what the field type allows. */
export function coerce(field: FieldDefinition, raw: string | boolean): FieldValue {
  if (field.type === 'boolean') return raw === true;
  const text = String(raw);
  if (field.type === 'number') {
    const trimmed = text.trim();
    if (trimmed === '') return null;
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
  }
  // Trimmed, not raw: the server stores what it is given, and a value with invisible spaces around it is a value
  // that will not match its own option later.
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

export const NOT_CONFIGURED: { ok: false; reason: 'not_configured'; messageKey: string } = {
  ok: false,
  reason: 'not_configured',
  messageKey: 'fields.states.notConfigured',
};

function readFailure(reason: FieldsFailure): { ok: false; reason: FieldsFailure; messageKey: string } {
  return { ok: false, reason, messageKey: `fields.states.${reason === 'no_session' ? 'noSession' : reason === 'forbidden' ? 'forbidden' : 'error'}` };
}

export class UnconfiguredFieldsRepository implements FieldsRepository {
  readonly isConfigured = false;
  async read() {
    return NOT_CONFIGURED;
  }
  async versions() {
    return NOT_CONFIGURED;
  }
  async propose() {
    return { ok: false, reason: 'error' as const, message: 'fields.errors.error' };
  }
  async publish() {
    return { ok: false, reason: 'error' as const, message: 'fields.errors.error' };
  }
  async saveValues() {
    return { ok: false, reason: 'error' as const, message: 'fields.errors.error' };
  }
}

export class SupabaseFieldsRepository implements FieldsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async read(activityId?: string | null): Promise<FieldListResult> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return readFailure('no_session');
    const { data, error } = await db.rpc('activity_custom_fields', { p_activity_id: activityId ?? null });
    if (error) return readFailure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as { fields?: unknown; values?: unknown };
    return {
      ok: true,
      fields: toFields(body.fields),
      values: (body.values ?? {}) as FieldValues,
    };
  }

  async versions() {
    const { db, signedIn } = await this.client();
    if (!signedIn) return readFailure('no_session');
    const { data: definition, error: definitionError } = await db
      .from('configuration_definitions')
      .select('id, active_version_id')
      .eq('domain', 'activity')
      .eq('config_key', 'fields')
      .maybeSingle();
    if (definitionError) return readFailure('error');
    if (!definition) return { ok: true as const, versions: [], canPublish: false };

    const { data, error } = await db
      .from('configuration_versions')
      .select('id, revision, status, change_reason, created_at, payload')
      .eq('definition_id', definition.id)
      .order('revision', { ascending: false });
    if (error) return readFailure('error');

    const { data: permissions } = await db.rpc('has_permission', { p_permission: 'configuration.publish', p_scope: null });
    return {
      ok: true as const,
      canPublish: permissions === true,
      versions: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        revision: Number(row.revision),
        status: String(row.status),
        changeReason: (row.change_reason as string | null) ?? null,
        createdAt: String(row.created_at),
        isActive: row.id === definition.active_version_id,
        fields: toFields((row.payload as { items?: unknown })?.items),
      })),
    };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<FieldWrite> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'forbidden', message: 'fields.states.noSession' };
    const { data, error } = await db.rpc(fn, args);
    if (!error) return { ok: true, id: typeof data === 'string' ? data : undefined };
    // The code becomes a sentence in the person's language; the server's own text is not shown as the message.
    if (error.code === '42501') return { ok: false, reason: 'forbidden', message: 'fields.errors.forbidden' };
    if (error.code === '22023') return { ok: false, reason: 'invalid', message: 'fields.errors.invalid' };
    return { ok: false, reason: 'error', message: 'fields.errors.error' };
  }

  propose(fields: FieldDefinition[], reason: string): Promise<FieldWrite> {
    return this.call('propose_activity_fields', { p_payload: toPayload(fields), p_change_reason: reason });
  }

  publish(versionId: string): Promise<FieldWrite> {
    return this.call('publish_configuration', { p_version_id: versionId });
  }

  saveValues(activityId: string, values: FieldValues): Promise<FieldWrite> {
    return this.call('set_activity_custom_fields', { p_activity: activityId, p_values: values });
  }
}

let cached: FieldsRepository | null = null;

export function getFieldsRepository(): FieldsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseFieldsRepository(env) : new UnconfiguredFieldsRepository();
  return cached;
}

export function setFieldsRepository(repository: FieldsRepository | null): void {
  cached = repository;
}
