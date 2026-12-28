import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCertificateCapabilities } from '../useCertificateCapabilities';
import { areaBase } from '../portalBase';
import './certificates.css';

/**
 * One menu entry, three screens: the register, issuing, and the designs.
 *
 * The bar is drawn from the module's own answer (`app.certificate_capabilities`, 0111), not from permission codes read
 * here — a tab the server would refuse is absent from the DOM rather than shown and refused. The paths are the paths:
 * a bookmarked link still lands where it did.
 */
const tabsFor = (base: string) => [
  { key: 'register', to: `${base}/certificates`, labelKey: 'certificates.tabs.register', capability: 'view' as const },
  { key: 'issue', to: `${base}/certificates/new`, labelKey: 'certificates.tabs.issue', capability: 'issue' as const },
  { key: 'designs', to: `${base}/certificates/templates`, labelKey: 'certificates.tabs.designs', capability: 'design' as const },
];

export function CertificatesTabs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const base = areaBase(pathname);
  const capabilities = useCertificateCapabilities();
  const active = pathname.startsWith(`${base}/certificates/new`)
    ? 'issue'
    : pathname.startsWith(`${base}/certificates/templates`)
      ? 'designs'
      : 'register';

  return (
    <nav className="cr-tabs" aria-label={t('certificates.tabs.label')}>
      {tabsFor(base).filter((tab) => capabilities[tab.capability]).map((tab) => (
        <NavLink
          key={tab.key}
          to={tab.to}
          end={tab.key === 'register'}
          className={`cr-tab${active === tab.key ? ' is-on' : ''}`}
          aria-current={active === tab.key ? 'page' : undefined}
        >
          {t(tab.labelKey)}
        </NavLink>
      ))}
    </nav>
  );
}
