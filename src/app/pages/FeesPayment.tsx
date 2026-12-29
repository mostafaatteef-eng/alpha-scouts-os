import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  cairoToday, getFeesRepository, toPiastres, PAYMENT_METHODS,
  type FeesInvoiceRow, type FeesProblem, type FeesYear, type PaymentMethod,
} from '../../core/fees';
import { formatMoneyMinor, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './fees.css';

/**
 * Recording money that arrived: pick the invoice, then the amount, the method, the reference and the day.
 *
 * The receipt number is not generated here. `app.fees_payment_record` takes it under lock and writes the receipt in the
 * same transaction as the payment, which is what makes the numbering gapless — a number the screen invented would be a
 * number the ledger does not know about.
 *
 * The amount is capped by the invoice's balance, which the screen reads and the database enforces. The cap shown is a
 * courtesy; the refusal is the server's.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; years: FeesYear[] };

export function FeesPayment() {
  const { t } = useTranslation();
  const repo = getFeesRepository();
  const [params] = useSearchParams();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [yearId, setYearId] = useState('');
  const [rows, setRows] = useState<{ kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: FeesInvoiceRow[] }>({ kind: 'loading' });
  const [invoiceId, setInvoiceId] = useState<string | null>(params.get('invoice'));
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [receivedOn, setReceivedOn] = useState(() => cairoToday());
  const [problem, setProblem] = useState<FeesProblem | null>(null);
  // What the server answers: the receipt it issued and the balance it left. The names are the server's, not a
  // second spelling invented here.
  const [receipt, setReceipt] = useState<{ receiptSerial: number; balanceAfterMinor: number } | null>(null);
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
    const result = await guard(() => repo.invoices(yearId, null), () => setRows({ kind: 'failed', messageKey: 'fees.states.unknown' }));
    if (!result) return;
    if (!result.ok) {
      setRows({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    // Only invoices that still owe something can take a payment: an empty list here is the honest answer, not a form
    // that will be refused on submit.
    setRows({ kind: 'ready', rows: result.data.filter((row) => row.state !== 'void' && row.balanceMinor > 0) });
  }, [repo, yearId]);

  useEffect(() => { void readRows(); }, [readRows]);

  const selected = rows.kind === 'ready' ? rows.rows.find((row) => row.id === invoiceId) ?? null : null;

  useEffect(() => {
    if (selected) setAmount((current) => (current === '' ? (selected.balanceMinor / 100).toFixed(2) : current));
  }, [selected]);

  const submit = async () => {
    if (selected === null) return;
    setProblem(null);
    setReceipt(null);
    const amountMinor = toPiastres(amount);
    if (amountMinor === null) {
      setProblem({ code: 'amount_invalid', params: {} });
      return;
    }
    setBusy(true);
    const result = await repo.recordPayment(selected.id, { amountMinor, method, reference, receivedOn });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setReceipt(result.data);
    setAmount('');
    setReference('');
    await readRows();
  };

  if (load.kind !== 'ready') {
    return (
      <div className="fz-page">
        <header><p className="fz-eyebrow">{t('fees.eyebrow')}</p><h1 className="fz-title">{t('fees.payment.title')}</h1></header>
        {load.kind === 'loading' ? <p className="fz-state">{t('fees.states.loading')}</p> : (
          <div className="fz-state--card">
            <h2>{t(load.messageKey)}</h2>
            {load.reason === 'no_session' && <Link className="as-btn as-btn--primary" to="/login">{t('fees.states.goToSignIn')}</Link>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="fz-page">
      <header>
        <p className="fz-eyebrow">{t('fees.eyebrow')}</p>
        <h1 className="fz-title">{t('fees.payment.title')}</h1>
        <p className="fz-sub"><span>{t('fees.payment.sub')}</span></p>
      </header>

      <section className="fz-card">
        <div className="fz-filters">
          <label className="fz-field">
            <span className="fz-field__label">{t('fees.year.label')}</span>
            <select className="fz-input" value={yearId} onChange={(event) => { setYearId(event.target.value); setInvoiceId(null); }}>
              {load.years.map((year) => (
                <option key={year.id} value={year.id}>{year.code}{year.isCurrent ? ` — ${t('fees.year.current')}` : ''}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="fz-card" aria-label={t('fees.payment.choose')}>
        <div className="fz-card__head">
          <h2 className="fz-card__title">{t('fees.payment.choose')}</h2>
          {rows.kind === 'ready' && <span className="fz-count">{t('fees.payment.count', { n: formatNumber(rows.rows.length) })}</span>}
        </div>
        {rows.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
        {rows.kind === 'failed' && <p className="fz-state">{t(rows.messageKey)}</p>}
        {rows.kind === 'ready' && rows.rows.length === 0 && <p className="fz-state">{t('fees.payment.empty')}</p>}
        {rows.kind === 'ready' && rows.rows.length > 0 && (
          <table className="fz-table">
            <thead>
              <tr>
                <th scope="col">{t('fees.invoices.member')}</th>
                <th scope="col">{t('fees.invoices.number')}</th>
                <th scope="col">{t('fees.invoices.balance')}</th>
                <th scope="col">{t('fees.invoices.dueOn')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.rows.map((row) => (
                <tr key={row.id} data-selected={invoiceId === row.id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="fz-rowbtn"
                      aria-pressed={invoiceId === row.id}
                      aria-label={t('fees.payment.pick', { number: row.number })}
                      onClick={() => { setInvoiceId(row.id); setProblem(null); setReceipt(null); setAmount(''); }}
                    >
                      <span className="fz-name">{row.name}</span>
                      <span className="fz-code" dir="ltr">{row.code}</span>
                    </button>
                  </th>
                  <td className="fz-num" data-label={t('fees.invoices.number')} dir="ltr">{row.number}</td>
                  <td className="fz-num fz-num--due" data-label={t('fees.invoices.balance')} dir="ltr">{formatMoneyMinor(row.balanceMinor)}</td>
                  <td className="fz-num" data-label={t('fees.invoices.dueOn')} dir="ltr">{row.dueOn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {selected && (
        <section className="fz-card" aria-label={t('fees.payment.formTitle')}>
          <div className="fz-card__head">
            <h2 className="fz-card__title">{selected.number} · {selected.name}</h2>
            <span className="fz-count">{t('fees.payment.remaining', { amount: formatMoneyMinor(selected.balanceMinor) })}</span>
          </div>
          <div className="fz-form">
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.payment.amount')}</span>
              <input className="fz-input fz-input--num" value={amount} onChange={(event) => setAmount(event.target.value)} dir="ltr" inputMode="decimal" />
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.payment.method')}</span>
              <select className="fz-input" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
                {PAYMENT_METHODS.map((value) => (
                  <option key={value} value={value}>{t(`fees.method.${value}`)}</option>
                ))}
              </select>
            </label>
            <label className="fz-field">
              <span className="fz-field__label">{t('fees.payment.reference')}</span>
              <input className="fz-input" value={reference} onChange={(event) => setReference(event.target.value)} dir="ltr" />
            </label>
            <div className="fz-field">
              <DateField mode="date" label={t('fees.payment.receivedOn')} value={receivedOn} onChange={setReceivedOn} />
            </div>
          </div>
          {problem && <p className="fz-problem" role="alert">{t(`fees.problem.${problem.code}`, problem.params)}</p>}
          {receipt && (
            <p className="fz-ok" role="status">
              {t('fees.payment.receiptIssued', {
                serial: formatNumber(receipt.receiptSerial),
                balance: formatMoneyMinor(receipt.balanceAfterMinor),
              })}
            </p>
          )}
          <div className="fz-actions">
            <button type="button" className="as-btn as-btn--primary" onClick={() => void submit()} disabled={busy}>
              {busy ? t('fees.actions.saving') : t('fees.payment.record')}
            </button>
            <Link className="fz-link" to="/admin/finance/invoices">{t('fees.payment.openInvoice')}</Link>
          </div>
        </section>
      )}
    </div>
  );
}
