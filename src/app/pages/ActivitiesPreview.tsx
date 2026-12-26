import { useEffect, useState } from 'react';
import { Activities } from './Activities';
import { setActivitiesRepository, type ActivitiesRepository } from '../../core/activities';

/**
 * Development harness for the activities screen.
 *
 * The real screen reads the database, and a build with no backend shows its not-connected state —
 * correct, but it means the list and card views cannot be inspected. This page swaps in a labelled
 * repository so the layout can be looked at and captured. It is mounted only when Vite reports a
 * development build, so a production bundle has no route to it.
 */
const makeStub = (empty: boolean): ActivitiesRepository => ({
  isConfigured: true,
  async list({ status } = {}) {
    const rows = empty ? [] : [
      { activityId: 'a1', titleAr: 'رحلة نصف الموسم', kind: 'trip', status: 'open' as const, startsAt: '2027-01-09T07:30:00Z', endsAt: null, location: 'وادي دجلة', capacity: 40, registered: 34, remaining: 6, unitNameAr: 'فرقة أ', responsibleName: 'أ. منى سعيد', costMinor: 45000 },
      { activityId: 'a2', titleAr: 'معسكر القادة', kind: 'camp', status: 'approved' as const, startsAt: '2027-01-23T09:00:00Z', endsAt: null, location: 'مركز التدريب', capacity: 24, registered: 0, remaining: 24, unitNameAr: 'فرقة ب', responsibleName: 'أ. كريم فؤاد', costMinor: 0 },
      { activityId: 'a3', titleAr: 'اجتماع القادة الشهري', kind: 'meeting', status: 'draft' as const, startsAt: '2027-01-04T17:00:00Z', endsAt: null, location: 'قاعة المجموعة', capacity: 20, registered: 0, remaining: 20, unitNameAr: null, responsibleName: null, costMinor: 0 },
      { activityId: 'a4', titleAr: 'يوم الخدمة المجتمعية', kind: 'service', status: 'closed' as const, startsAt: '2026-12-12T08:00:00Z', endsAt: null, location: 'حي المعادي', capacity: 60, registered: 60, remaining: 0, unitNameAr: 'فرقة أ', responsibleName: 'أ. هدى مصطفى', costMinor: 0 },
      { activityId: 'a5', titleAr: 'رحلة الوادي الملغاة', kind: 'trip', status: 'cancelled' as const, startsAt: '2026-12-19T07:00:00Z', endsAt: null, location: 'الفيوم', capacity: 30, registered: 0, remaining: 30, unitNameAr: null, responsibleName: 'أ. طارق سمير', costMinor: 60000 },
    ];
    const filtered = status ? rows.filter((row) => row.status === status) : rows;
    return { ok: true, page: { rows: filtered, total: filtered.length }, canCreate: true };
  },
});

export function ActivitiesPreview() {
  const [ready, setReady] = useState(false);
  // `#/dev/activities?empty=1` swaps in a repository with no rows, so the empty month can be
  // inspected without inventing activities in a real database.
  const empty = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('empty') === '1';

  useEffect(() => {
    setActivitiesRepository(makeStub(empty));
    setReady(true);
    return () => setActivitiesRepository(null);
  }, [empty]);

  // The harness has no application shell around it, so it supplies the page padding the shell
  // would otherwise give: without it the heading sits against the top edge and looks clipped.
  return ready ? (
    <div style={{ padding: 24, background: 'transparent', minHeight: '100vh' }}>
      <Activities />
    </div>
  ) : null;
}
