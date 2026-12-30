import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  getFeesRepository, toPiastres,
  type FeesMember, type FeesPlan, type FeesProblem, type FeesYear,
} from '../../core/fees';
import { formatMoneyMinor, formatNumber } from '../../core/format';
import { FeesTypes } from './FeesTypes';
import './fees.css';

/**
 * Who owes what this year: every active member, the plan they are on, the agreed amount and what they have paid.
 *
 * The list starts from the members, not from the subscriptions, so a member with no subscription is the row at the top —
 * that is the row the officer is looking for. Assigning a plan and issuing its invoice are two steps because they are
 * two decisions: the amount can be agreed today and invoiced when the administration says so.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; years: FeesYear[] };

export function FeesSubscriptions() {
  const { t } = useTranslation();
  const repo = getFeesRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [yearId, setYearId] = useState('');
  const [plans, setPlans] = useState<FeesPlan[]>([]);
  const [search, setSearch] = useState('');
  const [members, setMembers] = useState<{ kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: FeesMember[] }>({ kind: 'loading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [planId, setPlanId] = useState('');
  const [discount, setDiscount] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<FeesProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const readYears = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'fees.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.years(), () => setLoad({ kind: 'failed', messageKey: 'fees.states.unknown', reason: 'error' }));
    if (!result) return;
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
    const result = await guard(() => repo.plans(yearId), () => setPlans([]));
    if (!result) return;
    if (result.ok) {
      setPlans(result.data.filter((plan) => plan.isActive));
      setPlanId((current) => (current !== '' ? current : result.data.find((plan) => plan.isActive)?.id ?? ''));
    }
  }, [repo, yearId]);

  useEffect(() => { void readPlans(); }, [readPlans]);

  const readMembers = useCallback(async () => {
    if (yearId === '') return;
    setMembers({ kind: 'loading' });
    const result = await guard(() => repo.members(yearId, search), () => setMembers({ kind: 'failed', messageKey: 'fees.states.unknown' }));
    if (!result) return;
    setMembers(result.ok ? { kind: 'ready', rows: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo, yearId, search]);

  useEffect(() => { void readMembers(); }, [readMembers]);

  const assign = async () => {
    if (selected === null) return;
    setProblem(null);
    setNotice(null);
    const discountMinor = discount.trim() === '' ? '0' : toPiastres(discount);
    if (discountMinor === null) {
      setProblem({ code: 'amount_invalid', params: {} });
      return;
    }
    setBusy(true);
    const result = await repo.saveSubscription(selected, {
      membershipYearId: yearId,
      planId,
      discountMinor,
      discountReason: reason,
      state: 'active',
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setNotice(t('fees.subscriptions.saved'));
    setDiscount('');
    setReason('');
    await readMembers();
  };

  const issue = async (subscriptionId: string) => {
    setProblem(null);
    setNotice(null);
    setBusy(true);
    const result = await repo.issueInvoice(subscriptionId);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setNotice(t('fees.subscriptions.invoiced'));
    await readMembers();
  };

  if (load.kind !== 'ready') {
    return (
      <div className="fz-page">
        <header><p className="fz-eyebrow">{t('fees.eyebrow')}</p><h1 className="fz-title">{t('fees.subscriptions.title')}</h1></header>
        {load.kind === 'loading' ? <p className="fz-state">{t('fees.states.loading')}</p> : (
          <div className="fz-state--card">
            <h2>{t(load.messageKey)}</h2>
            {load.reason === 'no_session' && <Link className="as-btn as-btn--primary" to="/login">{t('fees.states.goToSignIn')}</Link>}
          </div>
        )}
      </div>
    );
  }

  const focus = members.kind === 'ready' ? members.rows.find((row) => row.id === selected) ?? null : null;
  const chosenPlan = plans.find((plan) => plan.id === planId) ?? null;

  return (
    <div className="fz-page">
      <header>
        <p className="fz-eyebrow">{t('fees.eyebrow')}</p>
        <h1 className="fz-title">{t('fees.subscriptions.title')}</h1>
        <p className="fz-sub"><span>{t('fees.subscriptions.sub')}</span></p>
      </header>

      <section className="fz-card">
        <div className="fz-filters">
          <label className="fz-field">
            <span className="fz-field__label">{t('fees.year.label')}</span>
            <select className="fz-input" value={yearId} onChange={(event) => { setYearId(event.target.value); setSelected(null); }}>
              {load.years.map((year) => (
                <option key={year.id} value={year.id}>{year.code}{year.isCurrent ? ` — ${t('fees.year.current')}` : ''}</option>
              ))}
            </select>
          </label>
          <label className="fz-field">
            <span className="fz-field__label">{t('fees.subscriptions.search')}</span>
            <input className="fz-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('fees.subscriptions.searchHint')} />
          </label>
        </div>
      </section>

      <FeesTypes yearId={yearId} onSaved={() => void readPlans()} />

      <section className="fz-card" aria-label={t('fees.subscriptions.list')}>
        <div className="fz-card__head">
          <h2 className="fz-card__title">{t('fees.subscriptions.list')}</h2>
          {members.kind === 'ready' && <span className="fz-count">{t('fees.subscriptions.count', { n: formatNumber(members.rows.length) })}</span>}
        </div>
        {members.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
        {members.kind === 'failed' && <p className="fz-state">{t(members.messageKey)}</p>}
        {members.kind === 'ready' && members.rows.length === 0 && <p className="fz-state">{t('fees.subscriptions.empty')}</p>}
        {members.kind === 'ready' && members.rows.length > 0 && (
          <table className="fz-table">
            <thead>
              <tr>
                <th scope="col">{t('fees.subscriptions.member')}</th>
                <th scope="col">{t('fees.subscriptions.plan')}</th>
                <th scope="col">{t('fees.subscriptions.amount')}</th>
                <th scope="col">{t('fees.subscriptions.paid')}</th>
              </tr>
            </thead>
            <tbody>
              {members.rows.map((member) => (
                <tr key={member.id} data-selected={selected === member.id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="fz-rowbtn"
                      aria-pressed={selected === member.id}
                      aria-label={t('fees.subscriptions.pick', { name: member.name })}
                      onClick={() => {
                        setSelected(member.id);
                        setProblem(null);
                        setNotice(null);
                        if (member.planName !== null && member.amountMinor !== null) {
                          const plan = plans.find((row) => row.nameAr === member.planName);
                          if (plan) setPlanId(plan.id);
                        }
                      }}
                    >
                      <span className="fz-name">{member.name}</span>
                      <span className="fz-code" dir="ltr">{member.code}{member.unitName ? ` · ${member.unitName}` : ''}</span>
                    </button>
                  </th>
                  <td data-label={t('fees.subscriptions.plan')}>{member.planName ?? <span className="fz-code">{t('fees.subscriptions.noPlan')}</span>}</td>
                  <td className="fz-num" data-label={t('fees.subscriptions.amount')} dir="ltr">{member.amountMinor === null ? '—' : formatMoneyMinor(member.amountMinor)}</td>
                  <td className="fz-num fz-num--paid" data-label={t('fees.subscriptions.paid')} dir="ltr">{formatMoneyMinor(member.paidMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {focus && (
        <section className="fz-card" aria-label={t('fees.subscriptions.formTitle')}>
          <div className="fz-card__head">
            <h2 className="fz-card__title">{focus.name}</h2>
            <span className="fz-code" dir="ltr">{focus.code}</span>
          </div>
          <div className="fz-form">
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.subscriptions.plan')}</span>
              <select className="fz-input" value={planId} onChange={(event) => setPlanId(event.target.value)}>
                {plans.length === 0 && <option value="">{t('fees.subscriptions.noPlans')}</option>}
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>{plan.nameAr} — {formatMoneyMinor(plan.amountMinor)}</option>
                ))}
              </select>
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.subscriptions.discount')}</span>
              <input className="fz-input fz-input--num" value={discount} onChange={(event) => setDiscount(event.target.value)} dir="ltr" inputMode="decimal" placeholder="0" />
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.subscriptions.discountReason')}</span>
              <input className="fz-input" value={reason} onChange={(event) => setReason(event.target.value)} disabled={discount.trim() === '' || discount.trim() === '0'} />
            </label>
          </div>
          {chosenPlan && (
            <p className="fz-hint">
              {t('fees.subscriptions.net', {
                list: formatMoneyMinor(chosenPlan.amountMinor),
                net: formatMoneyMinor(Math.max(chosenPlan.amountMinor - Number(toPiastres(discount) ?? '0'), 0)),
              })}
            </p>
          )}
          {problem && <p className="fz-problem" role="alert">{t(`fees.problem.${problem.code}`, problem.params)}</p>}
          {notice && <p className="fz-ok" role="status">{notice}</p>}
          <div className="fz-actions">
            <button type="button" className="as-btn as-btn--primary" onClick={() => void assign()} disabled={busy || planId === ''}>
              {busy ? t('fees.actions.saving') : t('fees.actions.save')}
            </button>
            {focus.subscriptionId && !focus.invoiced && (
              <button type="button" className="as-btn" onClick={() => void issue(focus.subscriptionId as string)} disabled={busy}>
                {t('fees.subscriptions.issue')}
              </button>
            )}
            {focus.invoiced && <Link className="fz-link" to="/admin/finance/invoices">{t('fees.subscriptions.openInvoices')}</Link>}
          </div>
          {focus.subscriptionId && focus.amountMinor !== null && discount === '' && (
            <p className="fz-hint">{t('fees.subscriptions.current', { amount: formatMoneyMinor(focus.amountMinor) })}</p>
          )}
        </section>
      )}

      {plans.length === 0 && (
        <p className="fz-hint">{t('fees.subscriptions.defineFirst')}</p>
      )}
    </div>
  );
}
