import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LockKeyhole } from 'lucide-react';
import { getAuthProvider } from '../core/auth';
import { hasReturnRoute, isProviderReturn, rememberReturnRoute, takeReturnRoute } from '../core/auth/urls';

type Gate = 'checking' | 'open' | 'signed_out';

/**
 * Session gate for the protected area.
 *
 * A protected route opened without a session says so and offers the way in. It must never fall
 * through to "page not found": a visitor who follows a link from outside reads that as a broken
 * site, and a real 404 then carries no meaning.
 *
 * The gate listens for the session rather than asking once. An OAuth return finishes its code
 * exchange asynchronously, so the first `getSession()` can legitimately be null for a moment;
 * asking once and giving up is what lost the visitor's intended route.
 *
 * When no auth provider is configured at all (a preview build), the gate opens: each screen then
 * reports its own honest state, which is more useful than a sign-in wall in front of a build that
 * cannot sign anyone in.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [gate, setGate] = useState<Gate>('checking');

  const restore = useCallback(() => {
    const intended = takeReturnRoute();
    if (intended && intended !== location.pathname) navigate(intended, { replace: true });
  }, [location.pathname, navigate]);

  useEffect(() => {
    const provider = getAuthProvider();
    if (!provider.isConfigured) {
      setGate('open');
      return;
    }
    let alive = true;
    const returning = isProviderReturn();

    void provider.getSession().then((session) => {
      if (!alive) return;
      if (session) {
        restore();
        setGate('open');
        return;
      }
      // Remember where the visitor was - but never overwrite an already remembered route, and
      // never on a provider return: that first pass lands on the portal root before the session
      // exists, and writing there is what replaced the intended page with /admin.
      if (!returning && !hasReturnRoute()) {
        rememberReturnRoute(`#${location.pathname}${location.search}`);
      }
      setGate('signed_out');
    });

    const unsubscribe = provider.onSessionChange((session) => {
      if (!alive || !session) return;
      restore();
      setGate('open');
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [location.pathname, location.search, restore]);

  if (gate === 'checking') {
    return <p className="as-sm as-muted">{t('gate.checking')}</p>;
  }

  if (gate === 'open') return <>{children}</>;

  return (
    <div className="as-state" data-testid="sign-in-required">
      <LockKeyhole aria-hidden="true" className="as-state__icon" />
      <div className="as-state__title">{t('gate.title')}</div>
      <p className="as-state__body">{t('gate.body')}</p>
      <Link className="as-btn as-btn--primary" to="/login">
        {t('gate.action')}
      </Link>
    </div>
  );
}
