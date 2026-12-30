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
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

/**
 * The areas a person can be given, and the module keys the shell reads. Each key is an area someone uses, not a
 * permission code — the four `messaging.*` keys are the module's own names, carried as the database answers them.
 *
 * **This list must match the door** (`app.my_capabilities()`, 0085). A key the database answers and this list does not
 * know used to be dropped here in silence: the menu entry it opened disappeared with no error anywhere, and no test
 * noticed. `db/scripts/verify-schema.mjs` now compares the two lists and fails on any difference, so a key added to the
 * database without this list breaks the gate rather than a screen.
 */
// M03 admission adds `applications` (0281): the office's intake queue. A person without it sees no entry at all.
export const CAPABILITY_KEYS = [
  'members', 'membersCreate', 'membersUpdate', 'guardians', 'appointments', 'organization', 'activation',
  'applications',
  // The consent permission still exists in the database: the digital consent screens are gone, but the grant row is
  // not, and the gate compares these two lists exactly. Removing it here without removing it there fails the gate.
  'consents',
  'activities', 'announcements', 'media', 'calendar', 'activityFields',
  'progression',
  // The educational content area: the reference library, the approval workflow and the promise and law (0202). A leader
  // may read the programme; writing, reviewing and approving a text are the curriculum codes own business.
  'curriculum',
  'inventory', 'inventoryMove',
  'service', 'attendance',
  'configuration', 'roles', 'workflow',
  // The audit log (0277): an area of its own, because the accounts that hold it are not the accounts that hold any
  // other area. The screen behind it is refused by the same answer, so a menu entry and a refusal cannot disagree.
  'audit',
  // The money area: M13 (subscriptions, invoices, payments) owns the key; M14 reads the same one.
  'finance',
  'messaging.view', 'messaging.send', 'messaging.broadcast', 'messaging.read',
] as const;

export type Capability = (typeof CAPABILITY_KEYS)[number];

export type Capabilities = Record<Capability, boolean>;

export const NO_CAPABILITIES: Capabilities = Object.fromEntries(
  CAPABILITY_KEYS.map((key) => [key, false]),
) as Capabilities;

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
    const session = await currentSession(db);
    if (!session.session) return null;

    const { data, error } = await db.rpc('my_capabilities');
    if (error || !data) return null;
    const body = data as Record<string, unknown>;
    const answer: Record<string, boolean> = {};
    for (const key of CAPABILITY_KEYS) answer[key] = body[key] === true;
    // A boolean the server answers and this list does not know is a client behind the database. Keep it rather than
    // drop it: the menu hides an area only when the answer says false, and the gate fails when the two lists differ.
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === 'boolean' && !(key in answer)) answer[key] = value;
    }
    return answer as Capabilities;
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
