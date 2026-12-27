import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One entry in the menu, three screens behind it: what was spent, the shops it was paid to, and the month's plan
 * against its spending.
 *
 * Every tab is the area's own, so an account that reached the spending area sees all three. What each screen lets the
 * person do inside it is the module's own answer (`app.finance_capabilities`, 0103): a reader sees the figures and no
 * button that writes.
 */
const TABS: AreaTab[] = [
  { key: 'expenses', to: '/admin/expenses', labelKey: 'finance.tabs.expenses', capability: null },
  { key: 'suppliers', to: '/admin/expenses/suppliers', labelKey: 'finance.tabs.suppliers', capability: null },
  { key: 'budget', to: '/admin/expenses/budget', labelKey: 'finance.tabs.budget', capability: null },
];

export function ExpensesTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/expenses/suppliers')
    ? 'suppliers'
    : pathname.startsWith('/admin/expenses/budget')
      ? 'budget'
      : 'expenses';

  return <AreaTabs labelKey="finance.tabs.label" tabs={TABS} active={active} />;
}
