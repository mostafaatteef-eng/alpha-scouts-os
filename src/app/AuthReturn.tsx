import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { getAuthProvider } from '../core/auth';
import { takeReturnRoute } from '../core/auth/urls';
import './auth-return.css';

/** The provider's own words, when it came back with a failure instead of a code. */
function providerError(): string | null {
  const search = new URLSearchParams(window.location.search);
  const fromQuery = search.get('error_description') ?? search.get('error');
  if (fromQuery) return fromQuery;
  const hash = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''));
  return hash.get('error_description') ?? hash.get('error');
}

/** Drops the one-time provider parameters so a reload cannot replay an expired code. */
function stripProviderParams(): void {
  const url = new URL(window.location.href);
  for (const key of ['code', 'state', 'error', 'error_description']) url.searchParams.delete(key);
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

/**
 * The provider return.
 *
 * Google sends the browser back to the site root with `?code=…`, and the root is the public page —
 * outside the application shell, so nothing there asked the auth provider for a session. The code was
 * therefore never exchanged: the visitor was signed in at the provider and a stranger on the site, and
 * the only clue was a URL parameter nobody read.
 *
 * This component is mounted on that return. Creating the provider is what builds the Supabase client,
 * and the client is what exchanges the code; from there the session arrives either through the
 * subscription or on a poll, because the exchange is asynchronous and may finish after the first ask.
 * A failure is shown on the page — an expired code and a cancelled consent are different sentences, and
 * neither is a silent landing back on the home page.
 */
export function AuthReturn({ timeoutMs = 12000, pollMs = 400 }: { timeoutMs?: number; pollMs?: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const provider = getAuthProvider();
    if (!provider.isConfigured) {
      setFailure(t('authReturn.notConfigured'));
      return;
    }

    const reported = providerError();
    if (reported) {
      setFailure(reported);
      return;
    }

    let alive = true;
    let settled = false;

    const finish = () => {
      if (!alive || settled) return;
      settled = true;
      const intended = takeReturnRoute() ?? '/admin';
      stripProviderParams();
      navigate(intended, { replace: true });
    };

    const unsubscribe = provider.onSessionChange((session) => {
      if (alive && session) finish();
    });

    const deadline = Date.now() + timeoutMs;
    const timeout = setTimeout(() => {
      if (alive && !settled) {
        settled = true;
        setFailure(t('authReturn.timeout'));
      }
    }, timeoutMs);
    const poll = async () => {
      while (alive && !settled && Date.now() < deadline) {
        const session = await provider.getSession().catch(() => null);
        if (!alive || settled) return;
        if (session) {
          finish();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
      if (alive && !settled) {
        settled = true;
        setFailure(t('authReturn.timeout'));
      }
    };
    void poll();

    return () => {
      alive = false;
      clearTimeout(timeout);
      unsubscribe();
    };
    // Mount only: the return is a single page load, not a state to re-enter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  if (failure) {
    return (
      <main className="ar-page" data-testid="auth-return-failed">
        <div className="ar-card">
          <h1 className="ar-title">{t('authReturn.failedTitle')}</h1>
          <p className="ar-body">{failure}</p>
          <p className="ar-hint">{t('authReturn.failedHint')}</p>
          <Link className="as-btn as-btn--primary" to="/login">
            {t('authReturn.action')}
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="ar-page" data-testid="auth-return-working">
      <div className="ar-card">
        <h1 className="ar-title">{t('authReturn.title')}</h1>
        <p className="ar-body">{t('authReturn.body')}</p>
      </div>
    </main>
  );
}
