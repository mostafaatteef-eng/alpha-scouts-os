import { useEffect, useState } from 'react';
import { ActivityForm } from './ActivityForm';
import { setActivityWriter, type ActivityWriter, type UnitOption } from '../../core/activities/writes';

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

export function ActivityFormPreview() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setActivityWriter(STUB);
    setReady(true);
    return () => setActivityWriter(null);
  }, []);

  // The harness has no application shell around it, so it supplies the page padding the shell
  // would otherwise give.
  return ready ? (
    <div style={{ padding: 24, background: 'transparent', minHeight: '100vh' }}>
      <ActivityForm />
    </div>
  ) : null;
}
