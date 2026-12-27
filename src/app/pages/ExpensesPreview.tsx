/** Development harness for the expenses screen: the real screen over the module's fixed money. */
import { setFinanceRepository } from '../../core/finance';
import { createExpensesFixture } from './expensesFixture';
import { Expenses } from './Expenses';

export function ExpensesPreview() {
  setFinanceRepository(createExpensesFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Expenses />
    </div>
  );
}
