import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getMemberPortalRepository } from '../core/member/portal';

/**
 * Keeps a scout out of the administrative area.
 *
 * Signing in sends a scout to `/member`, but a bookmarked `/admin` link, a message someone forwarded, and the back
 * button all reach the administrative routes directly. The server refuses the data those screens ask for, so nothing
 * is disclosed either way — but a scout landing on an empty administrative shell reads it as a broken product. This
 * asks the server which area the account belongs in, once per path, and moves a scout to their own portal.
 *
 * It fails open on purpose: an unconfigured build, a missing session or a refused call leaves the route exactly as it
 * was. A guard that guesses would be a second, weaker copy of the database's answer.
 */
export function PortalGuard() {
  const location = useLocation();
  const [home, setHome] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getMemberPortalRepository()
      .portal()
      .then((result) => {
        if (!alive || !result.ok) return;
        const away = (areas: string[]) => areas.some((a) => location.pathname.startsWith(a));
        // A portal keeps its own area. The check is the same shape the guard always had — only the administrative and
        // leader areas were watched before, because they were the only two the server could name (0177 names four).
        if (result.data === 'member' && away(['/admin', '/leader', '/parent'])) {
          setHome('/member');
        }
        if (result.data === 'leader' && away(['/admin', '/member', '/parent'])) {
          setHome('/leader');
        }
        if (result.data === 'parent' && away(['/admin', '/leader'])) {
          setHome('/parent');
        }
        // An account the server says holds nothing is not left in the administrative shell: the menu would be empty
        // and every screen would refuse, which reads as a broken product. It leaves the way a missing route does.
        if (result.data === null && (location.pathname.startsWith('/admin') || location.pathname.startsWith('/leader'))) {
          setHome('/no-access');
        }
      });
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  if (home) return <Navigate to={home} replace />;
  return <Outlet />;
}
