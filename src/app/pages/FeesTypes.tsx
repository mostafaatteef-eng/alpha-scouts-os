import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import {
  cairoToday, fromPiastres, getFeesRepository, toPiastres,
  type FeesPlan, type FeesProblem,
} from '../../core/fees';
import { formatMoneyMinor, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './fees.css';
import { guard } from '../guard';

/**
 * The subscription types: a monthly subscription and an activity subscription, each with its fee, its instalments and
 * its due date.
 *
 * This is the plans screen's work, kept and moved. The owner's decision of 2026-12-28 was that the money area has no
 * «خطط» subject of its own — what a subscription costs belongs to the subscription — so the fee is edited here, inside
 * the subscriptions screen, and the separate screen, tab and menu entry are gone. Nothing under it changed: the same
 * `app.fees_plans` read, the same `fees_plan_save` write, and the same numbers (subscribers, invoiced, collected) that
 * the invoices screen counts.
 */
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

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: FeesPlan[] };

export function FeesTypes({ yearId, onSaved }: { yearId: string; onSaved?: () => void }) {
  const { t } = useTranslation();
  const repo = getFeesRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [form, setForm] = useState<FormState>(EMPTY);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<FeesProblem | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const read = useCallback(async () => {
    if (yearId === '') return;
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.plans(yearId), () => setLoad({ kind: 'failed', messageKey: 'fees.states.unknown' }));
    if (!result) return;
    setLoad(result.ok ? { kind: 'ready', rows: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo, yearId]);

  useEffect(() => { void read(); }, [read]);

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
    await read();
    onSaved?.();
  };

  return (
    <details className="fz-types">
      <summary className="fz-types__summary">{t('fees.types.show')}</summary>
      <p className="fz-hint">{t('fees.types.sub')}</p>

      <div className="fz-filters">
        <button
          type="button"
          className="as-btn as-btn--primary"
          onClick={() => { setForm({ ...EMPTY, dueOn: cairoToday() }); setOpen(true); setProblem(null); setSaved(false); }}
        >
          <Plus size={14} aria-hidden="true" /> {t('fees.types.add')}
        </button>
      </div>

      {(open || form.id !== '') && (
        <section className="fz-card" aria-label={t('fees.types.formTitle')}>
          <div className="fz-card__head">
            <h2 className="fz-card__title">{form.id === '' ? t('fees.types.add') : t('fees.types.edit')}</h2>
          </div>
          <div className="fz-form">
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.types.code')}</span>
              <input className="fz-input" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} dir="ltr" />
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.types.name')}</span>
              <input className="fz-input" value={form.nameAr} onChange={(event) => setForm({ ...form, nameAr: event.target.value })} />
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.types.nameEn')}</span>
              <input className="fz-input" value={form.nameEn} onChange={(event) => setForm({ ...form, nameEn: event.target.value })} dir="ltr" />
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.types.amount')}</span>
              <input className="fz-input fz-input--num" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} dir="ltr" inputMode="decimal" />
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.types.instalments')}</span>
              <input className="fz-input fz-input--num" value={form.instalments} onChange={(event) => setForm({ ...form, instalments: event.target.value })} dir="ltr" inputMode="numeric" />
            </label>
            <div className="fz-field">
              <DateField mode="date" label={t('fees.types.dueOn')} value={form.dueOn} onChange={(value) => setForm({ ...form, dueOn: value })} />
            </div>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.types.notes')}</span>
              <input className="fz-input" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
            <label className="fz-check">
              <input type="checkbox" checked={form.isActive} onChange={(event) => setForm({ ...form, isActive: event.target.checked })} />
              {t('fees.types.active')}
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

      {saved && <p className="fz-ok" role="status">{t('fees.types.saved')}</p>}

      <section className="fz-card" aria-label={t('fees.types.list')}>
        <div className="fz-card__head">
          <h2 className="fz-card__title">{t('fees.types.list')}</h2>
          {load.kind === 'ready' && <span className="fz-count">{t('fees.types.count', { n: formatNumber(load.rows.length) })}</span>}
        </div>
        {load.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
        {load.kind === 'failed' && <p className="fz-state">{t(load.messageKey)}</p>}
        {load.kind === 'ready' && load.rows.length === 0 && <p className="fz-state">{t('fees.types.empty')}</p>}
        {load.kind === 'ready' && load.rows.length > 0 && (
          <table className="fz-table">
            <thead>
              <tr>
                <th scope="col">{t('fees.types.plan')}</th>
                <th scope="col">{t('fees.types.fee')}</th>
                <th scope="col">{t('fees.types.subscribers')}</th>
                <th scope="col">{t('fees.types.collected')}</th>
              </tr>
            </thead>
            <tbody>
              {load.rows.map((plan) => (
                <tr key={plan.id} data-selected={form.id === plan.id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="fz-rowbtn"
                      onClick={() => { setForm({ id: plan.id, code: plan.code, nameAr: plan.nameAr, nameEn: plan.nameEn ?? '', amount: fromPiastres(plan.amountMinor), instalments: String(plan.instalments), dueOn: plan.dueOn, notes: plan.notes ?? '', isActive: plan.isActive }); setOpen(true); setProblem(null); setSaved(false); }}
                      aria-pressed={form.id === plan.id}
                      aria-label={t('fees.types.editOne', { name: plan.nameAr })}
                    >
                      <span className="fz-name">{plan.nameAr}</span>
                      <span className="fz-code" dir="ltr">{plan.code}{plan.isActive ? '' : ` — ${t('fees.types.inactive')}`}</span>
                    </button>
                  </th>
                  <td className="fz-num" data-label={t('fees.types.fee')} dir="ltr">{formatMoneyMinor(plan.amountMinor)}</td>
                  <td className="fz-num" data-label={t('fees.types.subscribers')} dir="ltr">{formatNumber(plan.subscribers)}</td>
                  <td className="fz-num fz-num--paid" data-label={t('fees.types.collected')} dir="ltr">{formatMoneyMinor(plan.collectedMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </details>
  );
}
