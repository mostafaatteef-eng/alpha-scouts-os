import { useEffect, useState, type ComponentType } from 'react';
import { setMemberPortalRepository } from '../../core/member/portal';
import { memberPortalFixture } from './memberFixtures';

/**
 * The member portal's harness: the real screen over a fixed repository. A build with no backend cannot sign a scout
 * in, and a screen that cannot be looked at cannot be judged.
 */
export function memberHarness(Screen: ComponentType) {
  return function Harness() {
    const [ready, setReady] = useState(false);
    useEffect(() => {
      setMemberPortalRepository(memberPortalFixture);
      setReady(true);
      return () => setMemberPortalRepository(null);
    }, []);
    return ready ? <Screen /> : null;
  };
}
