import { useCallback, useEffect, useState } from 'react';
import { getMemberPortalRepository, type MemberPortal } from '../../../core/member/portal';

export type PortalState =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; portal: MemberPortal };

/**
 * One read for every screen in the member portal.
 *
 * The three screens show different parts of the same answer: the numbers on the home header and the numbers in the
 * profile are the same numbers because they come from one call, not because two screens agree.
 */
export function usePortal(limit = 12): { state: PortalState; reload: () => void } {
  const [state, setState] = useState<PortalState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void getMemberPortalRepository()
      .load(limit)
      .then((result) => {
        if (!alive) return;
        setState(
          result.ok
            ? { kind: 'ready', portal: result.data }
            : { kind: 'failed', messageKey: result.messageKey },
        );
      });
    return () => {
      alive = false;
    };
  }, [limit, attempt]);

  return { state, reload };
}
