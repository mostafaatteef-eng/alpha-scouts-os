/** Development harness for the suppliers screen: the real screen over the module's fixed directory. */
import { setFinanceRepository } from '../../core/finance';
import { createExpensesFixture } from './expensesFixture';
import { Suppliers } from './Suppliers';

export function SuppliersPreview() {
  setFinanceRepository(createExpensesFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Suppliers />
    </div>
  );
}
