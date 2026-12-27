/** Development harness for the budget screen: the real screen over the module's fixed month. */
import { setFinanceRepository } from '../../core/finance';
import { createExpensesFixture } from './expensesFixture';
import { ExpensesBudget } from './ExpensesBudget';

export function ExpensesBudgetPreview() {
  setFinanceRepository(createExpensesFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <ExpensesBudget />
    </div>
  );
}
