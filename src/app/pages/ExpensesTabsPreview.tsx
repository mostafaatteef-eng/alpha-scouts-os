import { ExpensesTabs } from './ExpensesTabs';
import { ExpensesPreview } from './ExpensesPreview';
import './area-tabs.css';

/** The money area as the route draws it: the tab bar over the expenses screen. Fixture data, not a live read. */
export function ExpensesTabsPreview() {
  return (
    <div className="aa-area">
      <ExpensesTabs />
      <ExpensesPreview />
    </div>
  );
}
