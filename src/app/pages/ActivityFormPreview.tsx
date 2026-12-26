import { useEffect, useState } from 'react';
import { ActivityForm } from './ActivityForm';
import { setActivityWriter, type ActivityWriter, type UnitOption } from '../../core/activities/writes';
import {
  FALLBACK_ACTIVITY_TYPES,
  setConfigRepository,
  type ConfigRead,
  type ConfigRepository,
  type ConfigSource,
} from '../../core/config';
import { harnessFlag } from './harnessFlag';

/**
 * Development harness for the create-activity form.
 *
 * The real form writes to the server, and a build with no backend stops at its first save. This
 * page swaps in a labelled writer so every step, the review and the completion state can be
 * inspected and captured. Mounted only when Vite reports a development build, so a production
 * bundle has no route to it.
 */
const UNITS: UnitOption[] = [
  { id: 'u1', nameAr: 'فرقة أ — أشبال', code: 'A-1' },
  { id: 'u2', nameAr: 'فرقة ب — كشافة', code: 'B-1' },
  { id: 'u3', nameAr: 'فرقة ج — جوالة', code: 'C-1' },
];

const STUB: ActivityWriter = {
  isConfigured: true,
  async save(_organizationId, input, existingId) {
    if (!input.titleAr || !input.kind || !input.startsAt) {
      return { ok: false, reason: 'invalid', messageKey: 'activities.form.errors.invalid', detail: 'stub: missing required field' };
    }
    return { ok: true, activityId: existingId ?? 'a1b2c3d4-0000-4000-8000-000000000001', status: 'draft' };
  },
  async units() {
    return UNITS;
  },
};

/**
 * The harness also fixes the configuration read, because the notice above the list depends on it and a build
 * with no backend would always show the "no database" one. `?source=not_published` renders the other state.
 */
function configFixture(source: ConfigSource): ConfigRepository {
  return {
    isConfigured: true,
    async activityTypes(): Promise<ConfigRead> {
      return { items: FALLBACK_ACTIVITY_TYPES, source };
    },
    async admin() {
      return { ok: false as const, reason: 'forbidden' as const, messageKey: 'config.states.forbidden' };
    },
    async propose() {
      return { ok: false as const, reason: 'forbidden' as const, message: 'config.writes.forbidden' };
    },
    async publish() {
      return { ok: false as const, reason: 'forbidden' as const, message: 'config.writes.forbidden' };
    },
    async rollback() {
      return { ok: false as const, reason: 'forbidden' as const, message: 'config.writes.forbidden' };
    },
  };
}

export function ActivityFormPreview() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const wanted = harnessFlag('source');
    const source: ConfigSource = wanted === 'not_published' || wanted === 'error' ? wanted : 'published';
    setActivityWriter(STUB);
    setConfigRepository(configFixture(source));
    setReady(true);
    return () => {
      setActivityWriter(null);
      setConfigRepository(null);
    };
  }, []);

  // The harness has no application shell around it, so it supplies the page padding the shell
  // would otherwise give.
  return ready ? (
    <div style={{ padding: 24, background: 'transparent', minHeight: '100vh' }}>
      <ActivityForm />
    </div>
  ) : null;
}
