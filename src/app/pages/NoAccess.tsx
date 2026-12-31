import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldAlert } from 'lucide-react';
import { getAuthProvider } from '../../core/auth';

type Check = 'checking' | 'signed_in' | 'signed_out';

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
  const [check, setCheck] = useState<Check>('checking');
  const attempted = (location.state as { from?: string } | null)?.from ?? '';

  useEffect(() => {
    const provider = getAuthProvider();
    // A preview build has no auth provider: nothing here can tell a session apart, and the refusal screen is only
    // reached by a deliberate navigation, so it draws rather than bouncing the person at a sign-in wall that cannot
    // sign anyone in.
    if (!provider.isConfigured) {
      setCheck('signed_in');
      return;
    }
    let alive = true;
    provider
      .getSession()
      .then((session) => {
        if (alive) setCheck(session ? 'signed_in' : 'signed_out');
      })
      .catch(() => {
        if (alive) setCheck('signed_out');
      });
    return () => {
      alive = false;
    };
  }, []);

  if (check === 'checking') return <p className="as-sm as-muted">{t('noAccess.checking')}</p>;
  if (check === 'signed_out') return <Navigate to="/login" replace />;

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
