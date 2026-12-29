import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Badges } from '../../src/app/pages/Badges';
import {
  setBadgeRepository,
  withDeadline,
  type BadgeCapabilities,
  type BadgeLedger,
  type BadgeQueue,
  type BadgeRepository,
} from '../../src/core/badges';
import type { ProgrammeState } from '../../src/core/programme';

/**
 * The badge screen: which act is offered for which state, and who is offered it.
 *
 * The defect this guards against is the one the module shipped with: the screen drew the catalogue and nothing could be
 * granted, because the only write path asked a permission no role held. So the test walks the two people the product
 * has — a unit leader and the administrator — and checks the controls that must appear and the ones that must not.
 */

const MEMBER: ProgrammeState = {
  member: {
    id: 'm-1', scoutCode: 'AS-2026-0001', firstNameAr: 'ياسين', lastNameAr: 'سالم', firstNameEn: null,
    lastNameEn: null, birthDate: '2014-04-02', age: 12, unitId: 'u-1', stageCode: 'kashafa',
    stageNameAr: 'الكشافة', stageNameEn: null, status: 'active',
  },
  level: 2, ladder: null, placedLevel: 2,
  rank: { order: 1, code: 'kashafa-beginner', nameAr: 'المبتدئ', nameEn: null, since: '2026-09-01', sinceSource: 'rank',
    monthsInRank: 3, monthsMin: 6, monthsMax: 9, badgesRequired: 3, stepsCount: null, sourceRef: null },
  next: { id: 'r-3', order: 2, code: 'kashafa-second', nameAr: 'الثاني', nameEn: null,
    months: { have: 3, need: 6, missing: 3 }, badges: { have: 1, need: 4, missing: 3, noteAr: null },
    steps: null, eligible: false, blockers: [] },
  badgesTotal: 1, stepsTotal: 0, stageDue: { nextLevel: 3, moveOnAge: 15, due: false },
};

const badge = (id: string, name: string, state: BadgeLedger['badges'][number]['state']) => ({
  id, code: `kashafa-${id}`, nameAr: name, page: 12, sourceRef: null, reviewState: 'verified' as const,
  items: [], itemCount: 0, requiredCount: null, state, grantedOn: null, grantedBy: null, approvedOn: null, approvedBy: null,
  revokedOn: null, revokeReason: null, rejectedOn: null, rejectReason: null, evidence: null,
  certificateDueOn: null, certificateOverdue: null,
});

const LEDGER: BadgeLedger = {
  member: { id: 'm-1', scoutCode: 'AS-2026-0001', firstNameAr: 'ياسين', lastNameAr: 'سالم', firstNameEn: null,
    lastNameEn: null, unitId: 'u-1', unitNameAr: 'فرقة الفتيان', stageNameAr: 'الكشافة', status: 'active' },
  level: 2,
  counts: { approved: 1, pending: 1, rejected: 0, revoked: 0, available: 1 },
  rank: { nameAr: 'المبتدئ', nextNameAr: 'الثاني', badgesHave: 1, badgesNeed: 4, badgesNoteAr: null, badgesInRank: 1 },
  badges: [
    badge('01', 'شارة الرياضة', 'approved'),
    badge('02', 'شارة السباحة', 'pending'),
    badge('03', 'شارة الغواص', 'none'),
  ],
  events: [],
};

const QUEUE: BadgeQueue = {
  unit: { id: 'u-1', nameAr: 'فرقة الفتيان' },
  count: 1,
  rows: [{ memberId: 'm-1', memberName: 'ياسين سالم', scoutCode: 'AS-2026-0001', badgeId: '02',
    badgeName: 'شارة السباحة', page: 12, grantedOn: '2026-12-20', grantedBy: 'قائد الفرقة', evidence: null, daysWaiting: 4 }],
};

function repository(caps: BadgeCapabilities, overrides: Partial<BadgeRepository> = {}): BadgeRepository {
  const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
  return {
    isConfigured: true,
    capabilities: () => ok(caps),
    units: () => ok([{ id: 'u-1', nameAr: 'فرقة الفتيان', scope: 'unit' }]),
    roster: () => ok([MEMBER]),
    ledger: () => ok(LEDGER),
    queue: () => ok(QUEUE),
    rules: () => ok([{ code: 'requirements', ruleAr: 'لكل شارة متطلبات اجتياز خاصة بها', sourceRef: 'ص5', sortOrder: 10 }]),
    grant: () => ok(LEDGER),
    approve: () => ok(LEDGER),
    reject: () => ok(LEDGER),
    revoke: () => ok(LEDGER),
    withdraw: () => ok(LEDGER),
    ...overrides,
  };
}

const LEADER: BadgeCapabilities = { view: true, grant: true, approve: false, revoke: false, admin: false };
const ADMIN: BadgeCapabilities = { view: true, grant: true, approve: true, revoke: true, admin: true };

beforeAll(async () => {
  await initI18n('ar');
});

describe('the badge screen', () => {
  it('offers a leader «منح» and never «اعتماد»', async () => {
    setBadgeRepository(repository(LEADER));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('شارة الغواص')).toBeTruthy());

    const panel = document.querySelector('.bd-panel') as HTMLElement;
    expect(within(panel).getAllByText('منح').length).toBeGreaterThan(0);
    expect(within(panel).queryByText('اعتماد')).toBeNull();
    expect(within(panel).queryByText('سحب')).toBeNull();
    // The approval queue is not a tab a person who cannot approve has any use for.
    expect(screen.queryByRole('tab', { name: /طابور الاعتماد/ })).toBeNull();
  });

  it('offers the administrator the queue, the approval and the revocation', async () => {
    setBadgeRepository(repository(ADMIN));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('شارة الغواص')).toBeTruthy());

    const panel = document.querySelector('.bd-panel') as HTMLElement;
    expect(within(panel).getAllByText('اعتماد').length).toBeGreaterThan(0);
    expect(within(panel).getAllByText('سحب').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: /طابور الاعتماد/ })).toBeTruthy();
  });

  /**
   * 0247 gave one badge a required count of five out of the eight lines its guide prints, and the owner asked on
   * 2026-12-28 5:01 PM for the screen to say so. A null count means every line is required, and then the count printed
   * is the number of lines.
   */
  it('says how many of the lines a badge asks for, and falls back to all of them', async () => {
    const counted: BadgeLedger = {
      ...LEDGER,
      badges: [
        { ...badge('01', 'شارة قارئ القرآن', 'none'), items: ['1', '2', '3', '4', '5', '6', '7', '8'], itemCount: 8, requiredCount: 5 },
        { ...badge('02', 'شارة الطاقة', 'none'), items: ['1', '2', '3'], itemCount: 3, requiredCount: null },
      ],
    };
    setBadgeRepository(repository(ADMIN, { ledger: () => Promise.resolve({ ok: true as const, data: counted }) }));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('شارة قارئ القرآن')).toBeTruthy());
    expect(screen.getByText(/5 من 8 مطلوبين/)).toBeTruthy();
    expect(screen.getByText(/3 متطلب/)).toBeTruthy();
  });

  it('sends a grant with its evidence, and nothing else', async () => {
    const grant = vi.fn(async () => ({ ok: true as const, data: LEDGER }));
    setBadgeRepository(repository(LEADER, { grant }));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('شارة الغواص')).toBeTruthy());

    const row = screen.getByText('شارة الغواص').closest('.bd-badge') as HTMLElement;
    await userEvent.click(within(row).getByText('منح'));
    await userEvent.type(within(row).getByRole('textbox'), 'اجتاز الاختبار في المخيم');
    await userEvent.click(within(row).getByText('تأكيد المنح'));

    await waitFor(() => expect(grant).toHaveBeenCalledTimes(1));
    expect(grant.mock.calls[0]).toEqual(['m-1', ['03'], 'اجتاز الاختبار في المخيم']);
  });

  it('refuses to revoke without a reason', async () => {
    setBadgeRepository(repository(ADMIN));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('شارة الرياضة')).toBeTruthy());

    const row = screen.getByText('شارة الرياضة').closest('.bd-badge') as HTMLElement;
    await userEvent.click(within(row).getByText('سحب'));
    const confirm = within(row).getByText('تأكيد السحب') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await userEvent.type(within(row).getByRole('textbox'), 'سُجّلت بالخطأ');
    await waitFor(() => expect((within(row).getByText('تأكيد السحب') as HTMLButtonElement).disabled).toBe(false));
  });
});

describe('the roster read always ends', () => {
  /**
   * The defect these three guard: the roster card could say «جارٍ التحميل…» for ever.
   *
   * The readers set `loading` and then awaited a promise they did not catch and did not bound, so a rejected read or
   * an unsettled one left the state at `loading` and the screen told the user nothing. A read that has not answered
   * now answers: rows for a unit with members, the honest sentence for a unit with none, and a failure sentence with
   * a way to try again for a read that broke.
   */
  const loading = 'جارٍ التحميل…';

  it('draws the members of a unit that has them', async () => {
    setBadgeRepository(repository(ADMIN));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('ياسين سالم')).toBeTruthy());
    expect(screen.queryByText(loading)).toBeNull();
    expect(screen.queryByText('لا يوجد أعضاء في هذه الوحدة.')).toBeNull();
  });

  it('says the unit is empty when it is, and does not spin', async () => {
    setBadgeRepository(repository(ADMIN, { roster: () => Promise.resolve({ ok: true as const, data: [] }) }));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('لا يوجد أعضاء في هذه الوحدة.')).toBeTruthy());
    expect(screen.queryByText(loading)).toBeNull();
  });

  it('reports a read that threw instead of spinning, and offers to try again', async () => {
    const roster = vi.fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ ok: true as const, data: [MEMBER] });
    setBadgeRepository(repository(ADMIN, { roster }));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('تعذّر تنفيذ الإجراء.')).toBeTruthy());
    expect(screen.queryByText(loading)).toBeNull();

    await userEvent.click(screen.getByText('إعادة المحاولة'));
    await waitFor(() => expect(screen.getAllByText('ياسين سالم').length).toBeGreaterThan(0));
    expect(roster).toHaveBeenCalledTimes(2);
  });

  it('reports a read the server never answered as a timeout, not as a spinner', async () => {
    setBadgeRepository(repository(ADMIN, {
      roster: () => Promise.resolve({ ok: false as const, reason: 'timeout' as const, messageKey: 'badges.states.timeout' }),
    }));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/الطلب اتأخر أكتر من 12 ثانية/)).toBeTruthy());
    expect(screen.queryByText(/لم يستجب الخادم خلال/)).toBeNull();
    expect(screen.queryByText(loading)).toBeNull();
  });

  it('reads the roster once per unit, not once per render', async () => {
    // The loop that kept the card on «جارٍ التحميل…»: a new repository object on every render re-ran every reader.
    const roster = vi.fn(async () => ({ ok: true as const, data: [MEMBER] }));
    const queue = vi.fn(async () => ({ ok: true as const, data: QUEUE }));
    const units = vi.fn(async () => ({ ok: true as const, data: [{ id: 'u-1', nameAr: 'فرقة الفتيان', scope: 'unit' }] }));
    setBadgeRepository(repository(ADMIN, { roster, queue, units }));
    render(<MemoryRouter><Badges /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('ياسين سالم')).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(units).toHaveBeenCalledTimes(1);
    expect(roster).toHaveBeenCalledTimes(1);
    expect(queue).toHaveBeenCalledTimes(1);
  });

  it('bounds the wait, and lets a rejection stay a rejection', async () => {
    await expect(withDeadline(new Promise((resolve) => setTimeout(() => resolve('late'), 5000)), 20)).resolves.toBeNull();
    await expect(withDeadline(Promise.resolve('now'), 5000)).resolves.toBe('now');
    await expect(withDeadline(Promise.reject(new Error('boom')), 5000)).rejects.toThrow('boom');
  });
});
