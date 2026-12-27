import { Outlet } from 'react-router-dom';
import { ExpensesTabs } from './ExpensesTabs';
import './area-tabs.css';

/**
 * The spending area: the tab bar, then the screen.
 *
 * It sits beside the fees area (`/admin/finance`, M13) and not inside it: money coming in from members and money going
 * out to shops are two subjects, done by two different people, and one tab bar over both would put a treasurer's
 * purchases next to a subscriptions clerk's invoices.
 */
export function ExpensesArea() {
  return (
    <div className="aa-area">
      <ExpensesTabs />
      <Outlet />
    </div>
  );
}
