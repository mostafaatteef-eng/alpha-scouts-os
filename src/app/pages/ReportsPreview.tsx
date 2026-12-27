/**
 * Development harness for the reports: the real screens over fixed payloads, no backend and no session.
 *
 * The fixtures carry the cases that break a report — a member with no meeting, an activity with no capacity, a loan
 * that is late — so the unknown values are looked at here rather than discovered in production.
 */
import { useState, type ComponentType } from 'react';
import { setReportsRepository, type ReportKind } from '../../core/reports';
import { makeReportsRepository } from '../preview/reportFixtures';
import { ReportsAttendance, ReportsActivities, ReportsFees, ReportsLibrary, ReportsProgression } from './Reports';

const SCREENS: { kind: ReportKind; label: string; Screen: ComponentType }[] = [
  { kind: 'attendance', label: 'الحضور', Screen: ReportsAttendance },
  { kind: 'fees', label: 'الرسوم والمتأخرات', Screen: ReportsFees },
  { kind: 'progression', label: 'الترقيات', Screen: ReportsProgression },
  { kind: 'activities', label: 'الأنشطة', Screen: ReportsActivities },
  { kind: 'library', label: 'المكتبة', Screen: ReportsLibrary },
];

export function ReportsPreview() {
  // `?noPermissions=1` draws the state a person with no report area sees. It is in the harness because that state is
  // the one nobody can reach by accident in a database with an administrator in it, and it still has to be looked at.
  const noPermissions = typeof window !== 'undefined' && window.location.hash.includes('noPermissions=1');
  setReportsRepository(makeReportsRepository(noPermissions
    ? { can: { attendance: false, fees: false, progression: false, activities: false, library: false } }
    : {}));
  const [index, setIndex] = useState(0);
  const Current = SCREENS[index].Screen;

  return (
    <div style={{ padding: 16, minHeight: '100vh' }}>
      <nav style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBlockEnd: 12 }}>
        {SCREENS.map((screen, position) => (
          <button key={screen.kind} type="button" className="as-btn as-btn--secondary" aria-pressed={position === index}
            onClick={() => setIndex(position)}>{screen.label}</button>
        ))}
      </nav>
      <Current />
    </div>
  );
}
