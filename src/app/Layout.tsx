import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Menu, Search } from 'lucide-react';
import { applyDocumentLocale, type Locale } from './i18n';
import { PORTALS, type PortalId } from './portals';

export type Theme = 'light' | 'dark';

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
  const [theme, setTheme] = useState<Theme>('light');
  const locale: Locale = i18n.language === 'en' ? 'en' : 'ar';
  const portal = PORTALS[portalForPath(location.pathname)];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((c) => (c === 'light' ? 'dark' : 'light')), []);
  const toggleLocale = useCallback(() => {
    const next: Locale = locale === 'ar' ? 'en' : 'ar';
    void i18n.changeLanguage(next);
    applyDocumentLocale(next);
  }, [i18n, locale]);

  return (
    <div className="as-shell as-root">
      <aside className="as-sidebar">
        <div className="as-brand">
          <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt="Alpha Scouts" />
          <div>
            <div className="as-brand__name">{t('app.name')}</div>
            <div className="as-brand__sub">{t(portal.labelKey)}</div>
          </div>
        </div>
        <nav className="as-nav" aria-label={t(portal.labelKey)}>
          {portal.nav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.key} to={item.path} end className="as-nav__item">
                <Icon aria-hidden="true" />
                {t(item.labelKey)}
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="as-main">
        <header className="as-topbar">
          <button className="as-btn as-btn--icon as-btn--ghost" type="button" aria-label={t(portal.labelKey)}>
            <Menu width={18} height={18} aria-hidden="true" />
          </button>
          <div className="as-search">
            <Search width={16} height={16} aria-hidden="true" />
            <input className="as-input" placeholder={t('nav.members')} aria-label={t('nav.members')} />
          </div>
          <span className="as-topbar__spacer" />
          <button className="as-btn as-btn--sm" type="button" onClick={toggleLocale}>
            {locale === 'ar' ? t('actions.toggleLanguage') : t('actions.toggleLanguageAr')}
          </button>
          <button className="as-btn as-btn--sm" type="button" onClick={toggleTheme}>
            {theme === 'light' ? t('actions.toggleTheme') : t('actions.toggleThemeLight')}
          </button>
          <button className="as-btn as-btn--icon" type="button" aria-label={t('app.name')}>
            <Bell width={18} height={18} aria-hidden="true" />
          </button>
        </header>
        <main className="as-content">
          <Outlet />
        </main>
        <nav className="as-mobilebar" aria-label={t(portal.labelKey)}>
          {portal.nav.slice(0, 4).map((item) => {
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
