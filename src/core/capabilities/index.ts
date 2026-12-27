/**
 * What this account may use, as the database answers it (`app.my_capabilities`, 0075).
 *
 * The rule this serves: **a tab, a link or a button the person cannot use is not shown at all** — not shown and then
 * refused. The navigation and the screens read this one answer, so a menu item and the screen behind it cannot
 * disagree, and no screen interprets a permission code for itself.
 *
 * A failed or absent answer keeps everything visible: a build with no backend, a session that has not settled and a
 * refused call all leave the menu as it was, and the screen reports its own state. Hiding a link because the network
 * blinked is worse than showing one the server will refuse.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

/** The areas a person can be given. Each key is an area someone uses, not a permission code. */
export type Capability =
  | 'members' | 'membersCreate' | 'membersUpdate' | 'guardians' | 'appointments' | 'organization'
  | 'applications' | 'activation'
  | 'activities' | 'announcements' | 'media' | 'calendar' | 'activityFields'
  | 'inventory' | 'inventoryMove'
  | 'service' | 'attendance'
  | 'configuration' | 'roles' | 'workflow';

export type Capabilities = Record<Capability, boolean>;

export const NO_CAPABILITIES: Capabilities = {
  members: false, membersCreate: false, membersUpdate: false, guardians: false, appointments: false,
  organization: false, applications: false, activation: false,
  activities: false, announcements: false, media: false, calendar: false,
  activityFields: false, inventory: false, inventoryMove: false, service: false, attendance: false,
  configuration: false, roles: false, workflow: false,
};

/** Everything visible: the answer used when there is no answer, so nothing disappears on a failed call. */
export const ALL_CAPABILITIES: Capabilities = Object.fromEntries(
  Object.keys(NO_CAPABILITIES).map((key) => [key, true]),
) as Capabilities;

export interface CapabilityRepository {
  readonly isConfigured: boolean;
  load(): Promise<Capabilities | null>;
}

export class UnconfiguredCapabilityRepository implements CapabilityRepository {
  readonly isConfigured = false;
  async load(): Promise<Capabilities | null> {
    return null;
  }
}

export class SupabaseCapabilityRepository implements CapabilityRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async load(): Promise<Capabilities | null> {
    const db = getSupabaseClient(this.env);
    const { data: session } = await db.auth.getSession();
    if (!session.session) return null;

    const { data, error } = await db.rpc('my_capabilities');
    if (error || !data) return null;
    const body = data as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(NO_CAPABILITIES).map((key) => [key, body[key] === true]),
    ) as Capabilities;
  }
}

let cached: CapabilityRepository | null = null;

export function getCapabilityRepository(): CapabilityRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseCapabilityRepository(env) : new UnconfiguredCapabilityRepository();
  return cached;
}

/** Test and preview seam: replace the repository without touching the environment. */
export function setCapabilityRepository(repository: CapabilityRepository | null): void {
  cached = repository;
}
