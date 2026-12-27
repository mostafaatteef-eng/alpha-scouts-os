/**
 * The fixed money the three preview screens are reviewed over.
 *
 * One fixture for all three, because they are one module: a purchase recorded on the expenses screen has to move the
 * budget screen's actual and variance, or the preview would show three screens that disagree with each other — which is
 * exactly the defect this module exists to prevent.
 *
 * The data is chosen to show the states that are easy to get wrong:
 *  * a heading with a plan and spending under it (a variance that means something);
 *  * a heading with spending and **no plan** (planned must read «مش معروف», never 0);
 *  * a heading with a plan and no spending (actual is a real zero, not an unknown);
 *  * a retired heading that still has history;
 *  * a removed purchase, which leaves the total and stays in the list behind its checkbox.
 *
 * Nothing here reaches a production bundle: the registry is imported only under `import.meta.env.DEV`, and
 * `scripts/check-bundle.mjs` fails the build if it does.
 */
import type {
  BudgetPeriod,
  CategoryRow,
  CategoryInput,
  ExpenseInput,
  ExpenseRow,
  FinanceCapabilities,
  FinanceRepository,
  FinanceResult,
  FinanceWrite,
  SpendingTotal,
  SupplierInput,
  SupplierRow,
} from '../../core/finance';

const GRANTED: FinanceCapabilities = { view: true, create: true, update: true, delete: true, budget: true };

const CATEGORIES: CategoryRow[] = [
  { categoryId: 'cat-uniform', code: 'uniforms', nameAr: 'الزي الكشفي', nameEn: 'Uniforms', sortOrder: 1, archived: false },
  { categoryId: 'cat-camp', code: 'camps', nameAr: 'المعسكرات', nameEn: 'Camps', sortOrder: 2, archived: false },
  { categoryId: 'cat-transport', code: 'transport', nameAr: 'الانتقالات', nameEn: 'Transport', sortOrder: 3, archived: false },
  { categoryId: 'cat-print', code: 'printing', nameAr: 'الطباعة', nameEn: 'Printing', sortOrder: 4, archived: false },
  { categoryId: 'cat-old', code: 'old-store', nameAr: 'مخزن قديم', nameEn: 'Old store', sortOrder: 9, archived: true },
];

const SUPPLIERS: SupplierRow[] = [
  { supplierId: 'sup-nour', code: 'el-nour', nameAr: 'مكتبة النور', nameEn: 'El Nour Bookshop', phone: '0223456789', contactName: 'أ. سمير', notes: null, archived: false },
  { supplierId: 'sup-camp', code: 'camp-store', nameAr: 'مخزن المعسكرات', nameEn: 'Camp Store', phone: null, contactName: null, notes: null, archived: false },
];

const monthOf = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const today = new Date();
const THIS_MONTH = monthOf(today);
const day = (value: number): string => `${THIS_MONTH}-${String(value).padStart(2, '0')}`;

const SEED_EXPENSES: ExpenseRow[] = [
  {
    expenseId: 'exp-1', categoryId: 'cat-uniform', categoryNameAr: 'الزي الكشفي', categoryNameEn: 'Uniforms',
    supplierId: 'sup-nour', supplierNameAr: 'مكتبة النور', reference: 'INV-1042',
    description: '20 قميص كشافة لمخزن الفرقة', amountMinor: '240000', currency: 'EGP',
    spentOn: day(4), spentByName: 'مصطفى عاطف', deleted: false, createdAt: day(4),
  },
  {
    expenseId: 'exp-2', categoryId: 'cat-camp', categoryNameAr: 'المعسكرات', categoryNameEn: 'Camps',
    supplierId: 'sup-camp', supplierNameAr: 'مخزن المعسكرات', reference: null,
    description: 'حجز أرض المعسكر لليلة واحدة', amountMinor: '175050', currency: 'EGP',
    spentOn: day(8), spentByName: 'مصطفى عاطف', deleted: false, createdAt: day(8),
  },
  {
    expenseId: 'exp-3', categoryId: 'cat-transport', categoryNameAr: 'الانتقالات', categoryNameEn: 'Transport',
    supplierId: null, supplierNameAr: null, reference: null,
    description: 'أجرة أتوبيس الرحلة', amountMinor: '90000', currency: 'EGP',
    spentOn: day(9), spentByName: 'مصطفى عاطف', deleted: false, createdAt: day(9),
  },
  {
    expenseId: 'exp-4', categoryId: 'cat-print', categoryNameAr: 'الطباعة', categoryNameEn: 'Printing',
    supplierId: 'sup-nour', supplierNameAr: 'مكتبة النور', reference: 'INV-1051',
    description: 'طباعة كروت التقدم', amountMinor: '32000', currency: 'EGP',
    spentOn: day(11), spentByName: 'مصطفى عاطف', deleted: true, createdAt: day(11),
  },
];

const PLANS: Record<string, string> = {
  'cat-uniform': '300000',
  'cat-camp': '200000',
  // Printing is deliberately left unplanned: the screen must say «مش معروف», not zero.
  'cat-print': '0',
};

const num = (value: string): number => Number(value);

/** The budget answer, computed the way 0102 computes it — one place, from the same rows the lists show. */
function budgetFor(expenses: ExpenseRow[], from: string, to: string): BudgetPeriod {
  const inPeriod = expenses.filter((row) => !row.deleted && row.spentOn >= from && row.spentOn <= to);
  const ids = new Set<string>([...inPeriod.map((row) => row.categoryId), ...Object.keys(PLANS)]);
  const lines = [...ids].map((categoryId) => {
    const category = CATEGORIES.find((row) => row.categoryId === categoryId);
    const rows = inPeriod.filter((row) => row.categoryId === categoryId);
    const actual = rows.reduce((sum, row) => sum + num(row.amountMinor), 0).toFixed(0);
    const planned = PLANS[categoryId] ?? null;
    return {
      categoryId,
      nameAr: category?.nameAr ?? categoryId,
      nameEn: category?.nameEn ?? null,
      archived: category?.archived ?? false,
      plannedMinor: planned,
      actualMinor: actual,
      varianceMinor: planned === null ? null : (num(planned) - num(actual)).toFixed(0),
      expenseCount: rows.length,
    };
  });

  const planned = lines.reduce((sum, line) => sum + (line.plannedMinor === null ? 0 : num(line.plannedMinor)), 0);
  const actualBudgeted = lines.reduce(
    (sum, line) => sum + (line.plannedMinor === null ? 0 : num(line.actualMinor)),
    0,
  );
  const actual = lines.reduce((sum, line) => sum + num(line.actualMinor), 0);

  return {
    from,
    to,
    lines,
    totals: {
      plannedMinor: planned.toFixed(0),
      actualBudgetedMinor: actualBudgeted.toFixed(0),
      varianceMinor: (planned - actualBudgeted).toFixed(0),
      actualMinor: actual.toFixed(0),
      unbudgetedMinor: (actual - actualBudgeted).toFixed(0),
    },
    monthsInRange: 1,
    monthsPlanned: Object.keys(PLANS).length > 0 ? 1 : 0,
  };
}

export interface FinanceFixtureOptions {
  /** What the person may do. The default is everything, which is the administrator's view. */
  capabilities?: Partial<FinanceCapabilities>;
}

export function createExpensesFixture(options: FinanceFixtureOptions = {}): FinanceRepository {
  const capabilities: FinanceCapabilities = { ...GRANTED, ...options.capabilities };
  let expenses = SEED_EXPENSES.map((row) => ({ ...row }));
  const categories = CATEGORIES.map((row) => ({ ...row }));
  const suppliers = SUPPLIERS.map((row) => ({ ...row }));
  const plans = { ...PLANS };

  const ok = <T,>(data: T): FinanceResult<T> => ({ ok: true, data });
  const write = (id: string, created = false): FinanceWrite => ({ ok: true, id, created });

  return {
    isConfigured: true,
    capabilities: async () => ok(capabilities),
    categories: async (includeArchived = false) => ok(categories.filter((row) => includeArchived || !row.archived)),

    saveCategory: async (input: CategoryInput, categoryId?: string | null) => {
      const id = categoryId ?? `cat-${categories.length + 1}`;
      const existing = categories.find((row) => row.categoryId === id);
      if (existing) {
        existing.nameAr = input.nameAr;
        existing.nameEn = input.nameEn;
      } else {
        categories.push({
          categoryId: id, code: input.code, nameAr: input.nameAr, nameEn: input.nameEn,
          sortOrder: input.sortOrder ?? 0, archived: false,
        });
      }
      return write(id, !existing);
    },
    archiveCategory: async (categoryId: string, archived: boolean) => {
      const row = categories.find((entry) => entry.categoryId === categoryId);
      if (row) row.archived = archived;
      return write(categoryId);
    },

    suppliers: async (query = {}) =>
      ok(suppliers.filter((row) => (query.includeArchived || !row.archived)
        && (!query.query || row.nameAr.includes(query.query) || row.code.includes(query.query)))),

    saveSupplier: async (input: SupplierInput, supplierId?: string | null) => {
      const id = supplierId ?? `sup-${suppliers.length + 1}`;
      const existing = suppliers.find((row) => row.supplierId === id);
      if (existing) {
        Object.assign(existing, { nameAr: input.nameAr, nameEn: input.nameEn, phone: input.phone,
          contactName: input.contactName, notes: input.notes });
      } else {
        suppliers.push({
          supplierId: id, code: input.code, nameAr: input.nameAr, nameEn: input.nameEn,
          phone: input.phone, contactName: input.contactName, notes: input.notes, archived: false,
        });
      }
      return write(id, !existing);
    },
    archiveSupplier: async (supplierId: string, archived: boolean) => {
      const row = suppliers.find((entry) => entry.supplierId === supplierId);
      if (row) row.archived = archived;
      return write(supplierId);
    },

    expenses: async (query) => ok(expenses.filter((row) =>
      row.spentOn >= query.from && row.spentOn <= query.to
      && (!query.categoryId || row.categoryId === query.categoryId)
      && (!query.supplierId || row.supplierId === query.supplierId)
      && (query.includeDeleted || !row.deleted))),

    expense: async (expenseId: string) => {
      const row = expenses.find((entry) => entry.expenseId === expenseId);
      return row ? ok({ ...row }) : { ok: false, reason: 'error', messageKey: 'finance.problem.expense_not_found' };
    },

    saveExpense: async (input: ExpenseInput, expenseId?: string | null) => {
      const category = categories.find((row) => row.categoryId === input.categoryId);
      const supplier = suppliers.find((row) => row.supplierId === input.supplierId);
      const id = expenseId ?? `exp-${expenses.length + 1}`;
      const existing = expenses.find((row) => row.expenseId === id);
      const next: ExpenseRow = {
        expenseId: id,
        categoryId: input.categoryId,
        categoryNameAr: category?.nameAr ?? '',
        categoryNameEn: category?.nameEn ?? null,
        supplierId: input.supplierId,
        supplierNameAr: supplier?.nameAr ?? null,
        reference: input.reference,
        description: input.description,
        amountMinor: num(input.amountMinor).toFixed(0),
        currency: 'EGP',
        spentOn: input.spentOn,
        spentByName: 'مصطفى عاطف',
        deleted: existing?.deleted ?? false,
        createdAt: existing?.createdAt ?? input.spentOn,
      };
      if (existing) Object.assign(existing, next);
      else expenses = [next, ...expenses];
      return write(id, !existing);
    },

    deleteExpense: async (expenseId: string, deleted: boolean) => {
      const row = expenses.find((entry) => entry.expenseId === expenseId);
      if (row) row.deleted = deleted;
      return write(expenseId);
    },

    budgetPeriod: async (from: string, to: string) => {
      const period = budgetFor(expenses, from, to);
      period.lines = period.lines.map((line) => ({
        ...line,
        plannedMinor: plans[line.categoryId] ?? null,
        varianceMinor: plans[line.categoryId] === undefined
          ? null
          : (num(plans[line.categoryId]) - num(line.actualMinor)).toFixed(0),
      }));
      const planned = period.lines.reduce(
        (sum, line) => sum + (line.plannedMinor === null ? 0 : num(line.plannedMinor)), 0);
      const actualBudgeted = period.lines.reduce(
        (sum, line) => sum + (line.plannedMinor === null ? 0 : num(line.actualMinor)), 0);
      const actual = period.lines.reduce((sum, line) => sum + num(line.actualMinor), 0);
      period.totals = {
        plannedMinor: planned.toFixed(0),
        actualBudgetedMinor: actualBudgeted.toFixed(0),
        varianceMinor: (planned - actualBudgeted).toFixed(0),
        actualMinor: actual.toFixed(0),
        unbudgetedMinor: (actual - actualBudgeted).toFixed(0),
      };
      return ok(period);
    },

    saveBudget: async (input) => {
      plans[input.categoryId] = num(input.plannedMinor).toFixed(0);
      return write(input.categoryId);
    },

    spendingTotal: async (from: string, to: string): Promise<FinanceResult<SpendingTotal>> => {
      const rows = expenses.filter((row) => !row.deleted && row.spentOn >= from && row.spentOn <= to);
      return ok({
        from,
        to,
        amountMinor: rows.reduce((sum, row) => sum + num(row.amountMinor), 0).toFixed(0),
        expenseCount: rows.length,
      });
    },
  };
}
