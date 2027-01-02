import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Grid2x2, Monitor, Moon, Sun } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getAuthProvider } from '../core/auth';
import { forgetReturnRoute } from '../core/auth/urls';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { BuildWatcher } from './BuildWatcher';
import { LanguageCurtain } from './components/LanguageCurtain';
import { NotificationBell } from './components/NotificationBell';
import { ScreenBoundary } from './ScreenBoundary';
import { applyDocumentLocale, type Locale } from './i18n';
import { PORTALS, splitBar, type PortalId } from './portals';
import { getPresenceRepository } from '../core/presence';
import { useCapabilities } from './useCapabilities';
import { useEnterOnce } from './useEnterOnce';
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
  // The phone's bar shows four areas and a way to the rest. A horizontally scrolling bar keeps every link reachable
  // in the DOM, and still hides the ones off the edge: on a 320 screen the fifth entry is invisible, and nothing says
  // there is more. The sheet is the affordance the scrollbar never was.
  const [moreOpen, setMoreOpen] = useState(false);
  // Whether the sheet is taller than the screen it opened on. A list cut at the edge with no sign of more reads as a
  // list that ended: the last card has to be either fully visible or clearly announced by a fade.
  const [sheetScrollable, setSheetScrollable] = useState(false);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!moreOpen || !sheet) {
      setSheetScrollable(false);
      return;
    }
    const measure = () => setSheetScrollable(sheet.scrollHeight > sheet.clientHeight + 1);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [moreOpen]);
  // The presence pulse: the shell says "this account is here" when the app loads and every two minutes after, and
  // stops while the tab is hidden — a tab nobody is looking at is not somebody using the system. The call is silent by
  // design: a pulse that failed is not something a reader acts on, so it never raises anything on screen.
  useEffect(() => {
    const presence = getPresenceRepository();
    if (!presence.isConfigured) return;
    let timer: number | null = null;
    const beat = () => { void presence.touch(); };
    const start = () => {
      if (timer !== null) return;
      beat();
      timer = window.setInterval(beat, 120_000);
    };
    const stop = () => {
      if (timer === null) return;
      window.clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') start();
      else stop();
    };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const [deviceIsDark, setDeviceIsDark] = useState(() => systemPrefersDark(window));
  const theme = resolveTheme(preference, deviceIsDark);
  const navigate = useNavigate();
  const [account, setAccount] = useState<{ email: string | null; name: string | null; loginCode?: string | null } | null>(null);
  const auth = getAuthProvider();
  const locale: Locale = i18n.language === 'en' ? 'en' : 'ar';
  const portal = PORTALS[portalForPath(location.pathname)];
  // One answer from the server decides what the menu offers (0075): a link the person cannot use is not rendered.
  const capabilities = useCapabilities();
  // The content rises once per screen, on the first visit in this session (motion.css).
  const enter = useEnterOnce();
  const hasCapability = (capability?: string) => Boolean(capability && capabilities[capability]);
  const visible = portal.nav.filter((item) => item.screen && (!item.capability || hasCapability(item.capability)));
  const { bar: barItems, overflow } = splitBar(portal.nav, hasCapability);


  // Layout review only, and never in a production build: `#/dev/organization?account=someone@example.com` puts a long
  // identity in the header so the bar can be judged at 320 and 390 without a backend. The session effect above is
  // untouched — this only supplies what it would have supplied.
  const reviewAccount = import.meta.env.DEV
    ? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('account')
    : null;
  // The harness passes the person's name, because that is what the bar draws now: an address is never shown.
  const shownAccount = reviewAccount ? { email: null, name: reviewAccount, loginCode: null } : account;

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
      // The remembered route belongs to the session that was interrupted, not to the browser: keeping it sent the
      // next account to sign in here into the previous account's portal.
      forgetReturnRoute();
      setAccount(null);
      navigate('/login', { replace: true });
    });
  }, [auth, navigate]);

  const toggleTheme = useCallback(() => setPreference((current) => nextPreference(current)), []);
  const [switchingLanguage, setSwitchingLanguage] = useState(false);
  const toggleLocale = useCallback(() => {
    const next: Locale = locale === 'ar' ? 'en' : 'ar';
    // The curtain goes up before the tree rebuilds: raising it in the same tick as `changeLanguage` drew it after the
    // redraw it exists to cover, which is the flash the owner asked to have covered.
    setSwitchingLanguage(true);
    requestAnimationFrame(() => {
      void i18n.changeLanguage(next).finally(() => {
        applyDocumentLocale(next);
        window.setTimeout(() => setSwitchingLanguage(false), 240);
      });
    });
  }, [i18n, locale]);

  return (
    <div className="as-shell as-root">
      <LanguageCurtain show={switchingLanguage} />
      <aside className="as-sidebar">
        <div className="as-brand">
          <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.webp`} alt={t('app.name')} />
          <div>
            <div className="as-brand__name">{t('app.name')}</div>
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
          {/* No menu button and no global search field: neither does anything, and a control that looks live but is
              not is worse than no control. The bell returned with 0270, because the behaviour behind it exists now:
              a real count from the person's own rows. */}
          {/* On a phone the sidebar is gone, so the bar carries the mark: a row of buttons over an empty corner
              reads as a bar that lost its left half. */}
          <img className="as-topbar__mark" src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.webp`} alt="" aria-hidden="true" />
          <span className="as-topbar__spacer" />
          {shownAccount ? <NotificationBell /> : null}
          <button className="as-btn as-btn--sm" type="button" onClick={toggleLocale}>
            {locale === 'ar' ? t('actions.toggleLanguage') : t('actions.toggleLanguageAr')}
          </button>
          {/* The button says which mode is in force, including "follow the device", and the icon says what the
              next press will do. A two-state button cannot express the third state, so it never names it. */}
          <button
            className="as-btn as-btn--sm as-theme-btn"
            type="button"
            onClick={toggleTheme}
            // The button is an icon: the owner asked for no label in the bar. The icon says which mode is in force
            // and the accessible name says both what it is and what pressing it does, so nothing is lost to a screen
            // reader - and `title` keeps it readable on hover.
            aria-label={`${t(THEME_LABEL[preference])} — ${t('actions.themeChange')}`}
            data-theme-preference={preference}
            title={t('actions.themeChange')}
          >
            {preference === 'system' ? <Monitor size={14} aria-hidden="true" /> : null}
            {preference === 'light' ? <Sun size={14} aria-hidden="true" /> : null}
            {preference === 'dark' ? <Moon size={14} aria-hidden="true" /> : null}
          </button>
          {shownAccount ? (
            <div className="as-account" data-testid="account">
              {/* The address is the first thing to give way: it truncates, and on a phone it steps out of the bar
                  entirely. The buttons never wrap and never shrink — a control that moved to its own line reads as a
                  second toolbar. */}
              {/* The bar carries the person, not their login address: the generated addresses are long, look alike, and
                  are not something anyone reads as a name. The name comes from the session's own metadata; when an
                  account has none, the login code is shown instead of the address, and the address lives on the account
                  page where "which login am I on" is answered. A long Arabic name wraps rather than truncating. */}
              {(() => {
                // Never an address. The provider already refuses to return one as a name, and this refuses to draw
                // one: the header answers "who am I signed in as", and a generated login address is not an answer
                // anyone reads - it is the defect the owner photographed at 15:36 on #/leader/awards.
                const identity = shownAccount.name ?? shownAccount.loginCode ?? '';
                if (identity === '' || identity.includes('@')) return null;
                return (
                  <span className="as-xs as-account__id" title={identity}>
                    {identity}
                  </span>
                );
              })()}
              <button className="as-btn as-btn--sm" type="button" onClick={signOut}>
                {t('actions.signOut')}
              </button>
            </div>
          ) : auth.isConfigured ? (
            <Link className="as-btn as-btn--sm as-btn--primary" to="/login" data-testid="sign-in-link">
              {t('gate.action')}
            </Link>
          ) : null}
        </header>
        <BuildWatcher />
        <main className="as-content" data-enter={enter ? '1' : undefined}>
          <ScreenBoundary>
            <Outlet />
          </ScreenBoundary>
        </main>
        <nav className="as-mobilebar" aria-label={t(portal.labelKey)}>
          {/* Four areas in the bar, the rest behind «المزيد». The bar used to carry every item and scroll sideways,
              which kept them all in the DOM and still left the fifth one off a 320 screen with no sign that more
              existed — an area nobody can find is an area nobody has. */}
          {barItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.key} to={item.path} end>
                <Icon width={18} height={18} aria-hidden="true" />
                {t(item.labelKey)}
              </NavLink>
            );
          })}
          {overflow.length > 0 ? (
            <button
              type="button"
              className="as-mobilebar__more"
              aria-expanded={moreOpen}
              aria-controls="as-more-sheet"
              data-testid="mobile-more"
              onClick={() => setMoreOpen(true)}
            >
              <Grid2x2 width={18} height={18} aria-hidden="true" />
              {t('nav.more')}
            </button>
          ) : null}
        </nav>
        {moreOpen && overflow.length > 0 ? (
          <div className="as-sheet__scrim" onClick={() => setMoreOpen(false)}>
            <div
              id="as-more-sheet"
              ref={sheetRef}
              className="as-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={t('nav.moreTitle')}
              data-testid="mobile-more-sheet"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="as-sheet__head">
                <strong>{t('nav.moreTitle')}</strong>
                <button type="button" className="as-btn as-btn--sm" onClick={() => setMoreOpen(false)}>
                  {t('actions.close')}
                </button>
              </div>
              {sheetScrollable ? <div className="as-sheet__fade" aria-hidden="true" /> : null}
              <div className="as-sheet__grid">
                {overflow.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink key={item.key} to={item.path} end onClick={() => setMoreOpen(false)}>
                      <Icon width={20} height={20} aria-hidden="true" />
                      <span>{t(item.labelKey)}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
