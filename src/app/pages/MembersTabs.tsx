import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router-dom';
import './members-tabs.css';

/**
 * One entry in the menu, five screens behind it.
 *
 * The registry, the form, the import, the appointments and the activation codes are all about the same subject, and the
 * menu listed them as five peers — which reads as five different things to learn. They are tabs here, and **every old
 * path still works**: the tab bar is a way of moving between screens, not a new router. A link someone bookmarked, a
 * message someone sent, and the back button all keep landing where they did.
 */
const TABS = [
  { key: 'list', to: '/admin/members', labelKey: 'members.tabs.list' },
  { key: 'new', to: '/admin/members/new', labelKey: 'members.tabs.new' },
  { key: 'import', to: '/admin/members/import', labelKey: 'members.tabs.import' },
  { key: 'appointments', to: '/admin/appointments', labelKey: 'members.tabs.appointments' },
  { key: 'activation', to: '/admin/activation', labelKey: 'members.tabs.activation' },
] as const;

export function MembersTabs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();

  // The edit screen belongs to the registry tab: it is the same list, one row opened.
  const active = pathname.startsWith('/admin/members/new')
    ? 'new'
    : pathname.startsWith('/admin/members/import')
      ? 'import'
      : pathname.startsWith('/admin/appointments')
        ? 'appointments'
        : pathname.startsWith('/admin/activation')
          ? 'activation'
          : 'list';

  return (
    <nav className="mt-bar" aria-label={t('members.tabs.label')}>
      {TABS.map((tab) => (
        <NavLink
          key={tab.key}
          to={tab.to}
          end={tab.key === 'list'}
          className={`mt-tab${active === tab.key ? ' is-on' : ''}`}
          aria-current={active === tab.key ? 'page' : undefined}
        >
          {t(tab.labelKey)}
        </NavLink>
      ))}
    </nav>
  );
}
