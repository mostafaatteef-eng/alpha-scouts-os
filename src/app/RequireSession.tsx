import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LockKeyhole } from 'lucide-react';
import { getAuthProvider } from '../core/auth';
import { rememberReturnRoute, takeReturnRoute } from '../core/auth/urls';

type Gate = 'checking' | 'open' | 'signed_out';

/**
 * Session gate for the protected area.
 *
 * A protected route opened without a session says so and offers the way in. It must never
 * fall through to "page not found": a visitor who follows a link from outside reads that as
 * a broken site, and a real 404 then carries no meaning.
 *
 * When no auth provider is configured at all (a preview build), the gate opens: each screen
 * then reports its own honest not-connected state, which is more useful than a sign-in wall
 * in front of a build that cannot sign anyone in.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [gate, setGate] = useState<Gate>('checking');

  useEffect(() => {
    const provider = getAuthProvider();
    if (!provider.isConfigured) {
      setGate('open');
      return;
    }
    let alive = true;
    void provider.getSession().then((session) => {
      if (!alive) return;
      if (!session) {
        // Remember where the visitor was, so signing in returns them here, not to the home page.
        rememberReturnRoute(`#${location.pathname}${location.search}`);
        setGate('signed_out');
        return;
      }
      // Coming back from the provider: restore the route the visitor originally wanted.
      const intended = takeReturnRoute();
      if (intended && intended !== location.pathname) {
        navigate(intended, { replace: true });
      }
      setGate('open');
    });
    return () => {
      alive = false;
    };
  }, [location.pathname, location.search, navigate]);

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
