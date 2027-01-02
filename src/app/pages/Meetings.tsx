import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Check, ClipboardList, MapPin, Repeat2, Users } from 'lucide-react';
import { getMeetingsRepository, type MeetingListItem, type MeetingUnit } from '../../core/meetings';
import { formatDateTime, formatNumber } from '../../core/format';
import { UnitPicker } from '../components/UnitPicker';
import { SkeletonStack } from '../../ui/Skeleton';
import { useAreaBase } from '../portalBase';
import './meetings.css';

/**
 * The meetings of a unit: the list that opens one.
 *
 * The list says only what the database can honestly say without opening a meeting — how many parts are written, how
 * long they run, and whether anybody has prepared the meeting at all (`has_preparation`, 0251). It does not claim a
 * sheet is good, and it does not invent a meeting that is not stored: an empty list is drawn as an empty list with the
 * one place a meeting is created named.
 */
type UnitsLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; units: MeetingUnit[] };

type ListLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: MeetingListItem[] };

export function Meetings() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const base = useAreaBase();
  const repo = getMeetingsRepository();

  const [units, setUnits] = useState<UnitsLoad>({ kind: 'loading' });
  const [unitId, setUnitId] = useState('');
  const [list, setList] = useState<ListLoad>({ kind: 'loading' });

  const readUnits = useCallback(async () => {
    if (!repo.isConfigured) {
      setUnits({ kind: 'failed', messageKey: 'meetings.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.units(), () => setUnits({ kind: 'failed', messageKey: 'meetings.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setUnits({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setUnits({ kind: 'ready', units: result.data });
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void readUnits();
  }, [readUnits]);

  const readMeetings = useCallback(
    async (unit: string) => {
      if (!unit) return;
      setList({ kind: 'loading' });
      const result = await guard(() => repo.meetings(unit), () => setList({ kind: 'failed', messageKey: 'meetings.states.error' }));
      if (!result) return;
      if (!result.ok) {
        setList({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setList({ kind: 'ready', rows: result.data });
    },
    [repo],
  );

  useEffect(() => {
    void readMeetings(unitId);
  }, [readMeetings, unitId]);

  if (units.kind === 'loading') return <SkeletonStack rows={3} label={t('meetings.states.loading')} />;
  if (units.kind === 'failed') {
    return (
      <div className="mt-state mt-state--card">
        <h1>{t(units.messageKey)}</h1>
        {units.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('meetings.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }
  if (units.units.length === 0) {
    return (
      <div className="mt-state mt-state--card">
        <h1>{t('meetings.title')}</h1>
        <p className="mt-empty">{t('meetings.list.noUnit')}</p>
      </div>
    );
  }

  const rows = list.kind === 'ready' ? list.rows : [];

  return (
    <div className="mt-page">
      <header className="mt-head">
        <p className="mt-eyebrow">{t('meetings.eyebrow')}</p>
        <h1 className="mt-title">{t('meetings.title')}</h1>
        <p className="mt-hint">{t('meetings.hint')}</p>
      </header>

      <div className="mt-toolbar">
        <UnitPicker label={t('meetings.unit')} units={units.units} value={unitId} onChange={setUnitId} />
        {/* The bank is fed by these meetings' reports (0334), so the way to it sits where the reports are written. */}
        <Link className="as-btn as-btn--sm" to={`${base}/meetings/challenges`}>
          <Repeat2 size={14} aria-hidden="true" /> {t('meetings.challenges')}
        </Link>
      </div>

      {list.kind === 'loading' && <SkeletonStack rows={5} label={t('meetings.states.loading')} />}
      {list.kind === 'failed' && <p className="mt-state mt-state--problem">{t(list.messageKey)}</p>}

      {list.kind === 'ready' && rows.length === 0 && (
        <section className="mt-card mt-empty-card">
          <p className="mt-empty">{t('meetings.list.empty')}</p>
          <p className="mt-hint">{t('meetings.list.emptyHint')}</p>
          <Link className="as-btn as-btn--sm" to={`${base}/attendance`}>
            <ClipboardList size={14} aria-hidden="true" /> {t('meetings.list.goToCentre')}
          </Link>
        </section>
      )}

      {list.kind === 'ready' && rows.length > 0 && (
        <ul className="mt-list">
          {rows.map((row) => (
            <li key={row.meetingId} className="mt-row" data-prepared={row.hasPreparation}>
              <div className="mt-row__when" dir="ltr">
                <CalendarClock size={14} aria-hidden="true" />
                <span>{formatDateTime(row.startsAt, arabic ? 'ar' : 'en')}</span>
              </div>
              <div className="mt-row__body">
                <span className="mt-row__title">
                  {row.titleAr}
                  {/* A cancelled meeting is marked where it is listed, not hidden: it is still the record of an evening
                      that was planned and called off (0396). */}
                  {row.cancelledAt ? <span className="mt-cancelled">{t('meetings.list.cancelled')}</span> : null}
                </span>
                <span className="mt-row__meta">
                  <span className="mt-row__audience">
                    <Users size={12} aria-hidden="true" />
                    {row.subunitNameAr ?? t('meetings.list.wholeUnit')}
                  </span>
                  {row.place && (
                    <span className="mt-row__place">
                      <MapPin size={12} aria-hidden="true" />
                      {row.place}
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-row__facts">
                <span className="mt-chip" data-tone={row.hasPreparation ? 'ok' : 'warn'}>
                  {row.hasPreparation ? (
                    <>
                      <Check size={12} aria-hidden="true" /> {t('meetings.list.prepared')}
                    </>
                  ) : (
                    t('meetings.list.notPrepared')
                  )}
                </span>
                <span className="mt-chip">{t('meetings.list.parts', { count: row.agendaCount })}</span>
                <span className="mt-chip">{t('meetings.list.minutes', { count: row.preparationMinutes })}</span>
                <span className="mt-chip" data-tone={row.recordedCount > 0 ? 'ok' : 'muted'}>
                  {t('meetings.list.attendance', { done: formatNumber(row.recordedCount), total: formatNumber(row.memberCount) })}
                </span>
              </div>
              <Link className="as-btn as-btn--sm mt-row__open" to={`${base}/meetings/${row.meetingId}`}>
                {t('meetings.list.open')}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-hint">
        <Link className="mt-link" to={base}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('meetings.list.back')}
        </Link>
      </p>
    </div>
  );
}
