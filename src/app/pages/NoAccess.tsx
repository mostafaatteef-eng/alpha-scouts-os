import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldAlert } from 'lucide-react';
import { getAuthProvider } from '../../core/auth';
import { getMemberPortalRepository, portalHomePath } from '../../core/member/portal';

type Check =
  | { kind: 'checking' }
  | { kind: 'signed_out' }
  /** The server says this account holds a portal: the refusal is not its answer, so it is sent there instead. */
  | { kind: 'home'; path: string }
  | { kind: 'refused' };

/**
 * The screen a signed-in account sees when the server says it holds no portal at all (0207's `portal_access`, read by
 * `PortalGuard` and by the sign-in redirect). It used to be a path with no route behind it, so the one honest refusal
 * the product had answered «الصفحة غير موجودة» instead — a signed-in account reading a 404 cannot tell a broken link
 * from a missing permission.
 *
 * It sits outside the application shell on purpose: there is no area to draw a menu for, and a menu next to a refusal
 * reads as if the screens in it were the person's. A visitor with no session never sees it at all; they belong at the
 * sign-in screen, and that is where this sends them.
 */
export function NoAccess() {
  const { t } = useTranslation();
  const location = useLocation();
  const [check, setCheck] = useState<Check>({ kind: 'checking' });
  const attempted = (location.state as { from?: string } | null)?.from ?? '';

  useEffect(() => {
    const provider = getAuthProvider();
    let alive = true;
    void (async () => {
      // A preview build has no auth provider: nothing here can tell a session apart, so the screen draws rather than
      // bouncing the person at a sign-in wall that cannot sign anyone in.
      if (provider.isConfigured) {
        const session = await provider.getSession().catch(() => null);
        if (!alive) return;
        if (!session) {
          setCheck({ kind: 'signed_out' });
          return;
        }
      }

      // The refusal is the server's answer or it is nothing. An account that holds a portal reaches this address by
      // typing it or following an old link, and telling that account it has no role is a false statement the screen
      // used to make without asking. It asks now (0256's `portal_access`), and a read that fails sends the person home
      // rather than inventing a refusal.
      const access = await getMemberPortalRepository().portalAccess().catch(() => null);
      if (!alive) return;
      if (!access || !access.ok) {
        setCheck({ kind: 'home', path: '/' });
        return;
      }
      if (access.data.home) {
        setCheck({ kind: 'home', path: portalHomePath(access.data.home) });
        return;
      }
      setCheck({ kind: 'refused' });
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (check.kind === 'checking') return <p className="as-sm as-muted">{t('noAccess.checking')}</p>;
  if (check.kind === 'signed_out') return <Navigate to="/login" replace />;
  if (check.kind === 'home') return <Navigate to={check.path} replace />;

  return (
    <div className="as-state as-state--standalone" data-testid="no-access">
      <div className="as-state__icon" aria-hidden="true">
        <ShieldAlert size={22} />
      </div>
      <div className="as-state__title">{t('noAccess.title')}</div>
      <p className="as-state__body">{t('noAccess.body')}</p>
      <p className="as-state__body">{t('noAccess.needed')}</p>
      {attempted ? <p className="as-sm as-muted">{t('noAccess.attempted', { path: attempted })}</p> : null}
      <div className="as-state__actions">
        <Link className="as-btn as-btn--primary" to="/">
          {t('noAccess.back')}
        </Link>
      </div>
    </div>
  );
}
