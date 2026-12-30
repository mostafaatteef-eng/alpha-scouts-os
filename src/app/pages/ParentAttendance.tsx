import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { CalendarCheck, ChevronDown, ChevronUp, Users } from 'lucide-react';
import { formatDate, formatNumber } from '../../core/format';
import {
  getGuardianAttendanceRepository,
  type GuardianChild,
  type GuardianMeeting,
} from '../../core/attendance/guardian';
import { getParentRepository } from '../../core/parent';
import './parent-attendance.css';

/**
 * The parent's attendance screen: one card per child, and the one sentence a parent came for.
 *
 * Three things this screen refuses to do:
 *
 *  * it never shows a percentage when there is nothing to divide by. A child whose unit has held no meeting has an
 *    unknown rate, not a zero — and a zero on a parent's screen reads as "your son never comes".
 *  * it never counts a meeting nobody recorded as an absence. `not_recorded` is shown as its own state, because the
 *    register not being filled is the leader's gap, not the child's.
 *  * it never says "no children linked" from a different source than the screen that lists the children. Whether the
 *    account is linked is read from `app.my_children` — the same read `/parent` makes — and this screen's own summary is
 *    only ever about attendance. Measured on production on 30 December: a withdrawn child was listed on /parent and
 *    then this screen answered "no children linked to this account", because its summary filtered `status = 'active'`.
 *    A sentence about the link must come from the read that knows about the link.
 *  * it never explains the numbers differently from the leader's screen. The rate is the database's (0131, one
 *    definition with 0060) and this screen only formats it.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; children: GuardianChild[] };

type Detail = { kind: 'idle' } | { kind: 'loading'; memberId: string } | { kind: 'ready'; memberId: string; meetings: GuardianMeeting[] } | { kind: 'failed'; memberId: string; messageKey: string };

const STATE_TONE: Record<string, string> = {
  present: 'good',
  late: 'warn',
  excused: 'muted',
  absent: 'bad',
  not_recorded: 'muted',
};

export function ParentAttendance() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getGuardianAttendanceRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [detail, setDetail] = useState<Detail>({ kind: 'idle' });
  // `null` while unknown: the not-linked sentence is only allowed to be drawn from a read that answered.
  const [linked, setLinked] = useState<boolean | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'parentAttendance.states.not_configured', reason: 'not_configured' });
      return;
    }
    setLoad({ kind: 'loading' });
    // The link is `/parent`'s question, so it is `/parent`'s read. If this one fails we keep `null` and this screen
    // says nothing about the link at all.
    const mine = await guard(
      () => getParentRepository().children(),
      () => setLinked(null),
    );
    setLinked(mine && mine.ok ? mine.data.linked : null);
    const result = await guard(() => repo.summary(), () => setLoad({ kind: 'failed', messageKey: 'parentAttendance.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', children: result.data });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const openChild = async (child: GuardianChild) => {
    if (detail.kind === 'ready' && detail.memberId === child.memberId) {
      setDetail({ kind: 'idle' });
      return;
    }
    setDetail({ kind: 'loading', memberId: child.memberId });
    const result = await repo.child(child.memberId, 20);
    setDetail(
      result.ok
        ? { kind: 'ready', memberId: child.memberId, meetings: result.data.meetings }
        : { kind: 'failed', memberId: child.memberId, messageKey: result.messageKey },
    );
  };

  const head = (
    <header className="pa-head">
      <p className="pa-eyebrow">{t('parentAttendance.eyebrow')}</p>
      <h1 className="pa-title">{t('parentAttendance.title')}</h1>
      <p className="pa-hint">{t('parentAttendance.hint')}</p>
    </header>
  );

  if (load.kind === 'loading') {
    return (
      <div className="pa-page">
        {head}
        <p className="pa-state">{t('parentAttendance.states.loading')}</p>
      </div>
    );
  }

  if (load.kind === 'failed') {
    return (
      <div className="pa-page">
        {head}
        <div className="pa-state pa-state--card">
          <h2>{t(load.messageKey)}</h2>
          <p className="pa-state__note">{t('parentAttendance.states.explain')}</p>
          {load.reason !== 'forbidden' && load.reason !== 'no_session' && (
            <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
              {t('parentAttendance.states.retry')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (load.children.length === 0) {
    // Two different sentences, because they are two different facts. "Not linked" is only said when the read that
    // knows about the link said so.
    const unlinked = linked === false;
    return (
      <div className="pa-page">
        {head}
        <div className="pa-state pa-state--card">
          <Users size={18} aria-hidden="true" />
          <h2>{t(unlinked ? 'parentAttendance.empty.title' : 'parentAttendance.empty.noRecordsTitle')}</h2>
          <p className="pa-state__note">
            {t(unlinked ? 'parentAttendance.empty.body' : 'parentAttendance.empty.noRecordsBody')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="pa-page">
      {head}

      {load.children.every((child) => child.meetings === 0) && (
        <p className="pa-note">{t('parentAttendance.empty.noRecordsTitle')}</p>
      )}

      <ul className="pa-list">
        {load.children.map((child) => {
          const open = detail.kind !== 'idle' && detail.memberId === child.memberId;
          return (
            <li key={child.memberId} className="pa-child">
              <div className="pa-child__head">
                <div className="pa-child__who">
                  <span className="pa-child__name">
                    {child.name}
                    {child.status && (
                      <span className={`pa-status pa-status--${child.status}`}>{t(`parent.status.${child.status}`, { defaultValue: child.status })}</span>
                    )}
                  </span>
                  <span className="pa-child__meta" dir="auto">
                    <span className="pa-code" dir="ltr">{child.scoutCode}</span>
                    <span>{child.unitNameAr}</span>
                    {child.relation && (
                      <span className="pa-child__relation">
                        {t(`parentAttendance.relation.${child.relation}`, { defaultValue: child.relation })}
                      </span>
                    )}
                  </span>
                </div>
                <span className={`pa-rate${child.ratePercent === null ? ' is-unknown' : child.ratePercent >= 90 ? ' is-good' : ' is-warn'}`} dir="ltr">
                  {child.ratePercent === null ? '—' : `${formatNumber(child.ratePercent)}٪`}
                </span>
              </div>

              <div className="pa-facts">
                <div className="pa-fact">
                  <span className="pa-fact__label">{t('parentAttendance.facts.meetings')}</span>
                  <span className="pa-fact__value" dir="ltr">{formatNumber(child.meetings)}</span>
                </div>
                <div className="pa-fact">
                  <span className="pa-fact__label">{t('parentAttendance.facts.attended')}</span>
                  <span className="pa-fact__value" dir="ltr">{formatNumber(child.attended)}</span>
                </div>
                <div className="pa-fact">
                  <span className="pa-fact__label">{t('parentAttendance.facts.absentThisMonth')}</span>
                  <span className="pa-fact__value" dir="ltr">{formatNumber(child.monthAbsent)}</span>
                </div>
              </div>

              <p className="pa-sentence">
                {child.ratePercent === null
                  ? t('parentAttendance.sentence.noMeetings')
                  : t('parentAttendance.sentence.summary', {
                      attended: formatNumber(child.attended),
                      total: formatNumber(child.meetings),
                      rate: formatNumber(child.ratePercent),
                    })}
                {child.monthAbsent > 0 && (
                  <span className="pa-sentence__month">
                    {' '}
                    {t('parentAttendance.sentence.monthAbsent', { absent: formatNumber(child.monthAbsent) })}
                  </span>
                )}
              </p>

              <div className="pa-child__foot">
                <button type="button" className="as-btn as-btn--sm" aria-expanded={open} onClick={() => void openChild(child)}>
                  <CalendarCheck size={14} aria-hidden="true" />
                  {open ? t('parentAttendance.meetings.hide') : t('parentAttendance.meetings.show')}
                  {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                </button>
              </div>

              {open && detail.kind === 'loading' && <p className="pa-state">{t('parentAttendance.states.loading')}</p>}
              {open && detail.kind === 'failed' && <p className="pa-state">{t(detail.messageKey)}</p>}
              {open && detail.kind === 'ready' && (
                <ul className="pa-meetings">
                  {detail.meetings.length === 0 && <li className="pa-meetings__empty">{t('parentAttendance.meetings.empty')}</li>}
                  {detail.meetings.map((meeting) => (
                    <li key={meeting.meetingId} className="pa-meeting">
                      <span className="pa-meeting__title">{meeting.titleAr}</span>
                      <span className="pa-meeting__date" dir="ltr">
                        {formatDate(meeting.startsAt, arabic ? 'ar' : 'en')}
                      </span>
                      <span className={`pa-pill is-${STATE_TONE[meeting.state] ?? 'muted'}`}>
                        {t(`parentAttendance.state.${meeting.state}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
