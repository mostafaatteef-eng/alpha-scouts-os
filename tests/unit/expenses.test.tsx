import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { fromMinor, setFinanceRepository, toMinor } from '../../src/core/finance';
import { createExpensesFixture } from '../../src/app/pages/expensesFixture';
import { Expenses } from '../../src/app/pages/Expenses';
import { ExpensesBudget } from '../../src/app/pages/ExpensesBudget';

/**
 * The money screens over a fixed module.
 *
 * Three things are asserted, and they are the three that were wrong somewhere else in this project first:
 *  * the total is the server's, printed in pounds from whole piastres;
 *  * a heading with no plan says «مش معروف» and not zero;
 *  * an account that may read but not write is offered no button that writes.
 */
afterEach(() => setFinanceRepository(null));

beforeAll(async () => {
  await initI18n('ar');
});

describe('the money screens', () => {
  it('turns what was typed in pounds into whole piastres, with string arithmetic', () => {
    expect(toMinor('1250.5')).toBe('125050');
    expect(toMinor('1250')).toBe('125000');
    expect(toMinor('0.07')).toBe('7');
    // A figure that is not a figure is not read as zero: the server refuses it with a code.
    expect(toMinor('12,5')).toBe('12500');
    expect(toMinor('abc')).toBe('');
    expect(fromMinor('125050')).toBe('1250.50');
    expect(fromMinor('7')).toBe('0.07');
    expect(fromMinor(null)).toBe('');
  });

  it('shows the month total the server computed and the purchases it is made of', async () => {
    setFinanceRepository(createExpensesFixture());
    render(<MemoryRouter><Expenses /></MemoryRouter>);

    expect(await screen.findByText('20 قميص كشافة لمخزن الفرقة')).toBeInTheDocument();
    // 2,400.00 + 1,750.50 + 900.00 — the removed printing receipt is not in it.
    expect(screen.getByText(/5,050\.50/)).toBeInTheDocument();
  });

  it('says a heading is not planned instead of printing zero', async () => {
    setFinanceRepository(createExpensesFixture());
    render(<MemoryRouter><ExpensesBudget /></MemoryRouter>);

    // The printing heading has spending and no plan: the variance is unknown, and it is said in words.
    expect(await screen.findByText('الطباعة')).toBeInTheDocument();
    expect(screen.getAllByText('مش معروف').length).toBeGreaterThan(0);
  });

  it('offers no writing control to an account that may only read', async () => {
    setFinanceRepository(createExpensesFixture({ capabilities: { create: false, update: false, delete: false, budget: false } }));
    render(<MemoryRouter><Expenses /></MemoryRouter>);

    expect(await screen.findByText('20 قميص كشافة لمخزن الفرقة')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /مصروف جديد/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'شيل' })).not.toBeInTheDocument();
  });
});
