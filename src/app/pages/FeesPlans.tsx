import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import {
  cairoToday, fromPiastres, getFeesRepository, toPiastres,
  type FeesPlan, type FeesYear, type FeesProblem,
} from '../../core/fees';
import { formatMoneyMinor, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './fees.css';

/**
 * The plans the administration defines: a name, a fee for the year, and how many payments it may be settled in.
 *
 * The screen adds nothing up. Every number under a plan (subscribers, invoiced, collected) comes from `app.fees_plans`,
 * which reads the same invoices the invoices screen reads — so the two screens cannot disagree about what a plan
 * collected.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; years: FeesYear[] };

interface FormState {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  amount: string;
  instalments: string;
  dueOn: string;
  notes: string;
  isActive: boolean;
}

const EMPTY: FormState = { id: '', code: '', nameAr: '', nameEn: '', amount: '', instalments: '1', dueOn: '', notes: '', isActive: true };

export function FeesPlans() {
  const { t } = useTranslation();
  const repo = getFeesRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [yearId, setYearId] = useState('');
  const [plans, setPlans] = useState<{ kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: FeesPlan[] }>({ kind: 'loading' });
  const [form, setForm] = useState<FormState>(EMPTY);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<FeesProblem | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const readYears = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'fees.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await repo.years();
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', years: result.data });
    setYearId((current) => (current !== '' ? current : (result.data.find((y) => y.isCurrent) ?? result.data[0])?.id ?? ''));
  }, [repo]);

  useEffect(() => { void readYears(); }, [readYears]);

  const readPlans = useCallback(async () => {
    if (yearId === '') return;
    setPlans({ kind: 'loading' });
    const result = await repo.plans(yearId);
    setPlans(result.ok ? { kind: 'ready', rows: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo, yearId]);

  useEffect(() => { void readPlans(); }, [readPlans]);

  const submit = async () => {
    setProblem(null);
    setSaved(false);
    const amountMinor = toPiastres(form.amount);
    if (amountMinor === null) {
      setProblem({ code: 'amount_invalid', params: {} });
      return;
    }
    setBusy(true);
    const result = await repo.savePlan({
      id: form.id,
      code: form.code.trim(),
      nameAr: form.nameAr.trim(),
      nameEn: form.nameEn.trim(),
      stageId: '',
      amountMinor,
      instalments: form.instalments,
      dueOn: form.dueOn,
      notes: form.notes,
      isActive: form.isActive,
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setSaved(true);
    setForm(EMPTY);
    setOpen(false);
    await readPlans();
  };

  if (load.kind === 'loading') {
    return (
      <div className="fz-page">
        <header><p className="fz-eyebrow">{t('fees.eyebrow')}</p><h1 className="fz-title">{t('fees.plans.title')}</h1></header>
        <p className="fz-state">{t('fees.states.loading')}</p>
      </div>
    );
  }

  if (load.kind === 'failed') {
    return (
      <div className="fz-page">
        <header><p className="fz-eyebrow">{t('fees.eyebrow')}</p><h1 className="fz-title">{t('fees.plans.title')}</h1></header>
        <div className="fz-state--card">
          <h2>{t(load.messageKey)}</h2>
          {load.reason === 'no_session' && <Link className="as-btn as-btn--primary" to="/login">{t('fees.states.goToSignIn')}</Link>}
        </div>
      </div>
    );
  }

  const current = load.years.find((year) => year.id === yearId) ?? null;

  return (
    <div className="fz-page">
      <header>
        <p className="fz-eyebrow">{t('fees.eyebrow')}</p>
        <h1 className="fz-title">{t('fees.plans.title')}</h1>
        <p className="fz-sub">
          <span>{t('fees.plans.sub')}</span>
          {current && (
            <span className="fz-count">
              {t('fees.year.summary', {
                code: current.code,
                plans: formatNumber(current.plans),
                subscribed: formatNumber(current.subscribed),
              })}
            </span>
          )}
        </p>
      </header>

      {load.years.length === 0 ? (
        <section className="fz-card">
          <h2 className="fz-card__title">{t('fees.year.none')}</h2>
          <p className="fz-hint">{t('fees.year.noneHint')}</p>
        </section>
      ) : (
        <>
          <section className="fz-card">
            <div className="fz-filters">
              <label className="fz-field">
                <span className="fz-field__label">{t('fees.year.label')}</span>
                <select className="fz-input" value={yearId} onChange={(event) => { setYearId(event.target.value); setOpen(false); setForm(EMPTY); }}>
                  {load.years.map((year) => (
                    <option key={year.id} value={year.id}>
                      {year.code}{year.isCurrent ? ` — ${t('fees.year.current')}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="as-btn as-btn--primary"
                onClick={() => { setForm({ ...EMPTY, dueOn: cairoToday() }); setOpen(true); setProblem(null); setSaved(false); }}
              >
                <Plus size={14} aria-hidden="true" /> {t('fees.plans.add')}
              </button>
            </div>
          </section>

          {(open || form.id !== '') && (
            <section className="fz-card" aria-label={t('fees.plans.formTitle')}>
              <div className="fz-card__head"><h2 className="fz-card__title">{form.id === '' ? t('fees.plans.add') : t('fees.plans.edit')}</h2></div>
              <div className="fz-form">
                <label className="fz-field">
                  <span className="fz-field__label">{t('fees.plans.code')}</span>
                  <input className="fz-input" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} dir="ltr" />
                </label>
                <label className="fz-field">
                  <span className="fz-field__label">{t('fees.plans.name')}</span>
                  <input className="fz-input" value={form.nameAr} onChange={(event) => setForm({ ...form, nameAr: event.target.value })} />
                </label>
                <label className="fz-field">
                  <span className="fz-field__label">{t('fees.plans.nameEn')}</span>
                  <input className="fz-input" value={form.nameEn} onChange={(event) => setForm({ ...form, nameEn: event.target.value })} dir="ltr" />
                </label>
                <label className="fz-field">
                  <span className="fz-field__label">{t('fees.plans.amount')}</span>
                  <input className="fz-input fz-input--num" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} dir="ltr" inputMode="decimal" />
                </label>
                <label className="fz-field">
                  <span className="fz-field__label">{t('fees.plans.instalments')}</span>
                  <input className="fz-input fz-input--num" value={form.instalments} onChange={(event) => setForm({ ...form, instalments: event.target.value })} dir="ltr" inputMode="numeric" />
                </label>
                <div className="fz-field">
                  <DateField mode="date" label={t('fees.plans.dueOn')} value={form.dueOn} onChange={(value) => setForm({ ...form, dueOn: value })} />
                </div>
                <label className="fz-field">
                  <span className="fz-field__label">{t('fees.plans.notes')}</span>
                  <input className="fz-input" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
                </label>
                <label className="fz-check">
                  <input type="checkbox" checked={form.isActive} onChange={(event) => setForm({ ...form, isActive: event.target.checked })} />
                  {t('fees.plans.active')}
                </label>
              </div>
              {problem && <p className="fz-problem" role="alert">{t(`fees.problem.${problem.code}`, problem.params)}</p>}
              <div className="fz-actions">
                <button type="button" className="as-btn as-btn--primary" onClick={() => void submit()} disabled={busy}>
                  {busy ? t('fees.actions.saving') : t('fees.actions.save')}
                </button>
                <button type="button" className="as-btn" onClick={() => { setOpen(false); setForm(EMPTY); setProblem(null); }}>
                  {t('fees.actions.cancel')}
                </button>
              </div>
            </section>
          )}

          {saved && <p className="fz-ok" role="status">{t('fees.plans.saved')}</p>}

          <section className="fz-card" aria-label={t('fees.plans.list')}>
            <div className="fz-card__head">
              <h2 className="fz-card__title">{t('fees.plans.list')}</h2>
              {plans.kind === 'ready' && <span className="fz-count">{t('fees.plans.count', { n: formatNumber(plans.rows.length) })}</span>}
            </div>
            {plans.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
            {plans.kind === 'failed' && <p className="fz-state">{t(plans.messageKey)}</p>}
            {plans.kind === 'ready' && plans.rows.length === 0 && <p className="fz-state">{t('fees.plans.empty')}</p>}
            {plans.kind === 'ready' && plans.rows.length > 0 && (
              <table className="fz-table">
                <thead>
                  <tr>
                    <th scope="col">{t('fees.plans.plan')}</th>
                    <th scope="col">{t('fees.plans.fee')}</th>
                    <th scope="col">{t('fees.plans.subscribers')}</th>
                    <th scope="col">{t('fees.plans.collected')}</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.rows.map((plan) => (
                    <tr key={plan.id} data-selected={form.id === plan.id}>
                      <th scope="row">
                        <button
                          type="button"
                          className="fz-rowbtn"
                          onClick={() => { setForm({ id: plan.id, code: plan.code, nameAr: plan.nameAr, nameEn: plan.nameEn ?? '', amount: fromPiastres(plan.amountMinor), instalments: String(plan.instalments), dueOn: plan.dueOn, notes: plan.notes ?? '', isActive: plan.isActive }); setOpen(true); setProblem(null); setSaved(false); }}
                          aria-pressed={form.id === plan.id}
                          aria-label={t('fees.plans.editOne', { name: plan.nameAr })}
                        >
                          <span className="fz-name">{plan.nameAr}</span>
                          <span className="fz-code" dir="ltr">{plan.code}{plan.isActive ? '' : ` — ${t('fees.plans.inactive')}`}</span>
                        </button>
                      </th>
                      <td className="fz-num" data-label={t('fees.plans.fee')} dir="ltr">{formatMoneyMinor(plan.amountMinor)}</td>
                      <td className="fz-num" data-label={t('fees.plans.subscribers')} dir="ltr">{formatNumber(plan.subscribers)}</td>
                      <td className="fz-num fz-num--paid" data-label={t('fees.plans.collected')} dir="ltr">{formatMoneyMinor(plan.collectedMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
