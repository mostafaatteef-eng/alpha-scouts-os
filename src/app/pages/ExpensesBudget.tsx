import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, TriangleAlert } from 'lucide-react';
import { fromMinor, getFinanceRepository, toMinor, type BudgetPeriod, type FinanceCapabilities } from '../../core/finance';
import { formatMoneyMinor } from '../../core/format';
import { monthRange } from './Expenses';
import './expenses.css';

/**
 * What was planned for the month, against what was spent.
 *
 * The three rules this screen keeps, and they are the whole reason it exists as its own screen:
 *  * **the arithmetic is the server's.** Plan, actual and variance come from `app.finance_budget_period` (0102). The
 *    screen subtracts nothing: two places that subtract produce two answers the first time one of them rounds;
 *  * **"not planned" is not zero.** A heading with no plan in the month answers `null`, and the screen says «مش معروف»
 *    — printing 0 would state that the organisation planned to spend nothing there, which is a different claim and
 *    usually a false one;
 *  * **spending under a heading nobody planned for is reported apart.** It is not folded into the variance, because a
 *    variance that includes money the plan never covered blames the plan for it.
 *
 * There is no income here. Revenue belongs to M13 (fees and subscriptions) and this module has no table for it, so the
 * screen says what it shows — spending — and does not print an empty income column that reads as zero income.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; period: BudgetPeriod; capabilities: FinanceCapabilities };

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function ExpensesBudget() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getFinanceRepository();

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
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
    const period = await guard(() => repo.budgetPeriod(range.from, range.to), () => setLoad({ kind: 'failed', messageKey: 'finance.states.error', reason: 'error' }));
    if (!period) return;;
    if (!period.ok) {
      setLoad({ kind: 'failed', messageKey: period.messageKey, reason: period.reason });
      return;
    }
    setLoad({ kind: 'ready', period: period.data, capabilities: capabilities.data });
    setEdits({});
  }, [repo, range.from, range.to]);

  useEffect(() => {
    void read();
  }, [read]);

  const savePlanned = async (categoryId: string, current: string | null) => {
    const value = (edits[categoryId] ?? current ?? '').trim();
    setBusy(categoryId);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveBudget({ categoryId, periodStart: range.from, plannedMinor: toMinor(value) });
    setBusy(null);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`finance.problem.${result.refusal.code}`, result.refusal.params)
          : t(`finance.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
      );
      return;
    }
    setNotice(t('finance.budget.saved'));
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

  const { period, capabilities } = load;
  const partialPlan = period.monthsPlanned < period.monthsInRange;
  const unbudgeted = Number(period.totals.unbudgetedMinor) > 0;

  return (
    <div className="fn-page">
      <header>
        <p className="fn-eyebrow">{t('finance.eyebrow')}</p>
        <h1 className="fn-title">{t('finance.budget.title')}</h1>
        <p className="fn-sub">{t('finance.budget.subtitle')}</p>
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
          <span className="fn-bar__spacer" />
          <span className="fn-hint">{t('finance.budget.spendingOnly')}</span>
        </div>

        <div className="fn-summary fn-summary--totals">
          <div>
            <span className="fn-summary__label">{t('finance.budget.planned')}</span>
            <span className="fn-summary__value" dir="ltr">{formatMoneyMinor(Number(period.totals.plannedMinor))}</span>
          </div>
          <div>
            <span className="fn-summary__label">{t('finance.budget.actual')}</span>
            <span className="fn-summary__value" dir="ltr">{formatMoneyMinor(Number(period.totals.actualMinor))}</span>
          </div>
          <div>
            <span className="fn-summary__label">{t('finance.budget.variance')}</span>
            {/*
              The direction is written, not implied by a sign: «EGP 849.50» alone does not say whether the month came in
              under its plan or over it, and the two readings are opposite. The word comes from the sign of the number
              the server computed — never from the screen's own subtraction.
            */}
            <span
              className={`fn-summary__value${Number(period.totals.varianceMinor) < 0 ? ' fn-over' : ' fn-under'}`}
              dir="rtl"
            >
              {Number(period.totals.varianceMinor) < 0
                ? t('finance.budget.over', { amount: formatMoneyMinor(Math.abs(Number(period.totals.varianceMinor))) })
                : t('finance.budget.under', { amount: formatMoneyMinor(Number(period.totals.varianceMinor)) })}
            </span>
          </div>
        </div>

        {partialPlan && (
          <p className="fn-note">
            <TriangleAlert size={13} aria-hidden="true" /> {t('finance.budget.partialPlan')}
          </p>
        )}
        {unbudgeted && (
          <p className="fn-note">
            <TriangleAlert size={13} aria-hidden="true" />{' '}
            {t('finance.budget.unbudgeted', { amount: formatMoneyMinor(Number(period.totals.unbudgetedMinor)) })}
          </p>
        )}

        {period.lines.length === 0 ? (
          <p className="fn-empty">{t('finance.budget.empty')}</p>
        ) : (
          <table className="fn-table">
            <thead>
              <tr>
                <th scope="col">{t('finance.columns.category')}</th>
                <th scope="col">{t('finance.budget.planned')}</th>
                <th scope="col">{t('finance.budget.actual')}</th>
                <th scope="col">{t('finance.budget.variance')}</th>
                <th scope="col">{t('finance.budget.expenses')}</th>
                {capabilities.budget && <th scope="col">{t('finance.columns.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {period.lines.map((line) => {
                const known = line.plannedMinor !== null;
                const over = known && Number(line.varianceMinor) < 0;
                return (
                  <tr key={line.categoryId} data-over={over ? 'true' : 'false'}>
                    <td data-label={t('finance.columns.category')}>
                      <span className="fn-name">{arabic ? line.nameAr : (line.nameEn ?? line.nameAr)}</span>
                      {line.archived && <span className="as-badge as-badge--plain"> {t('finance.retired')}</span>}
                    </td>
                    <td data-label={t('finance.budget.planned')} className="fn-num">
                      {capabilities.budget ? (
                        <input
                          className="as-input fn-amount-input"
                          dir="ltr"
                          inputMode="decimal"
                          aria-label={`${t('finance.budget.planned')} — ${line.nameAr}`}
                          value={edits[line.categoryId] ?? fromMinor(line.plannedMinor)}
                          placeholder={t('finance.budget.notPlanned')}
                          onChange={(event) =>
                            setEdits({ ...edits, [line.categoryId]: event.target.value })
                          }
                        />
                      ) : known ? (
                        <span dir="ltr">{formatMoneyMinor(Number(line.plannedMinor ?? '0'))}</span>
                      ) : (
                        <span className="fn-unknown">{t('finance.budget.notPlanned')}</span>
                      )}
                    </td>
                    <td data-label={t('finance.budget.actual')} className="fn-num" dir="ltr">
                      {formatMoneyMinor(Number(line.actualMinor))}
                    </td>
                    <td data-label={t('finance.budget.variance')} className="fn-num">
                      {known ? (
                        <span className={over ? 'fn-over' : 'fn-under'} dir="ltr">
                          {formatMoneyMinor(Number(line.varianceMinor ?? '0'))}
                        </span>
                      ) : (
                        <span className="fn-unknown">{t('finance.budget.unknown')}</span>
                      )}
                    </td>
                    <td data-label={t('finance.budget.expenses')} className="fn-num">
                      {t('finance.expenseCount', { count: line.expenseCount })}
                    </td>
                    {capabilities.budget && (
                      <td data-label={t('finance.columns.actions')}>
                        <div className="fn-row-actions">
                          <button
                            type="button"
                            className="as-btn as-btn--sm"
                            disabled={busy !== null}
                            onClick={() => void savePlanned(line.categoryId, line.plannedMinor)}
                          >
                            {busy === line.categoryId ? t('finance.saving') : t('finance.budget.savePlan')}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {!capabilities.budget && <p className="fn-hint">{t('finance.budget.readOnly')}</p>}
      </section>

      <p className="fn-hint">
        <Link className="fn-link" to="/admin/expenses">
          {t('finance.budget.backToExpenses')}
        </Link>
      </p>
    </div>
  );
}
