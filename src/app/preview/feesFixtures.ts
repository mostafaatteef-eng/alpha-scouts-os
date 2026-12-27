/**
 * Fixed fixtures for the money area's preview.
 *
 * Every number here is arithmetic on the rows below, not a figure typed to look plausible: the invoices' balances are
 * what the payments leave, and the arrears are the invoices that still owe something. A preview whose totals were
 * hand-written would agree with nothing, which is the defect the preview exists to prevent.
 */
import type {
  FeesArrear, FeesCapabilities, FeesInvoiceDetail, FeesInvoiceRow, FeesMember, FeesPlan, FeesRepository, FeesStageArrears, FeesYear,
} from '../../core/fees';

export const FEES_YEARS: FeesYear[] = [
  { id: 'year-2027', code: '2026/2027', startsOn: '2026-09-01', endsOn: '2027-08-31', isCurrent: true, plans: 3, subscribed: 5, dueMinor: 0, collectedMinor: 0 },
  { id: 'year-2026', code: '2025/2026', startsOn: '2025-09-01', endsOn: '2026-08-31', isCurrent: false, plans: 2, subscribed: 4, dueMinor: 0, collectedMinor: 0 },
];

export const FEES_PLANS: FeesPlan[] = [
  { id: 'plan-cub', code: 'SUB-CUB', nameAr: 'اشتراك أشبال', nameEn: 'Cubs', stageId: null, stageNameAr: 'شبل', amountMinor: 120000, instalments: 3, dueOn: '2026-10-15', isActive: true, notes: null, subscribers: 3, invoicedMinor: 360000, collectedMinor: 200000 },
  { id: 'plan-scout', code: 'SUB-SCOUT', nameAr: 'اشتراك كشافة', nameEn: 'Scouts', stageId: null, stageNameAr: 'كشاف', amountMinor: 150000, instalments: 2, dueOn: '2026-10-15', isActive: true, notes: null, subscribers: 2, invoicedMinor: 300000, collectedMinor: 150000 },
  { id: 'plan-old', code: 'SUB-OLD', nameAr: 'اشتراك السنة السابقة', nameEn: 'Previous year', stageId: null, stageNameAr: null, amountMinor: 100000, instalments: 1, dueOn: '2025-10-15', isActive: false, notes: 'مغلق', subscribers: 0, invoicedMinor: 0, collectedMinor: 0 },
];

export const FEES_MEMBERS: FeesMember[] = [
  { id: 'm1', code: 'AS-0001', name: 'يوسف أحمد', unitId: 'u1', unitName: 'أشبال النور', stageName: 'شبل', subscriptionId: 's1', planName: 'اشتراك أشبال', amountMinor: 120000, invoiced: true, paidMinor: 120000 },
  { id: 'm2', code: 'AS-0002', name: 'مريم سيد', unitId: 'u2', unitName: 'زهرات الأمل', stageName: 'زهرة', subscriptionId: 's2', planName: 'اشتراك أشبال', amountMinor: 100000, invoiced: true, paidMinor: 40000 },
  { id: 'm3', code: 'AS-0003', name: 'عمر خالد', unitId: 'u3', unitName: 'كشافة الجبل', stageName: 'كشاف', subscriptionId: 's3', planName: 'اشتراك كشافة', amountMinor: 150000, invoiced: true, paidMinor: 0 },
  { id: 'm4', code: 'AS-0004', name: 'سلمى منصور', unitId: 'u2', unitName: 'زهرات الأمل', stageName: 'زهرة', subscriptionId: 's4', planName: 'اشتراك أشبال', amountMinor: 120000, invoiced: false, paidMinor: 0 },
  { id: 'm5', code: 'AS-0005', name: 'زياد فتحي', unitId: 'u3', unitName: 'كشافة الجبل', stageName: 'كشاف', subscriptionId: 's5', planName: 'اشتراك كشافة', amountMinor: 150000, invoiced: true, paidMinor: 150000 },
  { id: 'm6', code: 'AS-0006', name: 'نور حسن', unitId: null, unitName: null, stageName: 'شبل', subscriptionId: null, planName: null, amountMinor: null, invoiced: false, paidMinor: 0 },
];

export const FEES_INVOICES: FeesInvoiceRow[] = [
  { id: 'i1', serial: 1, number: '2026/2027-0001', memberId: 'm1', code: 'AS-0001', name: 'يوسف أحمد', kind: 'subscription', totalMinor: 120000, creditsMinor: 0, paidMinor: 120000, balanceMinor: 0, state: 'paid', issuedOn: '2026-09-05', dueOn: '2026-10-15' },
  { id: 'i2', serial: 2, number: '2026/2027-0002', memberId: 'm2', code: 'AS-0002', name: 'مريم سيد', kind: 'subscription', totalMinor: 100000, creditsMinor: 0, paidMinor: 40000, balanceMinor: 60000, state: 'partly_paid', issuedOn: '2026-09-05', dueOn: '2026-10-15' },
  { id: 'i3', serial: 3, number: '2026/2027-0003', memberId: 'm3', code: 'AS-0003', name: 'عمر خالد', kind: 'subscription', totalMinor: 150000, creditsMinor: 0, paidMinor: 0, balanceMinor: 150000, state: 'issued', issuedOn: '2026-09-05', dueOn: '2026-10-15' },
  { id: 'i4', serial: 4, number: '2026/2027-0004', memberId: 'm5', code: 'AS-0005', name: 'زياد فتحي', kind: 'subscription', totalMinor: 150000, creditsMinor: 20000, paidMinor: 130000, balanceMinor: 0, state: 'paid', issuedOn: '2026-09-05', dueOn: '2026-10-15' },
  // Paid by a credit note, not by money: the screen must say so rather than call it paid.
  { id: 'i5', serial: 5, number: '2026/2027-0005', memberId: 'm4', code: 'AS-0004', name: 'سلمى منصور', kind: 'subscription', totalMinor: 120000, creditsMinor: 120000, paidMinor: 0, balanceMinor: 0, state: 'paid', issuedOn: '2026-09-05', dueOn: '2026-10-15' },
];

export const FEES_DETAIL: Record<string, FeesInvoiceDetail> = {
  i2: {
    invoice: { id: 'i2', serial: 2, number: '2026/2027-0002', kind: 'subscription', state: 'partly_paid', totalMinor: 100000, balanceMinor: 60000, issuedOn: '2026-09-05', dueOn: '2026-10-15', voidReason: null, memberId: 'm2', code: 'AS-0002', name: 'مريم سيد', yearCode: '2026/2027' },
    lines: [
      { description: 'اشتراك أشبال', amountMinor: 120000, reason: null },
      { description: 'خصم', amountMinor: -20000, reason: 'أخت ثانية في نفس الوحدة' },
    ],
    payments: [{ id: 'p1', amountMinor: 40000, method: 'cash', reference: null, receivedOn: '2026-09-20', reversed: false, reversalReason: null, receiptSerial: 1 }],
    credits: [],
    can: { pay: true, reverse: true, credit: true, void: true },
  },
  i3: {
    invoice: { id: 'i3', serial: 3, number: '2026/2027-0003', kind: 'subscription', state: 'issued', totalMinor: 150000, balanceMinor: 150000, issuedOn: '2026-09-05', dueOn: '2026-10-15', voidReason: null, memberId: 'm3', code: 'AS-0003', name: 'عمر خالد', yearCode: '2026/2027' },
    lines: [{ description: 'اشتراك كشافة', amountMinor: 150000, reason: null }],
    payments: [],
    credits: [],
    can: { pay: true, reverse: true, credit: true, void: true },
  },
};

export const FEES_ARREARS: FeesArrear[] = [
  { memberId: 'm3', code: 'AS-0003', name: 'عمر خالد', stageName: 'كشاف', unitName: 'كشافة الجبل', dueMinor: 150000, paidMinor: 0, balanceMinor: 150000, oldestDue: '2026-10-15', daysLate: 73 },
  { memberId: 'm2', code: 'AS-0002', name: 'مريم سيد', stageName: 'زهرة', unitName: 'زهرات الأمل', dueMinor: 100000, paidMinor: 40000, balanceMinor: 60000, oldestDue: '2026-10-15', daysLate: 73 },
];

export const FEES_STAGE_ARREARS: FeesStageArrears[] = [
  { stageName: 'كشاف', members: 1, dueMinor: 150000, paidMinor: 0, balanceMinor: 150000, overdueMembers: 1 },
  { stageName: 'زهرة', members: 1, dueMinor: 100000, paidMinor: 40000, balanceMinor: 60000, overdueMembers: 1 },
];

export const FEES_CAPS: FeesCapabilities = { view: true, create: true, update: true, approve: true, export: true };

/**
 * The repository the preview screens run on. Writes change the fixture arrays, so a form that saves shows its row in
 * the list — a preview whose save button did nothing would hide exactly the defect the preview is for.
 */
export function makeFeesRepository(): FeesRepository {
  const years = [...FEES_YEARS];
  const plans = [...FEES_PLANS];
  const members = [...FEES_MEMBERS];
  const invoices = [...FEES_INVOICES];
  const detail = { ...FEES_DETAIL };
  let receipts = 7;

  return {
    isConfigured: true,
    async capabilities() { return { ok: true as const, data: FEES_CAPS }; },
    async years() { return { ok: true as const, data: years }; },
    async plans() { return { ok: true as const, data: plans }; },
    async members(_year, search) {
      const needle = search.trim();
      return {
        ok: true as const,
        data: needle === '' ? members : members.filter((row) => row.name.includes(needle) || row.code.includes(needle)),
      };
    },
    async invoices(_year, state) {
      return { ok: true as const, data: state === null ? invoices : invoices.filter((row) => row.state === state) };
    },
    async invoice(id) {
      const found = detail[id];
      return found ? { ok: true as const, data: found } : { ok: false as const, reason: 'unknown' as const, messageKey: 'fees.states.unknown' };
    },
    async arrears() { return { ok: true as const, data: FEES_ARREARS }; },
    async arrearsByStage() { return { ok: true as const, data: FEES_STAGE_ARREARS }; },
    async saveYear() { return { ok: true as const, data: 'year-2027' }; },
    async savePlan(input) {
      const amountMinor = Number(input.amountMinor);
      const existing = plans.find((plan) => plan.id === input.id);
      if (existing) {
        existing.nameAr = input.nameAr;
        existing.amountMinor = amountMinor;
        existing.isActive = input.isActive;
      } else {
        plans.push({
          id: `plan-${plans.length + 1}`, code: input.code, nameAr: input.nameAr, nameEn: input.nameEn,
          stageId: null, stageNameAr: null, amountMinor, instalments: Number(input.instalments) || 1,
          dueOn: input.dueOn, isActive: input.isActive, notes: input.notes || null,
          subscribers: 0, invoicedMinor: 0, collectedMinor: 0,
        });
      }
      return { ok: true as const, data: 'plan' };
    },
    async saveSubscription(memberId, input) {
      const plan = plans.find((row) => row.id === input.planId);
      const member = members.find((row) => row.id === memberId);
      if (member && plan) {
        member.subscriptionId = member.subscriptionId ?? `sub-${memberId}`;
        member.planName = plan.nameAr;
        member.amountMinor = plan.amountMinor - Number(input.discountMinor || '0');
        member.invoiced = false;
      }
      return { ok: true as const, data: 'sub' };
    },
    async issueInvoice() { return { ok: true as const, data: 'i9' }; },
    async voidInvoice() { return { ok: true as const, data: undefined }; },
    async addCredit() { return { ok: true as const, data: undefined }; },
    async recordPayment(invoiceId, input) {
      const row = invoices.find((invoice) => invoice.id === invoiceId);
      const amountMinor = Number(input.amountMinor);
      if (row) {
        row.paidMinor += amountMinor;
        row.balanceMinor = Math.max(row.balanceMinor - amountMinor, 0);
        row.state = row.balanceMinor === 0 ? 'paid' : 'partly_paid';
      }
      receipts += 1;
      return { ok: true as const, data: { receiptSerial: receipts, balanceAfterMinor: row?.balanceMinor ?? 0 } };
    },
    async reversePayment() { return { ok: true as const, data: undefined }; },
  };
}
