import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  getFeesRepository, toPiastres, INVOICE_STATES,
  type FeesInvoiceDetail, type FeesInvoiceRow, type FeesProblem, type FeesYear, type InvoiceState,
} from '../../core/fees';
import { formatMoneyMinor, formatNumber } from '../../core/format';
import './fees.css';

/**
 * The invoices of the year, and one invoice in full: its lines, its payments with their receipt numbers, its credit
 * notes, and what is still owed.
 *
 * The balance is the database's number (`app.fees_invoice_balance`), never a subtraction done here. That is the rule
 * that keeps this screen, the payment screen and the arrears report from disagreeing about what a member owes.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; years: FeesYear[] };

const STATE_KEY: Record<InvoiceState, string> = {
  issued: 'fees.invoices.state.issued',
  partly_paid: 'fees.invoices.state.partly',
  paid: 'fees.invoices.state.paid',
  void: 'fees.invoices.state.void',
};

/**
 * The label a state gets on this screen.
 *
 * `paid` means "nothing left to ask for", and that can happen without money arriving — a credit note can settle an
 * invoice. Calling that "paid" would tell the officer cash came in when it did not, so it reads «مسددة بإشعار». The
 * database keeps one state (`paid`); the difference is a sentence, not a fourth state.
 */
const stateKey = (state: InvoiceState, paidMinor: number, creditsMinor: number): string =>
  state === 'paid' && paidMinor === 0 && creditsMinor > 0
    ? 'fees.invoices.state.settledByCredit'
    : STATE_KEY[state];

const STATE_CLASS: Record<InvoiceState, string> = {
  issued: 'fz-badge fz-badge--issued',
  partly_paid: 'fz-badge fz-badge--partly',
  paid: 'fz-badge fz-badge--paid',
  void: 'fz-badge fz-badge--void',
};

export function FeesInvoices() {
  const { t } = useTranslation();
  const repo = getFeesRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [yearId, setYearId] = useState('');
  const [state, setState] = useState<InvoiceState | ''>('');
  const [rows, setRows] = useState<{ kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: FeesInvoiceRow[] }>({ kind: 'loading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: FeesInvoiceDetail } | { kind: 'none' }>({ kind: 'none' });
  const [problem, setProblem] = useState<FeesProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [credit, setCredit] = useState('');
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

  const readRows = useCallback(async () => {
    if (yearId === '') return;
    setRows({ kind: 'loading' });
    const result = await guard(() => repo.invoices(yearId, state === '' ? null : state), () => setRows({ kind: 'failed', messageKey: 'fees.states.unknown' }));
    if (!result) return;
    setRows(result.ok ? { kind: 'ready', rows: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo, yearId, state]);

  useEffect(() => { void readRows(); }, [readRows]);

  const readDetail = useCallback(async () => {
    if (selected === null) {
      setDetail({ kind: 'none' });
      return;
    }
    setDetail({ kind: 'loading' });
    const result = await guard(() => repo.invoice(selected), () => setDetail({ kind: 'failed', messageKey: 'fees.states.unknown' }));
    if (!result) return;
    setDetail(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo, selected]);

  useEffect(() => { void readDetail(); }, [readDetail]);

  const refresh = async () => {
    await guard(() => readRows(), () => {});
    await guard(() => readDetail(), () => {});
  };

  const act = async (fn: () => Promise<{ ok: true } | { ok: false; problem: FeesProblem }>, successKey: string) => {
    setProblem(null);
    setNotice(null);
    setBusy(true);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setNotice(t(successKey));
    setReason('');
    setCredit('');
    await refresh();
  };

  if (load.kind !== 'ready') {
    return (
      <div className="fz-page">
        <header><p className="fz-eyebrow">{t('fees.eyebrow')}</p><h1 className="fz-title">{t('fees.invoices.title')}</h1></header>
        {load.kind === 'loading' ? <p className="fz-state">{t('fees.states.loading')}</p> : (
          <div className="fz-state--card">
            <h2>{t(load.messageKey)}</h2>
            {load.reason === 'no_session' && <Link className="as-btn as-btn--primary" to="/login">{t('fees.states.goToSignIn')}</Link>}
          </div>
        )}
      </div>
    );
  }

  // A detail invoice is settled by a credit note when nothing was paid and something was credited.
  const settledByCredit = detail.kind === 'ready'
    && detail.data.invoice.state === 'paid'
    && detail.data.payments.every((payment) => payment.reversed)
    && detail.data.credits.length > 0;

  return (
    <div className="fz-page">
      <header>
        <p className="fz-eyebrow">{t('fees.eyebrow')}</p>
        <h1 className="fz-title">{t('fees.invoices.title')}</h1>
        <p className="fz-sub"><span>{t('fees.invoices.sub')}</span></p>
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
            <span className="fz-field__label">{t('fees.invoices.stateLabel')}</span>
            <select className="fz-input" value={state} onChange={(event) => setState(event.target.value as InvoiceState | '')}>
              <option value="">{t('fees.invoices.allStates')}</option>
              {INVOICE_STATES.map((value) => (
                <option key={value} value={value}>{t(STATE_KEY[value])}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="fz-card" aria-label={t('fees.invoices.list')}>
        <div className="fz-card__head">
          <h2 className="fz-card__title">{t('fees.invoices.list')}</h2>
          {rows.kind === 'ready' && <span className="fz-count">{t('fees.invoices.count', { n: formatNumber(rows.rows.length) })}</span>}
        </div>
        {rows.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
        {rows.kind === 'failed' && <p className="fz-state">{t(rows.messageKey)}</p>}
        {rows.kind === 'ready' && rows.rows.length === 0 && <p className="fz-state">{t('fees.invoices.empty')}</p>}
        {rows.kind === 'ready' && rows.rows.length > 0 && (
          <table className="fz-table">
            <thead>
              <tr>
                <th scope="col">{t('fees.invoices.member')}</th>
                <th scope="col">{t('fees.invoices.number')}</th>
                <th scope="col">{t('fees.invoices.total')}</th>
                <th scope="col">{t('fees.invoices.balance')}</th>
                <th scope="col">{t('fees.invoices.stateLabel')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.rows.map((row) => (
                <tr key={row.id} data-selected={selected === row.id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="fz-rowbtn"
                      aria-pressed={selected === row.id}
                      aria-label={t('fees.invoices.open', { number: row.number })}
                      onClick={() => { setSelected(row.id); setProblem(null); setNotice(null); }}
                    >
                      <span className="fz-name">{row.name}</span>
                      <span className="fz-code" dir="ltr">{row.code}</span>
                    </button>
                  </th>
                  <td className="fz-num" data-label={t('fees.invoices.number')} dir="ltr">{row.number}</td>
                  <td className="fz-num" data-label={t('fees.invoices.total')} dir="ltr">{formatMoneyMinor(row.totalMinor)}</td>
                  <td className={row.balanceMinor > 0 ? 'fz-num fz-num--due' : 'fz-num'} data-label={t('fees.invoices.balance')} dir="ltr">{formatMoneyMinor(row.balanceMinor)}</td>
                  <td data-label={t('fees.invoices.stateLabel')}><span className={STATE_CLASS[row.state]}>{t(stateKey(row.state, row.paidMinor, row.creditsMinor))}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {detail.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
      {detail.kind === 'failed' && <p className="fz-state">{t(detail.messageKey)}</p>}
      {detail.kind === 'ready' && (
        <section className="fz-card" aria-label={t('fees.invoices.detail')}>
          <div className="fz-card__head">
            <h2 className="fz-card__title">{detail.data.invoice.number}</h2>
            <span className={STATE_CLASS[detail.data.invoice.state]}>
              {settledByCredit ? t('fees.invoices.state.settledByCredit') : t(STATE_KEY[detail.data.invoice.state])}
            </span>
            <span className="fz-code" dir="ltr">{detail.data.invoice.code} · {detail.data.invoice.name}</span>
          </div>

          <div className="fz-figures">
            <div className="fz-figure">
              <span className="fz-figure__label">{t('fees.invoices.total')}</span>
              <span className="fz-figure__value" dir="ltr">{formatMoneyMinor(detail.data.invoice.totalMinor)}</span>
            </div>
            <div className="fz-figure">
              <span className="fz-figure__label">{t('fees.invoices.balance')}</span>
              <span className="fz-figure__value fz-figure__value--due" dir="ltr">{formatMoneyMinor(detail.data.invoice.balanceMinor)}</span>
            </div>
            <div className="fz-figure">
              <span className="fz-figure__label">{t('fees.invoices.dueOn')}</span>
              <span className="fz-figure__value" dir="ltr">{detail.data.invoice.dueOn}</span>
            </div>
          </div>

          <ul className="fz-lines">
            {detail.data.lines.map((line, index) => (
              <li key={`${line.description}-${index}`}>
                <span>{line.description}{line.reason ? ` — ${line.reason}` : ''}</span>
                <span className="fz-num" dir="ltr">{formatMoneyMinor(line.amountMinor)}</span>
              </li>
            ))}
          </ul>

          <div className="fz-card__head" style={{ marginBlockStart: 12 }}>
            <h3 className="fz-card__title">{t('fees.invoices.payments')}</h3>
          </div>
          {detail.data.payments.length === 0 ? (
            <p className="fz-state">{t('fees.invoices.noPayments')}</p>
          ) : (
            <table className="fz-table">
              <thead>
                <tr>
                  <th scope="col">{t('fees.invoices.receipt')}</th>
                  <th scope="col">{t('fees.invoices.receivedOn')}</th>
                  <th scope="col">{t('fees.invoices.method')}</th>
                  <th scope="col">{t('fees.invoices.amount')}</th>
                  <th scope="col">{t('fees.invoices.status')}</th>
                </tr>
              </thead>
              <tbody>
                {detail.data.payments.map((payment) => (
                  <tr key={payment.id}>
                    <th scope="row" className="fz-num" dir="ltr">{payment.receiptSerial ?? '—'}</th>
                    <td className="fz-num" dir="ltr">{payment.receivedOn}</td>
                    <td>{t(`fees.method.${payment.method}`)}</td>
                    <td className="fz-num" dir="ltr">{formatMoneyMinor(payment.amountMinor)}</td>
                    <td>
                      {payment.reversed
                        ? <span className="fz-badge fz-badge--void">{t('fees.invoices.reversed')}</span>
                        : <span className="fz-badge fz-badge--paid">{t('fees.invoices.activePayment')}</span>}
                      {payment.reversed && detail.data.can.reverse && (
                        <span className="fz-code"> {payment.reversalReason}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {detail.data.credits.length > 0 && (
            <>
              <div className="fz-card__head" style={{ marginBlockStart: 12 }}>
                <h3 className="fz-card__title">{t('fees.invoices.credits')}</h3>
              </div>
              <ul className="fz-lines">
                {detail.data.credits.map((row) => (
                  <li key={row.id}>
                    <span>{row.reason} · <span className="fz-code" dir="ltr">{row.at}</span></span>
                    <span className="fz-num" dir="ltr">{formatMoneyMinor(row.amountMinor)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {problem && <p className="fz-problem" role="alert">{t(`fees.problem.${problem.code}`, problem.params)}</p>}
          {notice && <p className="fz-ok" role="status">{notice}</p>}

          <div className="fz-form" style={{ marginBlockStart: 12 }}>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.invoices.reason')}</span>
              <input className="fz-input" value={reason} onChange={(event) => setReason(event.target.value)} />
            </label>
            {detail.data.can.credit && (
              <label className="fz-field">
                <span className="fz-field__label">{t('fees.invoices.creditAmount')}</span>
                <input className="fz-input fz-input--num" value={credit} onChange={(event) => setCredit(event.target.value)} dir="ltr" inputMode="decimal" />
              </label>
            )}
          </div>

          <div className="fz-actions">
            {detail.data.can.pay && (
              <Link className="as-btn as-btn--primary" to={`/admin/finance/payment?invoice=${detail.data.invoice.id}`}>
                {t('fees.invoices.recordPayment')}
              </Link>
            )}
            {detail.data.can.credit && (
              <button
                type="button"
                className="as-btn"
                disabled={busy}
                onClick={() => {
                  const amount = toPiastres(credit);
                  if (amount === null) { setProblem({ code: 'amount_invalid', params: {} }); return; }
                  void act(() => repo.addCredit(detail.data.invoice.id, amount, reason), 'fees.invoices.credited');
                }}
              >
                {t('fees.invoices.addCredit')}
              </button>
            )}
            {detail.data.can.void && (
              <button
                type="button"
                className="as-btn"
                disabled={busy}
                onClick={() => void act(() => repo.voidInvoice(detail.data.invoice.id, reason), 'fees.invoices.voided')}
              >
                {t('fees.invoices.void')}
              </button>
            )}
            {detail.data.invoice.state === 'void' && detail.data.invoice.voidReason && (
              <span className="fz-hint">{t('fees.invoices.voidReason', { reason: detail.data.invoice.voidReason })}</span>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
