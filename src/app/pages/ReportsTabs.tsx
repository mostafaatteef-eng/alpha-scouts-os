import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ReportKind } from '../../core/reports';
import './reports.css';

/**
 * One menu entry, five reports behind it.
 *
 * The bar is drawn from the server's answer (`report_filters`, 0139) about which report areas this account holds, so a
 * tab is never shown to a person the function behind it would refuse. The paths are written out here rather than built
 * from the kind, because a route the product cannot name is a route nothing can link to.
 */
export const REPORT_TABS: { kind: ReportKind; to: string; labelKey: string }[] = [
  { kind: 'attendance', to: '/admin/reports', labelKey: 'reports.tabs.attendance' },
  { kind: 'fees', to: '/admin/reports/fees', labelKey: 'reports.tabs.fees' },
  { kind: 'progression', to: '/admin/reports/progression', labelKey: 'reports.tabs.progression' },
  { kind: 'activities', to: '/admin/reports/activities', labelKey: 'reports.tabs.activities' },
  { kind: 'library', to: '/admin/reports/library', labelKey: 'reports.tabs.library' },
];

export function ReportsTabs({ open }: { open: ReportKind[] }) {
  const { t } = useTranslation();
  return (
    <nav className="rp-tabs" aria-label={t('reports.tabs.label')}>
      {REPORT_TABS.filter((tab) => open.includes(tab.kind)).map((tab) => (
        <NavLink
          key={tab.kind}
          to={tab.to}
          end={tab.kind === 'attendance'}
          className={({ isActive }) => `rp-tab${isActive ? ' is-on' : ''}`}
        >{t(tab.labelKey)}</NavLink>
      ))}
    </nav>
  );
}
