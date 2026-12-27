import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One entry in the menu, five screens behind it: the plans, the members' subscriptions, the invoices, recording a
 * payment, and what is still owed.
 *
 * The tab bar is the area's own, so a person who may read money but not write it still finds every read screen and no
 * write screen. Every path here is a path the menu can point at, which is what the "a screen needs a way in" test asks
 * for.
 */
const TABS: AreaTab[] = [
  { key: 'plans', to: '/admin/finance', labelKey: 'fees.tabs.plans', capability: null },
  { key: 'subscriptions', to: '/admin/finance/subscriptions', labelKey: 'fees.tabs.subscriptions', capability: null },
  { key: 'invoices', to: '/admin/finance/invoices', labelKey: 'fees.tabs.invoices', capability: null },
  { key: 'payment', to: '/admin/finance/payment', labelKey: 'fees.tabs.payment', capability: null },
  { key: 'arrears', to: '/admin/finance/arrears', labelKey: 'fees.tabs.arrears', capability: null },
];

export function FinanceTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/finance/subscriptions')
    ? 'subscriptions'
    : pathname.startsWith('/admin/finance/invoices')
      ? 'invoices'
      : pathname.startsWith('/admin/finance/payment')
        ? 'payment'
        : pathname.startsWith('/admin/finance/arrears')
          ? 'arrears'
          : 'plans';

  return <AreaTabs labelKey="fees.tabs.label" tabs={TABS} active={active} />;
}
