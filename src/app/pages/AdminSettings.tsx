import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { KeyRound, UserRound } from 'lucide-react';
import { getAuthProvider } from '../../core/auth';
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
export function AdminSettings() {
  const { t } = useTranslation();
  const [account, setAccount] = useState<{ name: string | null; loginCode: string | null } | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const provider = getAuthProvider();
      if (!provider.getAccount) return;
      const found = await provider.getAccount();
      if (!alive || !found) return;
      setAccount({ name: found.name, loginCode: found.loginCode ?? null });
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
            <p className="as-sm">
              {t('settings.profile.name')}: <strong>{account?.name ?? '—'}</strong>
            </p>
            <p className="as-sm">
              {t('settings.profile.code')}: <strong dir="ltr">{account?.loginCode ?? '—'}</strong>
            </p>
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
