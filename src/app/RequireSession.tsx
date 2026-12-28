import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LockKeyhole } from 'lucide-react';
import { getAuthProvider } from '../core/auth';
import { getAccountsRepository } from '../core/accounts';
import { hasReturnRoute, isProviderReturn, rememberReturnRoute, takeReturnRoute } from '../core/auth/urls';

type Gate = 'checking' | 'open' | 'signed_out' | 'mfa_required' | 'mfa_error' | 'password_change_required';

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
  // The path this gate was opened on. It is captured once on purpose: after the gate restores the
  // remembered route, the location changes, and a check that re-ran on that change would ask for a
  // session again and drop the visitor back to the sign-in wall on the page they just reached.
  const openedAt = useRef(`${location.pathname}${location.search}`);

  const restore = useCallback(() => {
    const intended = takeReturnRoute();
    const [openedPath] = openedAt.current.split('?');
    if (intended && intended !== openedPath) navigate(intended, { replace: true });
  }, [navigate]);

  useEffect(() => {
    const provider = getAuthProvider();
    if (!provider.isConfigured) {
      setGate('open');
      return;
    }
    let alive = true;
    const returning = isProviderReturn();
    let generation = 0;
    const signedOut = () => {
      if (!returning && !hasReturnRoute()) rememberReturnRoute(`#${openedAt.current}`);
      setGate('signed_out');
    };

    const acceptSession = async (version: number) => {
      try {
        if (await provider.requiresMfa()) {
          const assurance = await provider.getMfaStatus();
          if (assurance.currentLevel !== 'aal2') {
            if (!hasReturnRoute()) rememberReturnRoute(`#${openedAt.current}`);
            if (alive && version === generation) setGate('mfa_required');
            return;
          }
        }
        if (alive && version === generation) {
          // A temporary password must be replaced before anything else. Only a staff account carries the flag, so a
          // member or a guardian is unaffected; a read that fails opens the gate rather than locking the person out of
          // an application they are entitled to use.
          try {
            const state = await getAccountsRepository().passwordState();
            if (state.ok && state.value.mustChange) {
              if (alive && version === generation) setGate('password_change_required');
              return;
            }
          } catch {
            // Fall through: the change screen is reachable on its own, and a read failure is not a reason to block.
          }
          restore();
          setGate('open');
        }
      } catch {
        // A privileged session is never allowed through when its server-side MFA requirement cannot be checked.
        if (alive && version === generation) setGate('mfa_error');
      }
    };

    const unsubscribe = provider.onSessionChange((session) => {
      if (!alive) return;
      generation += 1;
      const version = generation;
      if (session) void acceptSession(version);
      else signedOut();
    });
    const initialGeneration = generation;
    void provider.getSession().then((session) => {
      if (!alive || generation !== initialGeneration) return;
      if (session) void acceptSession(initialGeneration);
      else signedOut();
    }).catch(() => {
      if (alive && generation === initialGeneration) signedOut();
    });

    return () => {
      alive = false;
      unsubscribe();
    };
    // Mount only: the session is watched by the subscription above, not re-asked on navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restore]);

  if (gate === 'checking') {
    return <p className="as-sm as-muted">{t('gate.checking')}</p>;
  }

  if (gate === 'password_change_required') {
    // The screen itself must render, or the redirect would send the person in circles.
    if (location.pathname === '/change-password') return <>{children}</>;
    return <Navigate to="/change-password" replace />;
  }
  if (gate === 'open') return <>{children}</>;
  if (gate === 'mfa_required' || gate === 'mfa_error') return <Navigate to="/mfa" replace />;

  return (
    <div className="as-state" data-testid="sign-in-required">
      <LockKeyhole aria-hidden="true" className="as-state__icon" />
      <div className="as-state__title">{t('gate.title')}</div>
      <p className="as-state__body">{t('gate.body')}</p>
      <Link className="as-btn as-btn--primary" to="/login">
        {t('gate.action')}
      </Link>
      <Link className="as-sm as-link" to="/" data-testid="gate-back-home">{t('gate.backHome')}</Link>
    </div>
  );
}
