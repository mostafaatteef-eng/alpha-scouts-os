/**
 * The library's fixed store, for the development harness.
 *
 * It answers like the server does — the same wire names, the same refusal codes — because a fixture that answers in a
 * shape of its own proves a screen that will not work against the real thing. Nothing here is live data and the
 * harness is never in a production bundle (`scripts/check-bundle.mjs`).
 */
import type {
  Capabilities,
  ItemInput,
  ItemOption,
  LibraryItem,
  LibraryLoan,
  LibraryRead,
  LibraryRepository,
  LibraryResult,
  LibraryWrite,
  LoanList,
  MemberOption,
  ReturnCondition,
} from '../../core/library';

const ok = <T,>(data: T): LibraryRead<T> => ({ ok: true, data });

const today = () => new Date().toISOString().slice(0, 10);
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

export function createLibraryFixture(): LibraryRepository {
  const items: LibraryItem[] = [
    {
      itemId: 'i1', code: 'BK-001', nameAr: 'كتاب الكشافة', nameEn: 'Scout Handbook', kind: 'book', archived: false,
      state: 'on_loan', memberId: 'm1', memberName: 'نور حسن', dueOn: day(9), daysOverdue: null, loanCount: 3, lastLoanAt: day(-5),
    },
    {
      itemId: 'i2', code: 'BK-014', nameAr: 'دليل القائد', nameEn: 'Leader Guide', kind: 'book', archived: false,
      state: 'available', memberId: null, memberName: null, dueOn: null, daysOverdue: null, loanCount: 1, lastLoanAt: day(-40),
    },
    {
      itemId: 'i3', code: 'TL-010', nameAr: 'خيمة ميدانية', nameEn: null, kind: 'tool', archived: false,
      state: 'overdue', memberId: 'm2', memberName: 'يوسف سامي', dueOn: day(-4), daysOverdue: 4, loanCount: 2, lastLoanAt: day(-20),
    },
    {
      itemId: 'i4', code: 'DV-020', nameAr: 'بروجيكتور', nameEn: 'Projector', kind: 'device', archived: false,
      state: 'available', memberId: null, memberName: null, dueOn: null, daysOverdue: null, loanCount: 0, lastLoanAt: null,
    },
  ];

  const loans: LibraryLoan[] = [
    {
      loanId: 'l1', itemId: 'i1', code: 'BK-001', nameAr: 'كتاب الكشافة', nameEn: 'Scout Handbook', kind: 'book',
      memberId: 'm1', memberName: 'نور حسن', scoutCode: 'S-1041', lentOn: day(-5), dueOn: day(9),
      returnedAt: null, returnCondition: null, daysOverdue: null, note: null, lentByName: 'أ. مصطفى', receivedByName: null,
    },
    {
      loanId: 'l2', itemId: 'i3', code: 'TL-010', nameAr: 'خيمة ميدانية', nameEn: null, kind: 'tool',
      memberId: 'm2', memberName: 'يوسف سامي', scoutCode: 'S-1088', lentOn: day(-20), dueOn: day(-4),
      returnedAt: null, returnCondition: null, daysOverdue: 4, note: 'رحلة الوادي', lentByName: 'أ. مصطفى', receivedByName: null,
    },
    {
      loanId: 'l3', itemId: 'i2', code: 'BK-014', nameAr: 'دليل القائد', nameEn: 'Leader Guide', kind: 'book',
      memberId: 'm1', memberName: 'نور حسن', scoutCode: 'S-1041', lentOn: day(-50), dueOn: day(-36),
      returnedAt: day(-37), returnCondition: 'good', daysOverdue: 0, note: null, lentByName: 'أ. مصطفى', receivedByName: 'أ. سلمى',
    },
  ];

  const members: MemberOption[] = [
    { id: 'm1', label: 'نور حسن', detail: 'S-1041' },
    { id: 'm2', label: 'يوسف سامي', detail: 'S-1088' },
  ];

  const capabilities: Capabilities = {
    view: true, create: true, update: true, archive: true, lend: true, return: true,
  };

  const available = (): ItemOption[] =>
    items.filter((item) => item.state === 'available' && !item.archived)
      .map((item) => ({ id: item.itemId, code: item.code, label: item.nameAr, kind: item.kind }));

  return {
    isConfigured: true,
    async capabilities(): Promise<LibraryResult<Capabilities>> { return ok(capabilities); },
    async items(options = {}): Promise<LibraryResult<LibraryItem[]>> {
      const rows = items.filter((item) =>
        (options.includeArchived === true || !item.archived)
        && (options.kind == null || item.kind === options.kind)
        && (!options.query || item.code.includes(options.query) || item.nameAr.includes(options.query)));
      return ok(rows);
    },
    async loans(state: LoanList): Promise<LibraryResult<LibraryLoan[]>> {
      const rows = loans.filter((loan) => {
        if (state === 'open') return loan.returnedAt === null;
        if (state === 'overdue') return loan.returnedAt === null && (loan.daysOverdue ?? 0) > 0;
        if (state === 'returned') return loan.returnedAt !== null;
        return true;
      });
      return ok(rows);
    },
    async members(): Promise<LibraryResult<MemberOption[]>> { return ok(members); },
    async availableItems(): Promise<LibraryResult<ItemOption[]>> { return ok(available()); },
    async saveItem(input: ItemInput, itemId?: string | null): Promise<LibraryWrite> {
      if (itemId) {
        const existing = items.find((item) => item.itemId === itemId);
        if (existing) {
          existing.code = input.code.toUpperCase();
          existing.nameAr = input.nameAr;
          existing.nameEn = input.nameEn;
          existing.kind = input.kind;
        }
        return { ok: true, itemId, code: input.code.toUpperCase() };
      }
      const created: LibraryItem = {
        itemId: `i${items.length + 1}`, code: input.code.toUpperCase(), nameAr: input.nameAr, nameEn: input.nameEn,
        kind: input.kind, archived: false, state: 'available', memberId: null, memberName: null, dueOn: null,
        daysOverdue: null, loanCount: 0, lastLoanAt: null,
      };
      items.push(created);
      return { ok: true, itemId: created.itemId, code: created.code, created: true };
    },
    async archiveItem(itemId: string, archived: boolean): Promise<LibraryWrite> {
      const item = items.find((row) => row.itemId === itemId);
      if (item) item.archived = archived;
      return { ok: true, itemId };
    },
    async createLoan(itemId: string, memberId: string, dueOn: string): Promise<LibraryWrite> {
      const item = items.find((row) => row.itemId === itemId);
      const member = members.find((row) => row.id === memberId);
      if (!item || !member) return { ok: false, reason: 'invalid', refusal: { code: 'item_not_found', params: {} } };
      if (item.state !== 'available') {
        return { ok: false, reason: 'invalid', refusal: { code: 'item_on_loan', params: { code: item.code } } };
      }
      item.state = 'on_loan';
      item.memberId = member.id;
      item.memberName = member.label;
      item.dueOn = dueOn;
      item.daysOverdue = null;
      loans.unshift({
        loanId: `l${loans.length + 1}`, itemId: item.itemId, code: item.code, nameAr: item.nameAr, nameEn: item.nameEn,
        kind: item.kind, memberId: member.id, memberName: member.label, scoutCode: member.detail ?? '',
        lentOn: today(), dueOn, returnedAt: null, returnCondition: null, daysOverdue: null, note: null,
        lentByName: null, receivedByName: null,
      });
      return { ok: true, itemId, loanId: `l${loans.length}`, code: item.code };
    },
    async returnLoan(loanId: string, condition: ReturnCondition): Promise<LibraryWrite> {
      const loan = loans.find((row) => row.loanId === loanId);
      if (!loan) return { ok: false, reason: 'invalid', refusal: { code: 'loan_not_found', params: {} } };
      if (loan.returnedAt) return { ok: false, reason: 'invalid', refusal: { code: 'already_returned', params: {} } };
      loan.returnedAt = today();
      loan.returnCondition = condition;
      const item = items.find((row) => row.itemId === loan.itemId);
      if (item) {
        item.state = 'available';
        item.memberId = null;
        item.memberName = null;
        item.dueOn = null;
        item.daysOverdue = null;
      }
      return { ok: true, loanId, returnedOn: today(), daysOverdue: loan.daysOverdue };
    },
  };
}
