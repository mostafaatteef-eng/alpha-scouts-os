import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock } from 'lucide-react';
import {
  getServiceRepository,
  todayInCairo,
  yearStartInCairo,
  type MemberTotal,
  type ServiceUnit,
  type UnitTotal,
} from '../../core/service';
import { formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './service-totals.css';

/**
 * What the hours add up to: per member, per unit, in a period.
 *
 * The numbers come from the database, computed once (0062) — the screen adds nothing up itself. That is the rule that
 * keeps two totals on two screens from disagreeing: the member list and the unit list are the same rows, grouped
 * differently, not two sums of two different sets.
 *
 * A member's own total is the card under the list: one member, the period, and the three numbers that matter — what was
 * approved, what is still waiting for a decision, and what was refused.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; units: ServiceUnit[] };

type MembersLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: MemberTotal[] };
type UnitsTotalsLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: UnitTotal[] }
  | { kind: 'forbidden' };

export function ServiceTotals() {
  const { t } = useTranslation();
  const repo = getServiceRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [unitId, setUnitId] = useState('');
  const [from, setFrom] = useState(() => yearStartInCairo());
  const [to, setTo] = useState(() => todayInCairo());
  const [members, setMembers] = useState<MembersLoad>({ kind: 'loading' });
  const [unitsTotals, setUnitsTotals] = useState<UnitsTotalsLoad>({ kind: 'loading' });
  const [selected, setSelected] = useState<string | null>(null);

  const readUnits = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'service.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.units(), () => setLoad({ kind: 'failed', messageKey: 'service.states.unknown', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', units: result.data });
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void readUnits();
  }, [readUnits]);

  const range = { from: from === '' ? null : from, to: to === '' ? null : to };

  useEffect(() => {
    if (!unitId) return;
    void (async () => {
      setMembers({ kind: 'loading' });
      const result = await guard(() => repo.memberTotals(unitId, range), () => setMembers({ kind: 'failed', messageKey: 'service.states.unknown' }));
      if (!result) return;
      if (!result.ok) {
        setMembers({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setMembers({ kind: 'ready', rows: result.data });
      // One member's total is shown from the start: the screen is "the total per member", and a card that only appears
      // after a click hides the number the page exists for. The selection follows the period if the member is still in
      // it, and moves to the first member if they are not.
      setSelected((current) =>
        current !== null && result.data.some((row) => row.memberId === current) ? current : result.data[0]?.memberId ?? null,
      );
    })();
    // `range` is rebuilt on every render; the two dates are what it means.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, unitId, from, to]);

  useEffect(() => {
    void (async () => {
      setUnitsTotals({ kind: 'loading' });
      const result = await repo.unitTotals(range);
      if (!result.ok) {
        // An organization-wide total is a different permission from a unit's. A leader who cannot read it is not shown
        // an error: the section says who the number is for, and the rest of the screen works.
        setUnitsTotals(result.reason === 'forbidden' ? { kind: 'forbidden' } : { kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setUnitsTotals({ kind: 'ready', rows: result.data });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, from, to]);

  const rows = members.kind === 'ready' ? members.rows : [];
  const focus = rows.find((row) => row.memberId === selected) ?? null;

  if (load.kind === 'loading') {
    return (
      <div className="st-page">
        <header className="st-head">
          <p className="st-eyebrow">{t('service.eyebrow')}</p>
          <h1 className="st-title">{t('service.totals.title')}</h1>
        </header>
        <p className="st-state">{t('service.states.loading')}</p>
      </div>
    );
  }

  if (load.kind === 'failed') {
    return (
      <div className="st-page">
        <header className="st-head">
          <p className="st-eyebrow">{t('service.eyebrow')}</p>
          <h1 className="st-title">{t('service.totals.title')}</h1>
        </header>
        <div className="st-state st-state--card">
          <h2>{t(load.messageKey)}</h2>
          {load.reason === 'no_session' && (
            <Link className="as-btn as-btn--primary" to="/login">
              {t('service.states.goToSignIn')}
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="st-page">
      <header className="st-head">
        <p className="st-eyebrow">{t('service.eyebrow')}</p>
        <h1 className="st-title">{t('service.totals.title')}</h1>
        <p className="st-sub">
          <span>{t('service.totals.sub')}</span>
          <Link className="st-link" to="/leader/service">
            {t('service.totals.backToHours')}
          </Link>
        </p>
      </header>

      <section className="st-card">
        <div className="st-filters">
          {load.units.length > 1 && (
            <label className="st-field">
              <span>{t('service.unit')}</span>
              <select className="st-field__input" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
                {load.units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.nameAr}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="st-field">
            <DateField mode="date" label={t('service.totals.from')} value={from} onChange={setFrom} />
          </div>
          <div className="st-field">
            <DateField mode="date" label={t('service.totals.to')} value={to} onChange={setTo} />
          </div>
        </div>
      </section>

      <section className="st-card" aria-label={t('service.totals.memberList')}>
        <div className="st-card__head">
          <h2 className="st-card__title">{t('service.totals.memberList')}</h2>
          <span className="st-count">{t('service.totals.memberCount', { n: formatNumber(rows.length) })}</span>
        </div>

        {members.kind === 'loading' && <p className="st-state">{t('service.states.loading')}</p>}
        {members.kind === 'failed' && <p className="st-state">{t(members.messageKey)}</p>}
        {members.kind === 'ready' && rows.length === 0 && <p className="st-state">{t('service.totals.empty')}</p>}

        {members.kind === 'ready' && rows.length > 0 && (
          <table className="st-table">
            <thead>
              <tr>
                <th scope="col">{t('service.totals.member')}</th>
                <th scope="col">{t('service.totals.approved')}</th>
                <th scope="col">{t('service.totals.pending')}</th>
                <th scope="col">{t('service.totals.rejected')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.memberId} data-selected={focus?.memberId === row.memberId}>
                  {/* The member's name is the control. A fifth column holding a button was clipped off the edge of a
                      phone's table, and an action nobody can reach is an action that does not exist. */}
                  <th scope="row">
                    <button
                      type="button"
                      className="st-member-btn"
                      onClick={() => setSelected(row.memberId)}
                      aria-pressed={focus?.memberId === row.memberId}
                      aria-label={t('service.totals.showMemberFor', { name: row.name })}
                    >
                      <span className="st-name">{row.name}</span>
                      <span className="st-code" dir="ltr">
                        {row.code}
                      </span>
                    </button>
                  </th>
                  <td className="st-num" dir="ltr">
                    {formatNumber(row.approvedHours)}
                  </td>
                  <td className="st-num st-num--pending" dir="ltr">
                    {formatNumber(row.pendingHours)}
                  </td>
                  <td className="st-num" dir="ltr">
                    {formatNumber(row.rejectedCount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {focus && (
        <section className="st-card st-member" aria-label={t('service.totals.memberCard')}>
          <div className="st-card__head">
            <h2 className="st-card__title">{focus.name}</h2>
            <span className="st-code" dir="ltr">
              {focus.code}
            </span>
          </div>
          <div className="st-figures">
            <div className="st-figure">
              <span className="st-figure__label">{t('service.totals.approved')}</span>
              <span className="st-figure__value" dir="ltr">
                <Clock size={14} aria-hidden="true" />
                {formatNumber(focus.approvedHours)}
              </span>
            </div>
            <div className="st-figure">
              <span className="st-figure__label">{t('service.totals.pending')}</span>
              <span className="st-figure__value st-figure__value--pending" dir="ltr">
                {formatNumber(focus.pendingHours)}
              </span>
            </div>
            <div className="st-figure">
              <span className="st-figure__label">{t('service.totals.rejected')}</span>
              <span className="st-figure__value" dir="ltr">
                {formatNumber(focus.rejectedCount)}
              </span>
            </div>
          </div>
          <p className="st-hint">{t('service.totals.memberHint')}</p>
        </section>
      )}

      <section className="st-card" aria-label={t('service.totals.unitList')}>
        <div className="st-card__head">
          <h2 className="st-card__title">{t('service.totals.unitList')}</h2>
        </div>

        {unitsTotals.kind === 'loading' && <p className="st-state">{t('service.states.loading')}</p>}
        {unitsTotals.kind === 'forbidden' && <p className="st-state">{t('service.totals.unitListForbidden')}</p>}
        {unitsTotals.kind === 'failed' && <p className="st-state">{t(unitsTotals.messageKey)}</p>}
        {unitsTotals.kind === 'ready' && unitsTotals.rows.length === 0 && <p className="st-state">{t('service.totals.empty')}</p>}

        {unitsTotals.kind === 'ready' && unitsTotals.rows.length > 0 && (
          <table className="st-table">
            <thead>
              <tr>
                <th scope="col">{t('service.totals.unit')}</th>
                <th scope="col">{t('service.totals.approved')}</th>
                <th scope="col">{t('service.totals.pending')}</th>
                <th scope="col">{t('service.totals.membersWithHours')}</th>
              </tr>
            </thead>
            <tbody>
              {unitsTotals.rows.map((row) => (
                <tr key={row.unitId}>
                  <th scope="row">
                    <span className="st-name">{row.nameAr}</span>
                    <span className="st-code" dir="ltr">
                      {row.code}
                    </span>
                  </th>
                  <td className="st-num" dir="ltr">
                    {formatNumber(row.approvedHours)}
                  </td>
                  <td className="st-num st-num--pending" dir="ltr">
                    {formatNumber(row.pendingHours)}
                  </td>
                  <td className="st-num" dir="ltr">
                    {formatNumber(row.membersWithHours)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <p className="st-hint">
        <Link className="st-link" to="/leader">
          <ArrowRight size={13} aria-hidden="true" /> {t('service.backToCentre')}
        </Link>
      </p>
    </div>
  );
}
