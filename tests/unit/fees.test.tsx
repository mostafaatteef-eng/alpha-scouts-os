import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { FeesSubscriptions } from '../../src/app/pages/FeesSubscriptions';
import { FeesTypes } from '../../src/app/pages/FeesTypes';
import { FinanceTabs } from '../../src/app/pages/FinanceTabs';
import { FeesArrears } from '../../src/app/pages/FeesArrears';
import { FeesPayment } from '../../src/app/pages/FeesPayment';
import { makeFeesRepository } from '../../src/app/preview/feesFixtures';
import { fromPiastres, setFeesRepository, toPiastres, type FeesRepository, type FeesWrite } from '../../src/core/fees';

/**
 * The money screens, and the four things they must not do: invent a piastre, show a balance the database did not
 * compute, print a refusal sentence instead of translating the code the server returned, or claim a receipt number
 * before the server issued one.
 */

const at = (ui: React.ReactElement, path = '/admin/finance') =>
  render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

beforeAll(async () => { await initI18n('ar'); });

describe('money is piastres at the boundary', () => {
  it('reads pounds as integer piastres, and refuses a fraction of one', () => {
    expect(toPiastres('250')).toBe('25000');
    expect(toPiastres('250.5')).toBe('25050');
    expect(toPiastres('250.55')).toBe('25055');
    expect(toPiastres('12,5')).toBeNull();
    expect(toPiastres('12.555')).toBeNull();
    expect(toPiastres('')).toBeNull();
    expect(toPiastres('-3')).toBeNull();
  });

  it('writes piastres back as pounds for a form that opens on an amount', () => {
    expect(fromPiastres(25000)).toBe('250');
    expect(fromPiastres(25050)).toBe('250.50');
    expect(fromPiastres(7)).toBe('0.07');
  });
});

/**
 * The subscription types live inside the subscriptions screen now: the owner's decision of 2026-12-28 removed the
 * plans screen, its tab and its menu entry, and kept the work — the fee, the instalments and the due date are still
 * set here, and the numbers under each type still come from the database.
 */
describe('the subscription types, inside the subscriptions screen', () => {
  const atTypes = (yearId: string) => at(<FeesTypes yearId={yearId} />);

  it('lists the types of the current year with their fees', async () => {
    setFeesRepository(makeFeesRepository());
    atTypes('year-1');
    expect(await screen.findByText('اشتراك أشبال')).toBeInTheDocument();
    expect(screen.getByText('اشتراك كشافة')).toBeInTheDocument();
    // The fee is the type's piastres, formatted once: 120000 piastres is 1,200.00 EGP.
    expect(screen.getAllByText(/1,200\.00/).length).toBeGreaterThan(0);
  });

  it('translates the refusal code the server returned instead of writing its own sentence', async () => {
    const base = makeFeesRepository();
    const refusing: FeesRepository = {
      ...base,
      async savePlan(): Promise<FeesWrite<string>> {
        return { ok: false, problem: { code: 'plan_code_taken', params: { code: 'SUB-CUB' } } };
      },
    };
    setFeesRepository(refusing);
    atTypes('year-1');
    await screen.findByText('اشتراك أشبال');
    await userEvent.click(screen.getByRole('button', { name: /نوع جديد/ }));
    await userEvent.type(screen.getByLabelText('الكود'), 'SUB-CUB');
    await userEvent.type(screen.getByLabelText('الاسم بالعربي'), 'نوع مكرر');
    await userEvent.type(screen.getByLabelText('المبلغ (جنيه)'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('SUB-CUB');
  });

  it('shows a read failure as the state the server named, not as an empty list', async () => {
    const base = makeFeesRepository();
    setFeesRepository({
      ...base,
      async plans() { return { ok: false, reason: 'forbidden', messageKey: 'fees.states.forbidden' }; },
    });
    atTypes('year-1');
    expect(await screen.findByText('مالكش صلاحية على الشاشة دي.')).toBeInTheDocument();
  });

  it('carries no «خطط» tab in the money area any more', () => {
    setFeesRepository(makeFeesRepository());
    at(<FinanceTabs />);
    expect(screen.queryByRole('link', { name: 'الخطط' })).toBeNull();
    expect(screen.getByRole('link', { name: 'الاشتراكات' })).toBeInTheDocument();
  });

  it('offers the types on the subscriptions screen itself, so the fee has a way in', async () => {
    setFeesRepository(makeFeesRepository());
    at(<FeesSubscriptions />);
    expect(await screen.findByText('أنواع الاشتراك')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'الخطط' })).toBeNull();
  });
});

describe('the arrears screen', () => {
  it('prints the totals the database computed, and the members who still owe', async () => {
    setFeesRepository(makeFeesRepository());
    at(<FeesArrears />, '/admin/finance/arrears');
    expect(await screen.findByText('عمر خالد')).toBeInTheDocument();
    expect(screen.getByText('مريم سيد')).toBeInTheDocument();
    // 150000 + 60000 piastres.
    expect(screen.getAllByText(/2,100\.00/).length).toBeGreaterThan(0);
  });

  it('says there are no arrears rather than drawing an empty table', async () => {
    const base = makeFeesRepository();
    setFeesRepository({
      ...base,
      async arrears() { return { ok: true, data: [] }; },
      async arrearsByStage() { return { ok: true, data: [] }; },
    });
    at(<FeesArrears />, '/admin/finance/arrears');
    await waitFor(() => expect(screen.getAllByText('مفيش متأخرات في السنة دي.').length).toBeGreaterThan(0));
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('the payment screen', () => {
  it('shows the receipt number the server issued, and only after it issued it', async () => {
    setFeesRepository(makeFeesRepository());
    at(<FeesPayment />, '/admin/finance/payment');
    await userEvent.click(await screen.findByRole('button', { name: /اختيار 2026\/2027-0003/ }));
    const form = await screen.findByRole('region', { name: 'بيانات الدفعة' });
    const amount = within(form).getByLabelText('المبلغ (جنيه)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '500');
    expect(screen.queryByText(/إيصال رقم/)).toBeNull();
    await userEvent.click(within(form).getByRole('button', { name: 'تسجيل الدفعة' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/إيصال رقم/);
  });

  it('prints the balance refusal with the numbers the server sent', async () => {
    const base = makeFeesRepository();
    setFeesRepository({
      ...base,
      async recordPayment() {
        return { ok: false, problem: { code: 'payment_over_balance', params: { balance: '60000', requested: '90000' } } };
      },
    });
    at(<FeesPayment />, '/admin/finance/payment');
    await userEvent.click(await screen.findByRole('button', { name: /اختيار 2026\/2027-0003/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'تسجيل الدفعة' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('60000');
  });
});
