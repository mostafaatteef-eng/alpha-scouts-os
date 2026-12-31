import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getMemberPortalRepository, portalHomePath, type PortalArea } from '../core/member/portal';

/** The area a path belongs to, or null for a path outside every portal. */
function areaOf(pathname: string): PortalArea | null {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/leader')) return 'leader';
  if (pathname.startsWith('/member')) return 'member';
  if (pathname.startsWith('/parent')) return 'parent';
  return null;
}

/**
 * Keeps each person inside the portals that are theirs.
 *
 * Signing in sends an account to its home portal, but a bookmarked link, a forwarded message and the back button all
 * reach other areas directly. The server refuses the data those screens ask for, so nothing is disclosed either way —
 * but a scout landing on an empty administrative shell reads it as a broken product, and a leader who is shown the
 * administrative menu reads it as a product that does not know what their job is.
 *
 * The answer is the server's, in one call (`app.portal_access`, 0254): the home portal, and the areas the account may
 * enter. That second half is what lets a group leader keep the organisation's own screens while a unit leader is sent
 * to their own portal: both lead, only one governs. The guard does not interpret a role or a permission code — it asks
 * whether this area is in the list.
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
      .portalAccess()
      .then((result) => {
        if (!alive || !result.ok) return;
        const here = areaOf(location.pathname);
        if (here === null) return;
        if (result.data.areas.includes(here)) return;
        setHome(portalHomePath(result.data.home));
      });
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  // The refusal screen names the path that was refused, so the person can tell an administrator what to open.
  if (home) return <Navigate to={home} replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
