import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getFeesRepository, type FeesArrear, type FeesStageArrears, type FeesYear } from '../../core/fees';
import { formatMoneyMinor, formatNumber } from '../../core/format';
import './fees.css';

/**
 * What the organisation is still owed, by stage and by member.
 *
 * Arrears = what was asked (the invoice total minus its credit notes) minus what was paid. The subtraction happens once,
 * in `app.fees_arrears` (0098), and this screen prints it: two screens adding up two different sets is how two totals
 * start disagreeing. A member with nothing left to pay is not in the list — a wall of zeroes hides the rows that matter.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; years: FeesYear[] };

export function FeesArrears() {
  const { t } = useTranslation();
  const repo = getFeesRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [yearId, setYearId] = useState('');
  const [rows, setRows] = useState<{ kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: FeesArrear[] }>({ kind: 'loading' });
  const [stages, setStages] = useState<{ kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: FeesStageArrears[] }>({ kind: 'loading' });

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

  useEffect(() => {
    if (yearId === '') return;
    void (async () => {
      setRows({ kind: 'loading' });
      const result = await repo.arrears(yearId);
      setRows(result.ok ? { kind: 'ready', rows: result.data } : { kind: 'failed', messageKey: result.messageKey });
    })();
    void (async () => {
      setStages({ kind: 'loading' });
      const result = await repo.arrearsByStage(yearId);
      setStages(result.ok ? { kind: 'ready', rows: result.data } : { kind: 'failed', messageKey: result.messageKey });
    })();
  }, [repo, yearId]);

  if (load.kind !== 'ready') {
    return (
      <div className="fz-page">
        <header><p className="fz-eyebrow">{t('fees.eyebrow')}</p><h1 className="fz-title">{t('fees.arrears.title')}</h1></header>
        {load.kind === 'loading' ? <p className="fz-state">{t('fees.states.loading')}</p> : (
          <div className="fz-state--card">
            <h2>{t(load.messageKey)}</h2>
            {load.reason === 'no_session' && <Link className="as-btn as-btn--primary" to="/login">{t('fees.states.goToSignIn')}</Link>}
          </div>
        )}
      </div>
    );
  }

  const total = rows.kind === 'ready' ? rows.rows.reduce((sum, row) => sum + row.balanceMinor, 0) : 0;
  const late = rows.kind === 'ready' ? rows.rows.filter((row) => row.daysLate > 0).length : 0;

  return (
    <div className="fz-page">
      <header>
        <p className="fz-eyebrow">{t('fees.eyebrow')}</p>
        <h1 className="fz-title">{t('fees.arrears.title')}</h1>
        <p className="fz-sub"><span>{t('fees.arrears.sub')}</span></p>
      </header>

      <section className="fz-card">
        <div className="fz-filters">
          <label className="fz-field">
            <span className="fz-field__label">{t('fees.year.label')}</span>
            <select className="fz-input" value={yearId} onChange={(event) => setYearId(event.target.value)}>
              {load.years.map((year) => (
                <option key={year.id} value={year.id}>{year.code}{year.isCurrent ? ` — ${t('fees.year.current')}` : ''}</option>
              ))}
            </select>
          </label>
        </div>
        {rows.kind === 'ready' && (
          <div className="fz-figures" style={{ marginBlockStart: 12 }}>
            <div className="fz-figure">
              <span className="fz-figure__label">{t('fees.arrears.total')}</span>
              <span className="fz-figure__value fz-figure__value--due" dir="ltr">{formatMoneyMinor(total)}</span>
            </div>
            <div className="fz-figure">
              <span className="fz-figure__label">{t('fees.arrears.membersOwing')}</span>
              <span className="fz-figure__value" dir="ltr">{formatNumber(rows.rows.length)}</span>
            </div>
            <div className="fz-figure">
              <span className="fz-figure__label">{t('fees.arrears.overdue')}</span>
              <span className="fz-figure__value" dir="ltr">{formatNumber(late)}</span>
            </div>
          </div>
        )}
      </section>

      <section className="fz-card" aria-label={t('fees.arrears.byStage')}>
        <div className="fz-card__head"><h2 className="fz-card__title">{t('fees.arrears.byStage')}</h2></div>
        {stages.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
        {stages.kind === 'failed' && <p className="fz-state">{t(stages.messageKey)}</p>}
        {stages.kind === 'ready' && stages.rows.length === 0 && <p className="fz-state">{t('fees.arrears.empty')}</p>}
        {stages.kind === 'ready' && stages.rows.length > 0 && (
          <table className="fz-table">
            <thead>
              <tr>
                <th scope="col">{t('fees.arrears.stage')}</th>
                <th scope="col">{t('fees.arrears.members')}</th>
                <th scope="col">{t('fees.arrears.due')}</th>
                <th scope="col">{t('fees.arrears.balance')}</th>
              </tr>
            </thead>
            <tbody>
              {stages.rows.map((row) => (
                <tr key={row.stageName}>
                  <th scope="row"><span className="fz-name">{row.stageName}</span></th>
                  <td className="fz-num" data-label={t('fees.arrears.members')} dir="ltr">{formatNumber(row.members)}</td>
                  <td className="fz-num" data-label={t('fees.arrears.due')} dir="ltr">{formatMoneyMinor(row.dueMinor)}</td>
                  <td className="fz-num fz-num--due" data-label={t('fees.arrears.balance')} dir="ltr">{formatMoneyMinor(row.balanceMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="fz-card" aria-label={t('fees.arrears.byMember')}>
        <div className="fz-card__head">
          <h2 className="fz-card__title">{t('fees.arrears.byMember')}</h2>
          {rows.kind === 'ready' && <span className="fz-count">{t('fees.arrears.count', { n: formatNumber(rows.rows.length) })}</span>}
        </div>
        {rows.kind === 'loading' && <p className="fz-state">{t('fees.states.loading')}</p>}
        {rows.kind === 'failed' && <p className="fz-state">{t(rows.messageKey)}</p>}
        {rows.kind === 'ready' && rows.rows.length === 0 && <p className="fz-state">{t('fees.arrears.empty')}</p>}
        {rows.kind === 'ready' && rows.rows.length > 0 && (
          <table className="fz-table">
            <thead>
              <tr>
                <th scope="col">{t('fees.arrears.member')}</th>
                <th scope="col">{t('fees.arrears.due')}</th>
                <th scope="col">{t('fees.arrears.paid')}</th>
                <th scope="col">{t('fees.arrears.balance')}</th>
                <th scope="col">{t('fees.arrears.late')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.rows.map((row) => (
                <tr key={row.memberId}>
                  <th scope="row">
                    <span className="fz-name">{row.name}</span>
                    <span className="fz-code" dir="ltr">{row.code}{row.stageName ? ` · ${row.stageName}` : ''}</span>
                  </th>
                  <td className="fz-num" data-label={t('fees.arrears.due')} dir="ltr">{formatMoneyMinor(row.dueMinor)}</td>
                  <td className="fz-num fz-num--paid" data-label={t('fees.arrears.paid')} dir="ltr">{formatMoneyMinor(row.paidMinor)}</td>
                  <td className="fz-num fz-num--due" data-label={t('fees.arrears.balance')} dir="ltr">{formatMoneyMinor(row.balanceMinor)}</td>
                  <td className="fz-num" data-label={t('fees.arrears.late')} dir="ltr">{row.daysLate > 0 ? t('fees.arrears.days', { n: formatNumber(row.daysLate) }) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
