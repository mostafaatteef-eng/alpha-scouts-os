import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { formatMoneyMinor } from '../../src/core/format';
import { ParentFees, ParentHome } from '../../src/app/pages/ParentPortal';
import {
  setParentRepository,
  type ChildFees,
  type ParentChild,
  type ParentRepository,
} from '../../src/core/parent';

/**
 * The guardian's two screens.
 *
 * The case every test here is built around is the one that breaks naive SQL and naive rendering alike: **a guardian
 * with two children**. A screen that maps the first row and stops, or that shows the second child's invoice under
 * the first child's card, passes a one-child fixture and fails a family.
 *
 * The other two things held down here are the two states a parent can legitimately be in and a screen can get wrong:
 * an account with no children (a sentence, not an error) and a read that failed (an error that says so, not an empty
 * list that reads as "you have no children").
 */
beforeAll(async () => {
  await initI18n('ar');
});

const child = (over: Partial<ParentChild> = {}): ParentChild => ({
  memberId: 'm-1',
  scoutCode: 'AS-2026-0001',
  name: 'يوسف الشريف',
  stageNameAr: 'شبل',
  unitNameAr: 'فرقة أ',
  status: 'active',
  birthDate: '2015-04-04',
  joinedOn: '2026-09-01',
  relation: 'father',
  isPrimary: true,
  hasAccount: false,
  ...over,
});

const feesChild = (over: Partial<ChildFees> = {}): ChildFees => ({
  memberId: 'm-1',
  name: 'يوسف الشريف',
  scoutCode: 'AS-2026-0001',
  outstandingMinor: 25000,
  invoices: [
    {
      invoiceId: 'inv-1',
      number: 'PP-0180-0001',
      yearCode: 'PP-0180',
      kind: 'subscription',
      totalMinor: 50000,
      creditsMinor: 5000,
      paidMinor: 20000,
      balanceMinor: 25000,
      state: 'partly_paid',
      issuedOn: '2026-09-01',
      dueOn: '2026-09-30',
    },
  ],
  ...over,
});

function fake(over: Partial<ParentRepository> = {}): ParentRepository {
  return {
    isConfigured: true,
    children: async () => ({ ok: true as const, data: { linked: true, children: [child()] } }),
    fees: async () => ({ ok: true as const, data: { linked: true, children: [feesChild()], outstandingMinor: 25000 } }),
    ...over,
  };
}

const renderHome = () =>
  render(
    <MemoryRouter>
      <ParentHome />
    </MemoryRouter>,
  );

const renderFees = () =>
  render(
    <MemoryRouter>
      <ParentFees />
    </MemoryRouter>,
  );

describe('the parent portal — children', () => {
  it('shows both children of a guardian who has two', async () => {
    setParentRepository(
      fake({
        children: async () => ({
          ok: true as const,
          data: {
            linked: true,
            children: [
              child({ memberId: 'm-1', name: 'يوسف الشريف', scoutCode: 'AS-2026-0001' }),
              child({ memberId: 'm-2', name: 'آدم الشريف', scoutCode: 'AS-2026-0002', relation: 'father' }),
            ],
          },
        }),
      }),
    );
    renderHome();
    expect(await screen.findByText('يوسف الشريف')).toBeInTheDocument();
    expect(screen.getByText('آدم الشريف')).toBeInTheDocument();
    expect(screen.getByText('AS-2026-0001')).toBeInTheDocument();
    expect(screen.getByText('AS-2026-0002')).toBeInTheDocument();
  });

  it('says the account is not linked yet, and does not report it as a failure', async () => {
    setParentRepository(fake({ children: async () => ({ ok: true as const, data: { linked: false, children: [] } }) }));
    renderHome();
    expect(await screen.findByText(/لسه مش مربوط بأي عضو/)).toBeInTheDocument();
    expect(screen.queryByText(/تعذّر تحميل البيانات/)).not.toBeInTheDocument();
  });

  it('reports a refusal as a refusal, not as an empty family', async () => {
    setParentRepository(
      fake({
        children: async () => ({ ok: false as const, reason: 'forbidden', messageKey: 'parent.states.forbidden' }),
      }),
    );
    renderHome();
    expect(await screen.findByText(/مش مسموح/)).toBeInTheDocument();
    expect(screen.queryByText(/لسه مش مربوط/)).not.toBeInTheDocument();
  });
});

describe('the parent portal — fees', () => {
  it('shows the total, the invoice, and what is still owed on it', async () => {
    setParentRepository(fake());
    renderFees();
    await waitFor(() => expect(screen.getByText('PP-0180-0001')).toBeInTheDocument());
    // The same figure legitimately appears more than once: the family total, the child's chip, and the invoice
    // balance. Matched on the amount rather than on the formatted string, because the currency separator is the
    // browser's business and not this test's.
    expect(screen.getAllByText(/250\.00/).length).toBeGreaterThan(0);
    expect(screen.getByText(/500\.00/)).toBeInTheDocument();
    expect(screen.getByText('إجمالي المتبقي')).toBeInTheDocument();
  });

  it('keeps each child\u2019s invoices on that child\u2019s card', async () => {
    setParentRepository(
      fake({
        fees: async () => ({
          ok: true as const,
          data: {
            linked: true,
            outstandingMinor: 25000,
            children: [
              feesChild({ memberId: 'm-1', name: 'يوسف الشريف', scoutCode: 'AS-2026-0001' }),
              feesChild({
                memberId: 'm-2',
                name: 'آدم الشريف',
                scoutCode: 'AS-2026-0002',
                outstandingMinor: 0,
                invoices: [],
              }),
            ],
          },
        }),
      }),
    );
    renderFees();
    await waitFor(() => expect(screen.getByText('آدم الشريف')).toBeInTheDocument());
    // One invoice, on one child: a join that multiplied it by the number of children would render it twice.
    expect(screen.getAllByText('PP-0180-0001')).toHaveLength(1);
    // The child with nothing on file says so, and does not inherit the sibling's debt.
    expect(screen.getByText('لا توجد فواتير على العضو دا.')).toBeInTheDocument();
    expect(screen.getByText('لا يوجد مستحق')).toBeInTheDocument();
  });

  it('does not draw a balance it was not given', async () => {
    setParentRepository(
      fake({
        fees: async () => ({ ok: true as const, data: { linked: false, children: [], outstandingMinor: 0 } }),
      }),
    );
    renderFees();
    expect(await screen.findByText(/لسه مش مربوط بأي عضو/)).toBeInTheDocument();
    expect(screen.queryByText('PP-0180-0001')).not.toBeInTheDocument();
  });
});
