import { Fragment, useCallback, useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getAuthProvider } from '../core/auth';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { applyDocumentLocale, type Locale } from './i18n';
import { PORTALS, type PortalId } from './portals';
import { useCapabilities } from './useCapabilities';
import {
  applyTheme,
  nextPreference,
  readThemePreference,
  resolveTheme,
  systemPrefersDark,
  writeThemePreference,
  type ThemePreference,
} from '../core/theme';

export type { ResolvedTheme as Theme } from '../core/theme';

const THEME_LABEL: Record<ThemePreference, string> = {
  light: 'actions.themeLight',
  dark: 'actions.themeDark',
  system: 'actions.themeSystem',
};

function portalForPath(pathname: string): PortalId {
  if (pathname.startsWith('/leader')) return 'leader';
  if (pathname.startsWith('/member')) return 'member';
  if (pathname.startsWith('/parent')) return 'parent';
  return 'admin';
}

/** One application shell, four role-scoped areas (see AGENTS.md §2 rules 1-3). */
export function Layout() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const [preference, setPreference] = useState<ThemePreference>(() => readThemePreference(window.localStorage));
  const [deviceIsDark, setDeviceIsDark] = useState(() => systemPrefersDark(window));
  const theme = resolveTheme(preference, deviceIsDark);
  const navigate = useNavigate();
  const [account, setAccount] = useState<{ email: string | null; name: string | null } | null>(null);
  const auth = getAuthProvider();
  const locale: Locale = i18n.language === 'en' ? 'en' : 'ar';
  const portal = PORTALS[portalForPath(location.pathname)];
  // One answer from the server decides what the menu offers (0075): a link the person cannot use is not rendered.
  const capabilities = useCapabilities();
  const visible = portal.nav.filter((item) => item.screen && (!item.capability || capabilities[item.capability]));

  // Layout review only, and never in a production build: `#/dev/organization?account=someone@example.com` puts a long
  // identity in the header so the bar can be judged at 320 and 390 without a backend. The session effect above is
  // untouched — this only supplies what it would have supplied.
  const reviewAccount = import.meta.env.DEV
    ? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('account')
    : null;
  const shownAccount = reviewAccount ? { email: reviewAccount, name: null } : account;

  // The document gets the resolved theme, and the browser's own chrome follows it, so a phone's address bar is not
  // white above a dark page.
  useEffect(() => {
    applyTheme(document, theme);
    writeThemePreference(window.localStorage, preference);
  }, [theme, preference]);

  // "Follow the device" has to keep following it: a laptop that switches at sunset should switch the page too.
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query?.addEventListener) return;
    const onChange = (event: MediaQueryListEvent) => setDeviceIsDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Who is signed in, and a way out. Without this the header never showed an identity, so a
  // visitor could not tell whether they were signed in, or as whom.
  useEffect(() => {
    if (!auth.isConfigured) return;
    let alive = true;
    let generation = 0;
    let currentUser: string | null | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observe = (session: Awaited<ReturnType<typeof auth.getSession>>) => {
      if (!alive || currentUser === (session?.userId ?? null)) return;
      currentUser = session?.userId ?? null;
      const version = ++generation;
      clearTimeout(timer);
      setAccount(null);
      if (!session) return;
      // Defer SDK calls until the auth callback has returned; it may hold the auth lock.
      timer = setTimeout(() => {
        void auth.getAccount?.().then((value) => {
          if (alive && version === generation) setAccount(value ?? null);
        }).catch(() => {
          if (alive && version === generation) {
            currentUser = undefined;
            setAccount(null);
          }
        });
      }, 0);
    };
    const unsubscribe = auth.onSessionChange(observe);
    const initialGeneration = generation;
    void auth.getSession().then((session) => {
      if (generation === initialGeneration) observe(session);
    }).catch(() => { /* the session gate handles authentication failures */ });
    return () => {
      alive = false;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [auth]);

  const signOut = useCallback(() => {
    void auth.signOut().then(() => {
      setAccount(null);
      navigate('/login', { replace: true });
    });
  }, [auth, navigate]);

  const toggleTheme = useCallback(() => setPreference((current) => nextPreference(current)), []);
  const toggleLocale = useCallback(() => {
    const next: Locale = locale === 'ar' ? 'en' : 'ar';
    void i18n.changeLanguage(next);
    applyDocumentLocale(next);
  }, [i18n, locale]);

  return (
    <div className="as-shell as-root">
      <aside className="as-sidebar">
        <div className="as-brand">
          <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt={t('app.name')} />
          <div>
            <div className="as-brand__name">{t('app.name')}</div>
            <div className="as-brand__sub">{t(portal.labelKey)}</div>
          </div>
        </div>
        <nav className="as-nav" aria-label={t(portal.labelKey)}>
          {visible
            .map((item, index, items) => {
              const Icon = item.icon;
              // A heading is emitted where the group changes, and never twice in a row.
              const heading = item.group && item.group !== items[index - 1]?.group ? item.group : null;
              return (
                <Fragment key={item.key}>
                  {heading && <div className="as-nav__group">{t(heading)}</div>}
                  <NavLink to={item.path} end className="as-nav__item">
                    <Icon aria-hidden="true" />
                    {t(item.labelKey)}
                  </NavLink>
                </Fragment>
              );
            })}
        </nav>
      </aside>

      <div className="as-main">
        <header className="as-topbar">
          {/* No menu button, no global search field and no notification bell: none of them did
              anything, and a control that looks live but is not is worse than no control. They
              return when the behaviour behind them exists. */}
          {/* On a phone the sidebar is gone, so the bar carries the mark: a row of buttons over an empty corner
              reads as a bar that lost its left half. */}
          <img className="as-topbar__mark" src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt="" aria-hidden="true" />
          <span className="as-topbar__spacer" />
          <button className="as-btn as-btn--sm" type="button" onClick={toggleLocale}>
            {locale === 'ar' ? t('actions.toggleLanguage') : t('actions.toggleLanguageAr')}
          </button>
          {/* The button says which mode is in force, including "follow the device", and the icon says what the
              next press will do. A two-state button cannot express the third state, so it never names it. */}
          <button
            className="as-btn as-btn--sm as-theme-btn"
            type="button"
            onClick={toggleTheme}
            // The accessible name starts with the visible text: a label that replaces what the button says
            // ("ليلي" read as "تغيير الوضع") is a label that does not match its own control.
            aria-label={`${t(THEME_LABEL[preference])} — ${t('actions.themeChange')}`}
            data-theme-preference={preference}
            title={t('actions.themeChange')}
          >
            {preference === 'system' ? <Monitor size={14} aria-hidden="true" /> : null}
            {preference === 'light' ? <Sun size={14} aria-hidden="true" /> : null}
            {preference === 'dark' ? <Moon size={14} aria-hidden="true" /> : null}
            <span className="as-btn__label">{t(THEME_LABEL[preference])}</span>
          </button>
          {shownAccount ? (
            <div className="as-account" data-testid="account">
              {/* The address is the first thing to give way: it truncates, and on a phone it steps out of the bar
                  entirely. The buttons never wrap and never shrink — a control that moved to its own line reads as a
                  second toolbar. */}
              <bdi dir="ltr" className="as-xs as-muted as-account__id">
                {shownAccount.name ?? shownAccount.email ?? ''}
              </bdi>
              <button className="as-btn as-btn--sm" type="button" onClick={signOut}>
                {t('actions.signOut')}
              </button>
            </div>
          ) : auth.isConfigured ? (
            <Link className="as-btn as-btn--sm as-btn--primary" to="/login" data-testid="sign-in-link">
              {t('gate.action')}
            </Link>
          ) : (
            <span className="as-context" data-testid="preview-mode">
              {t('shell.previewMode')}
            </span>
          )}
        </header>
        <main className="as-content">
          <Outlet />
        </main>
        <nav className="as-mobilebar" aria-label={t(portal.labelKey)}>
          {/* Every item of the portal, not the first four: on a phone the bar scrolls
              horizontally, so nothing becomes unreachable. */}
          {visible.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.key} to={item.path} end>
                <Icon width={18} height={18} aria-hidden="true" />
                {t(item.labelKey)}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
