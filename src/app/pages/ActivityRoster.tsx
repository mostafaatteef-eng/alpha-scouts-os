import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CalendarDays, MapPin, UserMinus, UserPlus, Users } from 'lucide-react';
import { formatDate, formatNumber } from '../../core/format';
import { getRosterRepository, type RosterHeader, type RosterRow } from '../../core/activities/roster';
import { guard } from '../guard';
import { useAreaBase } from '../portalBase';
import './roster.css';

type Load<T> =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: T };

const ON_LIST = new Set(['registered', 'waitlisted', 'attended']);

/**
 * من جاي على النشاط — the roster of one activity, and the act of registering somebody for it.
 *
 * The screen shows three groups and nothing else: who is on the list, who may be added, and who the database refuses
 * with its own reason. The middle group is the picker — `activity_roster` already answers `allowed` per member, so the
 * screen never guesses who may come, and it never offers a button the database would refuse.
 *
 * A full activity does not refuse: the write answers `waitlisted` and the row moves to the list with that state, which is
 * what the database decided, not what the screen assumed.
 */
export function ActivityRoster() {
  const { activityId = '' } = useParams();
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const base = useAreaBase();
  const repo = getRosterRepository();

  const [header, setHeader] = useState<Load<RosterHeader>>({ kind: 'loading' });
  const [rows, setRows] = useState<Load<RosterRow[]>>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const read = useCallback(async () => {
    const head = await guard(() => repo.header(activityId), () => setHeader({ kind: 'failed', messageKey: 'activities.roster.states.error' }));
    if (head) setHeader(head.ok ? { kind: 'ready', data: head.data } : { kind: 'failed', messageKey: head.messageKey });

    const list = await guard(() => repo.roster(activityId), () => setRows({ kind: 'failed', messageKey: 'activities.roster.states.error' }));
    if (list) setRows(list.ok ? { kind: 'ready', data: list.data } : { kind: 'failed', messageKey: list.messageKey });
  }, [repo, activityId]);

  useEffect(() => {
    void read();
  }, [read]);

  const act = async (memberId: string, what: 'register' | 'unregister') => {
    setBusy(memberId);
    setProblem(null);
    setNotice(null);
    const result = await guard(
      () => (what === 'register' ? repo.register(activityId, memberId) : repo.unregister(activityId, memberId, '')),
      () => setProblem('activities.roster.states.error'),
    );
    if (result && !result.ok) setProblem(result.messageKey);
    if (result?.ok) {
      setNotice(result.data === 'waitlisted' ? 'activities.roster.waitlisted' : what === 'register' ? 'activities.roster.registered' : 'activities.roster.removed');
      await read();
    }
    setBusy(null);
  };

  const all = rows.kind === 'ready' ? rows.data : [];
  const onList = all.filter((row) => row.registrationState !== null && ON_LIST.has(row.registrationState));
  const available = all.filter((row) => (row.registrationState === null || row.registrationState === 'cancelled') && row.allowed);
  const blocked = all.filter((row) => (row.registrationState === null || row.registrationState === 'cancelled') && !row.allowed);

  const person = (row: RosterRow, action: React.ReactNode) => (
    <li key={row.memberId} className="rs-row">
      <div className="rs-row__who">
        <span className="rs-row__name">{row.name}</span>
        <span className="rs-code" dir="ltr">{row.scoutCode}</span>
        <span className="rs-row__meta">
          {row.stageNameAr}
          {row.unitNameAr ? ` · ${row.unitNameAr}` : ''}
        </span>
      </div>
      {action}
    </li>
  );

  return (
    <section className="rs-page" aria-labelledby="rs-title">
      <div className="rs-back">
        <Link className="mt-link" to={`${base}/activities`}>
          <ArrowRight size={15} aria-hidden="true" /> {t('activities.roster.back')}
        </Link>
        <Link className="mt-link" to={`${base}/activities/${activityId}`}>
          {t('activities.roster.openActivity')}
        </Link>
      </div>

      {header.kind === 'loading' && <p className="rs-state">{t('activities.roster.states.loading')}</p>}
      {header.kind === 'failed' && <p className="rs-state">{t(header.messageKey)}</p>}
      {header.kind === 'ready' && (
        <header className="rs-head">
          <h1 id="rs-title">{header.data.titleAr}</h1>
          <p className="rs-head__meta">
            <span><CalendarDays size={14} aria-hidden="true" /> <span dir="ltr">{formatDate(header.data.startsAt, arabic ? 'ar' : 'en')}</span></span>
            {header.data.location ? <span><MapPin size={14} aria-hidden="true" /> {header.data.location}</span> : null}
            {header.data.unitNameAr ? <span><Users size={14} aria-hidden="true" /> {header.data.unitNameAr}</span> : null}
          </p>
          <dl className="rs-counts">
            <div><dt>{t('activities.roster.registered')}</dt><dd>{formatNumber(header.data.registered)}</dd></div>
            <div><dt>{t('activities.roster.waitlisted')}</dt><dd>{formatNumber(header.data.waitlisted)}</dd></div>
            <div>
              <dt>{t('activities.roster.capacity')}</dt>
              <dd>{header.data.capacity === null ? t('activities.roster.noCapacity') : formatNumber(header.data.capacity)}</dd>
            </div>
          </dl>
        </header>
      )}

      {notice && <p className="rs-notice" role="status">{t(notice)}</p>}
      {problem && <p className="rs-problem" role="alert">{t(problem)}</p>}

      {rows.kind === 'loading' && <p className="rs-state">{t('activities.roster.states.loading')}</p>}
      {rows.kind === 'failed' && <p className="rs-state">{t(rows.messageKey)}</p>}

      {rows.kind === 'ready' && (
        <>
          <section className="rs-group" aria-labelledby="rs-onlist">
            <h2 id="rs-onlist">{t('activities.roster.onList')}</h2>
            {onList.length === 0 && <p className="rs-state">{t('activities.roster.onListEmpty')}</p>}
            {onList.length > 0 && (
              <ul className="rs-list">
                {onList.map((row) => person(row, (
                  <div className="rs-row__actions">
                    {row.registrationState === 'waitlisted' && <span className="rs-pill">{t('activities.roster.state.waitlisted')}</span>}
                    <button type="button" className="as-btn as-btn--sm" disabled={busy === row.memberId} onClick={() => void act(row.memberId, 'unregister')}>
                      <UserMinus size={14} aria-hidden="true" /> {t('activities.roster.remove')}
                    </button>
                  </div>
                )))}
              </ul>
            )}
          </section>

          <section className="rs-group" aria-labelledby="rs-available">
            <h2 id="rs-available">{t('activities.roster.available')}</h2>
            {available.length === 0 && <p className="rs-state">{t('activities.roster.availableEmpty')}</p>}
            {available.length > 0 && (
              <ul className="rs-list">
                {available.map((row) => person(row, (
                  <div className="rs-row__actions">
                    <button type="button" className="as-btn as-btn--sm as-btn--primary" disabled={busy === row.memberId} onClick={() => void act(row.memberId, 'register')}>
                      <UserPlus size={14} aria-hidden="true" /> {t('activities.roster.add')}
                    </button>
                  </div>
                )))}
              </ul>
            )}
          </section>

          {blocked.length > 0 && (
            <section className="rs-group" aria-labelledby="rs-blocked">
              <h2 id="rs-blocked">{t('activities.roster.blockedTitle')}</h2>
              <ul className="rs-list rs-list--muted">
                {blocked.map((row) => person(row, (
                  <span className="rs-row__why">
                    {row.blockedCode ? t(`activities.roster.blocked.${row.blockedCode}`, { defaultValue: row.blockedCode }) : t('activities.roster.blocked.unknown')}
                  </span>
                )))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}
