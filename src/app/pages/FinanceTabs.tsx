import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One entry in the menu, four screens behind it: the members' subscriptions, the invoices, recording a payment, and
 * what is still owed.
 *
 * The owner's decision of 2026-12-28 removed the plans tab: there is no «خطط» concept in the money area any more. What
 * a subscription costs is set on its type, and the types are edited inside the subscriptions screen itself
 * (`FeesTypes`), so the officer still sets the monthly fee and the activity fee — they are just not a separate subject.
 *
 * Every path here is a path the menu can point at, which is what the "a screen needs a way in" test asks for.
 */
const TABS: AreaTab[] = [
  { key: 'subscriptions', to: '/admin/finance', labelKey: 'fees.tabs.subscriptions', capability: null },
  { key: 'invoices', to: '/admin/finance/invoices', labelKey: 'fees.tabs.invoices', capability: null },
  { key: 'payment', to: '/admin/finance/payment', labelKey: 'fees.tabs.payment', capability: null },
  { key: 'arrears', to: '/admin/finance/arrears', labelKey: 'fees.tabs.arrears', capability: null },
];

export function FinanceTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/finance/invoices')
    ? 'invoices'
    : pathname.startsWith('/admin/finance/payment')
      ? 'payment'
      : pathname.startsWith('/admin/finance/arrears')
        ? 'arrears'
        : 'subscriptions';

  return <AreaTabs labelKey="fees.tabs.label" tabs={TABS} active={active} />;
}
