import { useEffect, useState, type ComponentType } from 'react';
import { useLocation } from 'react-router-dom';
import { setMemberPortalRepository, type MemberPortalRepository } from '../../core/member/portal';
import { setPatrolsRepository } from '../../core/patrols';
import { patrolsFixture } from './meetingsFixtures';
import { memberPortalFixture } from './memberFixtures';

/**
 * The member portal's harness: the real screen over a fixed repository. A build with no backend cannot sign a scout
 * in, and a screen that cannot be looked at cannot be judged.
 */
/**
 * The attendance card has three states and only one of them is in the ordinary fixture, so `?attendance=` draws the
 * other two: `none` (no meeting has happened) and `unrecorded` (the meetings were held and the scout was never marked).
 * A state nobody can look at is a state nobody has checked — the raw locale key that reached the screen last night was
 * exactly that.
 */
function withAttendance(state: string | null): MemberPortalRepository {
  if (state !== 'none' && state !== 'unrecorded') return memberPortalFixture;
  return {
    isConfigured: true,
    async load() {
      const result = await memberPortalFixture.load();
      if (!result.ok) return result;
      const portal = result.data;
      const recent =
        state === 'none'
          ? []
          : portal.attendance.recent.map((meeting) => ({ ...meeting, state: null, reason: null }));
      return {
        ok: true,
        data: {
          ...portal,
          attendance: {
            ...portal.attendance,
            meetings: state === 'none' ? 0 : portal.attendance.recent.length,
            present: 0,
            late: 0,
            absent: 0,
            excused: 0,
            ratePercent: null,
            recent,
          },
        },
      };
    },
    portal: () => memberPortalFixture.portal(),
    portalAccess: () => memberPortalFixture.portalAccess(),
  };
}

export function memberHarness(Screen: ComponentType) {
  return function Harness() {
    const state = new URLSearchParams(useLocation().search).get('attendance');
    // `?led=none` draws the scout who leads no patrol, so the home can be seen with the roll-call card and without it.
    const led = new URLSearchParams(useLocation().search).get('led');
    const [ready, setReady] = useState(false);
    useEffect(() => {
      setMemberPortalRepository(withAttendance(state));
      setPatrolsRepository(patrolsFixture({ leads: led !== 'none' }));
      setReady(true);
      return () => {
        setMemberPortalRepository(null);
        setPatrolsRepository(null);
      };
    }, [state, led]);
    return ready ? <Screen /> : null;
  };
}
