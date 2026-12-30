import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, Plus, Receipt, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import {
  fromMinor,
  getFinanceRepository,
  toMinor,
  type CategoryRow,
  type ExpenseRow,
  type FinanceCapabilities,
  type SpendingTotal,
  type SupplierRow,
} from '../../core/finance';
import { formatDate, formatMoneyMinor } from '../../core/format';
import { DateField } from '../components/DateField';
import './expenses.css';

/**
 * What the group spent, and the headings it files spending under.
 *
 * Four rules the screen keeps:
 *  * **the total is the server's.** It comes from `app.finance_spending_total` for the month on screen, which is the
 *    same function the budget screen asks, so two screens cannot print two totals for one month;
 *  * **a removed expense is not in the total.** The server filters it, the row stays in the list behind a checkbox, and
 *    restoring it puts it back in the same sum — the row is a fact, its effect is a decision;
 *  * **the heading is a choice from the organisation's own list**, never a typed word: that is what makes the budget's
 *    per-heading figures mean anything;
 *  * **a refusal is a sentence from the locales.** The server answers a code and its parameters, and
 *    `finance.problem.<code>` is the sentence, with the numbers the server counted.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | {
      kind: 'ready';
      expenses: ExpenseRow[];
      categories: CategoryRow[];
      suppliers: SupplierRow[];
      total: SpendingTotal;
      capabilities: FinanceCapabilities;
    };

interface Draft {
  categoryId: string;
  supplierId: string;
  description: string;
  reference: string;
  /** What the person types, in pounds. It is turned into whole piastres at the moment of saving. */
  amountEgp: string;
  spentOn: string;
}

const today = (): string => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

const EMPTY_DRAFT = (): Draft => ({
  categoryId: '',
  supplierId: '',
  description: '',
  reference: '',
  amountEgp: '',
  spentOn: today(),
});

/** The first and last day of a month, as the database wants them: a period, not a timestamp. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const last = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from: first, to: last };
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function Expenses() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getFinanceRepository();

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const range = useMemo(() => monthRange(year, month), [year, month]);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'finance.states.not_configured', reason: 'not_configured' });
      return;
    }
    const capabilities = await guard(() => repo.capabilities(), () => setLoad({ kind: 'failed', messageKey: 'finance.states.error', reason: 'error' }));
    if (!capabilities) return;;
    if (!capabilities.ok) {
      setLoad({ kind: 'failed', messageKey: capabilities.messageKey, reason: capabilities.reason });
      return;
    }
    if (!capabilities.data.view) {
      setLoad({ kind: 'failed', messageKey: 'finance.states.forbidden', reason: 'forbidden' });
      return;
    }
    const answers = await guard(() => Promise.all([
      repo.expenses({
        from: range.from,
        to: range.to,
        categoryId: categoryFilter === '' ? null : categoryFilter,
        includeDeleted,
      }),
      repo.categories(false),
      repo.suppliers({}),
      repo.spendingTotal(range.from, range.to),
    ]), () => setLoad({ kind: 'failed', messageKey: 'finance.states.error', reason: 'error' }));
    if (!answers) return;
    const [expenses, categories, suppliers, total] = answers;
    if (!expenses.ok) {
      setLoad({ kind: 'failed', messageKey: expenses.messageKey, reason: expenses.reason });
      return;
    }
    if (!categories.ok) {
      setLoad({ kind: 'failed', messageKey: categories.messageKey, reason: categories.reason });
      return;
    }
    if (!suppliers.ok) {
      setLoad({ kind: 'failed', messageKey: suppliers.messageKey, reason: suppliers.reason });
      return;
    }
    if (!total.ok) {
      setLoad({ kind: 'failed', messageKey: total.messageKey, reason: total.reason });
      return;
    }
    setLoad({
      kind: 'ready',
      expenses: expenses.data,
      categories: categories.data,
      suppliers: suppliers.data,
      total: total.data,
      capabilities: capabilities.data,
    });
  }, [repo, range.from, range.to, categoryFilter, includeDeleted]);

  useEffect(() => {
    void read();
  }, [read]);

  const startNew = () => {
    setDraft({ ...EMPTY_DRAFT(), categoryId: categoryFilter });
    setEditing(null);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const startEdit = (expense: ExpenseRow) => {
    setDraft({
      categoryId: expense.categoryId,
      supplierId: expense.supplierId ?? '',
      description: expense.description,
      reference: expense.reference ?? '',
      amountEgp: fromMinor(expense.amountMinor),
      spentOn: expense.spentOn,
    });
    setEditing(expense.expenseId);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const refused = (result: { refusal?: { code: string; params: Record<string, string> }; reason?: string }) => {
    setProblem(
      result.refusal
        ? t(`finance.problem.${result.refusal.code}`, result.refusal.params)
        : t(`finance.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
    );
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveExpense(
      {
        categoryId: draft.categoryId,
        supplierId: draft.supplierId === '' ? null : draft.supplierId,
        reference: draft.reference.trim() === '' ? null : draft.reference.trim(),
        description: draft.description.trim(),
        amountMinor: toMinor(draft.amountEgp),
        spentOn: draft.spentOn,
      },
      editing,
    );
    setBusy(false);
    if (!result.ok) {
      refused(result);
      return;
    }
    setFormOpen(false);
    setNotice(editing === null ? t('finance.notices.recorded') : t('finance.notices.corrected'));
    setEditing(null);
    await read();
  };

  const remove = async (expense: ExpenseRow) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.deleteExpense(expense.expenseId, !expense.deleted);
    setBusy(false);
    if (!result.ok) {
      refused(result);
      return;
    }
    setNotice(expense.deleted ? t('finance.notices.restored') : t('finance.notices.removed'));
    await read();
  };

  if (load.kind === 'loading') return <p className="fn-empty">{t('finance.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="fn-page">
        <h1 className="fn-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('finance.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { expenses, categories, suppliers, total, capabilities } = load;
  const canWrite = capabilities.create || capabilities.update;

  return (
    <div className="fn-page">
      <header>
        <p className="fn-eyebrow">{t('finance.eyebrow')}</p>
        <h1 className="fn-title">{t('finance.title')}</h1>
        <p className="fn-sub">{t('finance.subtitle')}</p>
      </header>

      {problem && <p className="fn-problem">{problem}</p>}
      {notice && (
        <p className="fn-saved">
          <Check size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      <section className="fn-card">
        <div className="fn-bar">
          <label className="fn-field fn-field--inline">
            <span className="fn-label">{t('finance.period.month')}</span>
            <select
              className="as-select fn-select"
              value={month}
              onChange={(event) => setMonth(Number(event.target.value))}
              aria-label={t('finance.period.month')}
            >
              {MONTHS.map((value) => (
                <option key={value} value={value}>
                  {t(`finance.period.months.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="fn-field fn-field--inline">
            <span className="fn-label">{t('finance.period.year')}</span>
            <select
              className="as-select fn-select"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
              aria-label={t('finance.period.year')}
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="fn-field fn-field--inline">
            <span className="fn-label">{t('finance.filters.category')}</span>
            <select
              className="as-select fn-select"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label={t('finance.filters.category')}
            >
              <option value="">{t('finance.filters.allCategories')}</option>
              {categories.map((category) => (
                <option key={category.categoryId} value={category.categoryId}>
                  {arabic ? category.nameAr : (category.nameEn ?? category.nameAr)}
                </option>
              ))}
            </select>
          </label>
          <span className="fn-bar__spacer" />
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={startNew}>
              <Plus size={14} aria-hidden="true" /> {t('finance.newExpense')}
            </button>
          )}
        </div>

        <div className="fn-summary">
          <div>
            <span className="fn-summary__label">{t('finance.summary.spent')}</span>
            <span className="fn-summary__value" dir="ltr">
              {formatMoneyMinor(Number(total.amountMinor))}
            </span>
          </div>
          <div>
            <span className="fn-summary__label">{t('finance.summary.count')}</span>
            <span className="fn-summary__value">{t('finance.expenseCount', { count: total.expenseCount })}</span>
          </div>
          <label className="as-check">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(event) => setIncludeDeleted(event.target.checked)}
            />
            {t('finance.includeRemoved')}
          </label>
        </div>

        {formOpen && (
          <div className="fn-form" aria-label={editing ? t('finance.editTitle') : t('finance.newTitle')}>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-category">
                {t('finance.fields.category')}
              </label>
              <select
                id="fn-category"
                className="as-select"
                value={draft.categoryId}
                onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}
              >
                <option value="">{t('finance.fields.categoryPlaceholder')}</option>
                {categories.map((category) => (
                  <option key={category.categoryId} value={category.categoryId}>
                    {arabic ? category.nameAr : (category.nameEn ?? category.nameAr)}
                  </option>
                ))}
              </select>
            </div>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-supplier">
                {t('finance.fields.supplier')}
              </label>
              <select
                id="fn-supplier"
                className="as-select"
                value={draft.supplierId}
                onChange={(event) => setDraft({ ...draft, supplierId: event.target.value })}
              >
                <option value="">{t('finance.fields.supplierNone')}</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.supplierId} value={supplier.supplierId}>
                    {arabic ? supplier.nameAr : (supplier.nameEn ?? supplier.nameAr)}
                  </option>
                ))}
              </select>
            </div>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-amount">
                {t('finance.fields.expenseAmount')}
              </label>
              <input
                id="fn-amount"
                className="as-input"
                dir="ltr"
                inputMode="decimal"
                value={draft.amountEgp}
                onChange={(event) => setDraft({ ...draft, amountEgp: event.target.value })}
                placeholder="0.00"
              />
              <span className="fn-hint">{t('finance.fields.amountHint')}</span>
            </div>
            <DateField
              id="fn-spent-on"
              mode="date"
              label={t('finance.fields.spentOn')}
              value={draft.spentOn}
              onChange={(value) => setDraft({ ...draft, spentOn: value })}
            />
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-description">
                {t('finance.fields.description')}
              </label>
              <input
                id="fn-description"
                className="as-input"
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
            </div>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-reference">
                {t('finance.fields.reference')}
              </label>
              <input
                id="fn-reference"
                className="as-input"
                dir="ltr"
                value={draft.reference}
                onChange={(event) => setDraft({ ...draft, reference: event.target.value })}
              />
            </div>
            <div className="fn-actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy}>
                {busy ? t('finance.saving') : t('finance.save')}
              </button>
              <button
                type="button"
                className="as-btn"
                onClick={() => {
                  setFormOpen(false);
                  setEditing(null);
                }}
                disabled={busy}
              >
                {t('finance.cancel')}
              </button>
            </div>
          </div>
        )}

        {expenses.length === 0 ? (
          <p className="fn-empty">{t('finance.empty.expenses')}</p>
        ) : (
          <table className="fn-table">
            <thead>
              <tr>
                <th scope="col">{t('finance.columns.spentOn')}</th>
                <th scope="col">{t('finance.columns.category')}</th>
                <th scope="col">{t('finance.columns.description')}</th>
                <th scope="col">{t('finance.columns.supplier')}</th>
                <th scope="col">{t('finance.columns.expenseAmount')}</th>
                <th scope="col">{t('finance.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((expense) => (
                <tr key={expense.expenseId} data-removed={expense.deleted ? 'true' : 'false'}>
                  <td data-label={t('finance.columns.spentOn')}>
                    <span className="fn-date">{formatDate(expense.spentOn, arabic ? 'ar' : 'en')}</span>
                  </td>
                  <td data-label={t('finance.columns.category')}>
                    {arabic ? expense.categoryNameAr : (expense.categoryNameEn ?? expense.categoryNameAr)}
                  </td>
                  <td data-label={t('finance.columns.description')}>
                    <span className="fn-desc">{expense.description}</span>
                    {expense.reference && <span className="fn-ref" dir="ltr"> {expense.reference}</span>}
                    {expense.deleted && <span className="as-badge as-badge--plain"> {t('finance.removed')}</span>}
                  </td>
                  <td data-label={t('finance.columns.supplier')}>{expense.supplierNameAr ?? t('finance.noSupplier')}</td>
                  <td data-label={t('finance.columns.expenseAmount')} className="fn-num" dir="ltr">
                    {formatMoneyMinor(Number(expense.amountMinor), expense.currency)}
                  </td>
                  <td data-label={t('finance.columns.actions')}>
                    <div className="fn-row-actions">
                      {capabilities.update && !expense.deleted && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => startEdit(expense)} disabled={busy}>
                          {t('finance.edit')}
                        </button>
                      )}
                      {capabilities.delete && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => void remove(expense)} disabled={busy}>
                          {expense.deleted ? (
                            <>
                              <RotateCcw size={13} aria-hidden="true" /> {t('finance.restore')}
                            </>
                          ) : (
                            <>
                              <Trash2 size={13} aria-hidden="true" /> {t('finance.remove')}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!canWrite && <p className="fn-hint">{t('finance.readOnly')}</p>}
      </section>

      <section className="fn-card">
        <div className="fn-bar">
          <button
            type="button"
            className="as-btn as-btn--sm"
            onClick={() => setCategoriesOpen((open) => !open)}
            aria-expanded={categoriesOpen}
          >
            <Receipt size={14} aria-hidden="true" /> {t('finance.categories.toggle')}
          </button>
          <span className="fn-hint">{t('finance.categories.hint')}</span>
        </div>
        {categoriesOpen && (
          <CategoryPanel
            categories={categories}
            capabilities={capabilities}
            onChanged={() => void read()}
            onProblem={setProblem}
            onNotice={setNotice}
          />
        )}
      </section>

      <p className="fn-hint">
        <Link className="fn-link" to="/admin/expenses/budget">
          <TriangleAlert size={13} aria-hidden="true" /> {t('finance.budgetLink')}
        </Link>
      </p>
    </div>
  );
}

/** The headings, which are the vocabulary the form above is written in. */
function CategoryPanel({
  categories,
  capabilities,
  onChanged,
  onProblem,
  onNotice,
}: {
  categories: CategoryRow[];
  capabilities: FinanceCapabilities;
  onChanged: () => void;
  onProblem: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getFinanceRepository();
  const [code, setCode] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    onProblem('');
    const result = await repo.saveCategory({
      code: code.trim(),
      nameAr: nameAr.trim(),
      nameEn: nameEn.trim() === '' ? null : nameEn.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      onProblem(
        result.refusal
          ? t(`finance.problem.${result.refusal.code}`, result.refusal.params)
          : t('finance.states.error'),
      );
      return;
    }
    setCode('');
    setNameAr('');
    setNameEn('');
    onNotice(t('finance.notices.categoryAdded'));
    onChanged();
  };

  return (
    <div className="fn-categories">
      <ul className="fn-list">
        {categories.length === 0 && <li className="fn-empty">{t('finance.categories.empty')}</li>}
        {categories.map((category) => (
          <li key={category.categoryId} className="fn-list__row">
            <span className="fn-code" dir="ltr">{category.code}</span>
            <span className="fn-list__name">{arabic ? category.nameAr : (category.nameEn ?? category.nameAr)}</span>
            {capabilities.update && (
              <button
                type="button"
                className="as-btn as-btn--sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const result = await repo.archiveCategory(category.categoryId, true);
                  setBusy(false);
                  if (!result.ok) {
                    onProblem(
                      result.refusal
                        ? t(`finance.problem.${result.refusal.code}`, result.refusal.params)
                        : t('finance.states.error'),
                    );
                    return;
                  }
                  onNotice(t('finance.notices.categoryRetired'));
                  onChanged();
                }}
              >
                {t('finance.categories.retire')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {capabilities.create && (
        <div className="fn-form fn-form--tight">
          <div className="fn-field">
            <label className="fn-label" htmlFor="fn-cat-code">{t('finance.categories.code')}</label>
            <input
              id="fn-cat-code"
              className="as-input"
              dir="ltr"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="uniforms"
            />
          </div>
          <div className="fn-field">
            <label className="fn-label" htmlFor="fn-cat-name-ar">{t('finance.categories.nameAr')}</label>
            <input
              id="fn-cat-name-ar"
              className="as-input"
              value={nameAr}
              onChange={(event) => setNameAr(event.target.value)}
            />
          </div>
          <div className="fn-field">
            <label className="fn-label" htmlFor="fn-cat-name-en">{t('finance.categories.nameEn')}</label>
            <input
              id="fn-cat-name-en"
              className="as-input"
              dir="ltr"
              value={nameEn}
              onChange={(event) => setNameEn(event.target.value)}
            />
          </div>
          <div className="fn-actions">
            <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={() => void add()} disabled={busy}>
              {t('finance.categories.add')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
