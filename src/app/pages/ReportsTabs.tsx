import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ReportKind } from '../../core/reports';
import { areaBase } from '../portalBase';
import './reports.css';

/**
 * One menu entry, five reports behind it.
 *
 * The bar is drawn from the server's answer (`report_filters`, 0139) about which report areas this account holds, so a
 * tab is never shown to a person the function behind it would refuse. The paths are written out here rather than built
 * from the kind, because a route the product cannot name is a route nothing can link to.
 */
export const reportTabs = (base: string): { kind: ReportKind; to: string; labelKey: string }[] => [
  { kind: 'attendance', to: `${base}/reports`, labelKey: 'reports.tabs.attendance' },
  { kind: 'fees', to: `${base}/reports/fees`, labelKey: 'reports.tabs.fees' },
  { kind: 'progression', to: `${base}/reports/progression`, labelKey: 'reports.tabs.progression' },
  { kind: 'activities', to: `${base}/reports/activities`, labelKey: 'reports.tabs.activities' },
];

export function ReportsTabs({ open }: { open: ReportKind[] }) {
  const { t } = useTranslation();
  const base = areaBase(useLocation().pathname);
  // Money is the administration's report. The leader's area keeps attendance, progression and activities; fees is not
  // offered there, because the read behind it is answered at "any scope" and its rows are not narrowed to the leader's
  // unit (measured 2026-12-31: `app.report_run` filters by the chosen unit, not by the caller's). Withdrawing the
  // screen is the honest fix until that read is scoped.
  const offered = (kind: ReportKind) => open.includes(kind) && !(kind === 'fees' && base.includes('/leader'));
  return (
    <nav className="rp-tabs" aria-label={t('reports.tabs.label')}>
      {reportTabs(base).filter((tab) => offered(tab.kind)).map((tab) => (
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
