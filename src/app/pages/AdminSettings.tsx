import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { KeyRound, UserRound } from 'lucide-react';
import { getAuthProvider } from '../../core/auth';
import { getPeopleRepository } from '../../core/people';
import { PortalHome } from './PortalHome';

/**
 * «الإعداد»: the signed-in account's own file, above the portal home the address used to draw.
 *
 * The owner's decision (2026-12-30): a staff account has no profile page of its own, and the way to change the
 * password moved out of the header. So the one place a person can read who they are signed in as - and change the
 * password they signed in with - is here. The card names the account from the session's own metadata, and the login
 * code is shown as the code: a generated login address is not a name anybody reads.
 *
 * Nothing else is offered. This is not a profile screen with editable fields; a field the server would refuse is a
 * field that teaches the person the product is broken.
 */
type AccountState =
  | { kind: 'loading' }
  | { kind: 'ready'; name: string | null; loginCode: string | null }
  | { kind: 'failed' };

export function AdminSettings() {
  const { t } = useTranslation();
  // Three endings, stated: the card used to draw «—» while the read was still running and again when it failed, and
  // «—» already means "this account has no login code". A person who sees it cannot tell which of the three they are in.
  const [state, setState] = useState<AccountState>({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const provider = getAuthProvider();
      if (!provider.getAccount) {
        if (alive) setState({ kind: 'failed' });
        return;
      }
      const [found, session] = await Promise.all([provider.getAccount(), provider.getSession()]);
      if (!alive) return;
      if (!found) {
        setState({ kind: 'failed' });
        return;
      }
      // The login code is not in the session's metadata for every account (the owner's has none), so it is read from
      // the directory the accounts screen reads - the same row, the same code. «—» would be a claim that there is no
      // code, and there is one.
      let loginCode = found.loginCode ?? null;
      if (!loginCode && session) {
        const people = await getPeopleRepository().list();
        if (!alive) return;
        if (people.ok) {
          const row = people.rows.find((candidate) => candidate.userId === session.userId);
          loginCode = row?.loginCode ?? null;
        }
      }
      setState({ kind: 'ready', name: found.name, loginCode });
    })();
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="as-stack">
      <h1 className="as-h1">{t('settings.title')}</h1>

      <section className="as-card">
        <div className="as-card__body as-stack">
          <h2 className="as-h2">
            <UserRound size={16} aria-hidden="true" /> {t('settings.profile.title')}
          </h2>
          <div className="as-stack">
            {state.kind === 'loading' ? (
              <p className="as-sm as-muted" aria-live="polite">{t('settings.profile.loading')}</p>
            ) : null}
            {state.kind === 'failed' ? (
              <p className="as-error-text" role="alert">{t('settings.profile.failed')}</p>
            ) : null}
            {state.kind === 'ready' ? (
              <>
                <p className="as-sm">
                  {t('settings.profile.name')}: <strong>{state.name ?? '—'}</strong>
                </p>
                <p className="as-sm">
                  {t('settings.profile.code')}: <strong dir="ltr">{state.loginCode ?? '—'}</strong>
                </p>
              </>
            ) : null}
          </div>
          <Link className="as-btn as-btn--primary" to="/change-password">
            <KeyRound size={15} aria-hidden="true" /> {t('actions.changePassword')}
          </Link>
        </div>
      </section>

      <PortalHome portal="admin" />
    </div>
  );
}
