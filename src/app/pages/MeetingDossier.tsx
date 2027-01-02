import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ClipboardCheck, ClipboardList, Clock, MapPin, MessageSquareHeart, PencilLine, Users } from 'lucide-react';
import { getMeetingsRepository, type MeetingDossierData } from '../../core/meetings';
import { formatDate, formatDateTime, formatNumber, formatTime } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './meetings.css';
import { QuorumRing } from '../components/Marks';

/**
 * One meeting, opened.
 *
 * The owner's sentence was «لا أستطيع فتح الاجتماع», and the answer is this screen: the meeting, its preparation and
 * its attendance in one place, read in one call (`app.meeting_dossier`, 0251) so a half-drawn screen cannot show one
 * meeting's parts beside another meeting's register.
 *
 * What it refuses to do: it does not present a preparation as complete because it exists. The sheet's own minutes are
 * put against the meeting's window, and the difference is stated in words — «فاضل 20 دقيقة» or «أطول بـ 10 دقائق» —
 * because a leader deciding whether the evening is planned needs that number, not a green chip.
 */
type Load = { kind: 'loading' } | { kind: 'failed'; messageKey: string; reason: string } | { kind: 'ready'; data: MeetingDossierData };

export function MeetingDossier({ previewMeetingId }: { previewMeetingId?: string } = {}) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const base = useAreaBase();
  const { meetingId: routeMeetingId } = useParams();
  // The development preview has no route parameter: it draws this screen over a fixed meeting.
  const meetingId = previewMeetingId ?? routeMeetingId ?? '';
  const repo = getMeetingsRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  // The two writes on a meeting (0396): the form and the cancellation. Both call the database's own functions, which
  // ask the same door as the meeting and refuse a cancelled one; a refusal is shown in the database's words.
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState({ titleAr: '', startsAt: '', endsAt: '', place: '' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'meetings.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.dossier(meetingId), () => setLoad({ kind: 'failed', messageKey: 'meetings.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', data: result.data });
  }, [repo, meetingId]);

  useEffect(() => {
    if (load.kind !== 'ready') return;
    setDraft({
      titleAr: load.data.meeting.titleAr,
      startsAt: load.data.meeting.startsAt.slice(0, 16),
      endsAt: (load.data.meeting.endsAt ?? '').slice(0, 16),
      place: load.data.meeting.place ?? '',
    });
  }, [load]);

  useEffect(() => {
    void read();
  }, [read]);

  if (load.kind === 'loading') return <p className="mt-state">{t('meetings.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="mt-state mt-state--card">
        <h1>{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('meetings.states.goToSignIn')}
          </Link>
        )}
        <Link className="mt-link" to={`${base}/meetings`}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('meetings.dossier.back')}
        </Link>
      </div>
    );
  }

  const { meeting, agenda, agendaMinutes, attendance } = load.data;
  const windowMinutes = meeting.endsAt
    ? Math.max(0, Math.round((new Date(meeting.endsAt).getTime() - new Date(meeting.startsAt).getTime()) / 60000))
    : null;
  const difference = windowMinutes === null ? 0 : agendaMinutes - windowMinutes;
  const recordedShare = attendance.members === 0 ? 0 : Math.round((attendance.recorded / attendance.members) * 100);

  const saveEdit = async () => {
    setBusy(true);
    setProblem(null);
    const result = await repo.updateMeeting(meeting.id, {
      titleAr: draft.titleAr,
      startsAt: new Date(draft.startsAt).toISOString(),
      endsAt: draft.endsAt ? new Date(draft.endsAt).toISOString() : null,
      place: draft.place,
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(t('meetings.dossier.writeFailed'));
      return;
    }
    setEditing(false);
    await read();
  };

  const cancelMeeting = async () => {
    setBusy(true);
    setProblem(null);
    const result = await repo.cancelMeeting(meeting.id, reason);
    setBusy(false);
    if (!result.ok) {
      setProblem(t('meetings.dossier.writeFailed'));
      return;
    }
    setCancelling(false);
    setReason('');
    await read();
  };

  return (
    <div className="mt-page">
      <header className="mt-head">
        <p className="mt-eyebrow">{t('meetings.dossier.eyebrow')}</p>
        <h1 className="mt-title">{meeting.titleAr}</h1>
        <p className="mt-sub">
          <span>{meeting.unitNameAr}</span>
          <span>{meeting.subunitNameAr ?? t('meetings.list.wholeUnit')}</span>
          <span dir="ltr">{formatDateTime(meeting.startsAt, arabic ? 'ar' : 'en')}</span>
          {meeting.place && (
            <span className="mt-sub__place">
              <MapPin size={12} aria-hidden="true" /> {meeting.place}
            </span>
          )}
        </p>
      </header>

      <div className="mt-actions">
        {load.data.canPrepare && (
          <Link className="as-btn as-btn--primary" to={`${base}/meetings/${meeting.id}/prepare`}>
            <PencilLine size={14} aria-hidden="true" />
            {agenda.length > 0 ? t('meetings.dossier.editPreparation') : t('meetings.dossier.prepare')}
          </Link>
        )}
        <Link className="as-btn" to={`${base}/meetings/${meeting.id}/report`}>
          <ClipboardCheck size={14} aria-hidden="true" /> {t('meetings.report.open')}
        </Link>
        {/* What the members said (0336): the same meeting, the other side of the report. */}
        <Link className="as-btn" to={`${base}/meetings/${meeting.id}/feedback`}>
          <MessageSquareHeart size={14} aria-hidden="true" /> {t('feedback.admin.open')}
        </Link>
        {load.data.canRecord && base === '/leader' && (
          <Link className="as-btn" to={`/leader/attendance?meeting=${meeting.id}`}>
            <ClipboardList size={14} aria-hidden="true" /> {t('meetings.dossier.register')}
          </Link>
        )}
        {load.data.canRecord && base !== '/leader' && <p className="mt-hint">{t('meetings.dossier.registerHint')}</p>}
        {/* A meeting can be changed or called off (0396). A cancelled one keeps its record and loses both buttons. */}
        {!meeting.cancelledAt ? (
          <>
            <button className="as-btn" type="button" onClick={() => { setCancelling(false); setEditing((open) => !open); }}>
              {t('meetings.dossier.editMeeting')}
            </button>
            <button className="as-btn" type="button" onClick={() => { setEditing(false); setCancelling((open) => !open); }}>
              {t('meetings.dossier.cancelMeeting')}
            </button>
          </>
        ) : (
          <span className="mt-cancelled">{t('meetings.list.cancelled')}{meeting.cancelReason ? ` — ${meeting.cancelReason}` : ''}</span>
        )}
      </div>

      {problem ? <p className="mt-state mt-state--problem">{problem}</p> : null}

      {editing ? (
        <section className="mt-card" aria-label={t('meetings.dossier.editMeeting')}>
          <div className="mt-card__body as-stack">
            <label className="as-sm">
              <span>{t('meetings.form.title')}</span>
              <input className="as-input" value={draft.titleAr} onChange={(event) => setDraft({ ...draft, titleAr: event.target.value })} />
            </label>
            <label className="as-sm">
              <span>{t('meetings.form.startsAt')}</span>
              <input className="as-input" type="datetime-local" dir="ltr" value={draft.startsAt} onChange={(event) => setDraft({ ...draft, startsAt: event.target.value })} />
            </label>
            <label className="as-sm">
              <span>{t('meetings.form.endsAt')}</span>
              <input className="as-input" type="datetime-local" dir="ltr" value={draft.endsAt} onChange={(event) => setDraft({ ...draft, endsAt: event.target.value })} />
            </label>
            <label className="as-sm">
              <span>{t('meetings.form.place')}</span>
              <input className="as-input" value={draft.place} onChange={(event) => setDraft({ ...draft, place: event.target.value })} />
            </label>
            <button className="as-btn as-btn--primary" type="button" disabled={busy} onClick={() => void saveEdit()}>
              {busy ? t('meetings.dossier.saving') : t('meetings.dossier.save')}
            </button>
          </div>
        </section>
      ) : null}

      {cancelling ? (
        <section className="mt-card" aria-label={t('meetings.dossier.cancelMeeting')}>
          <div className="mt-card__body as-stack">
            <p className="as-sm">{t('meetings.dossier.cancelHint')}</p>
            <label className="as-sm">
              <span>{t('meetings.dossier.cancelReason')}</span>
              <input className="as-input" value={reason} onChange={(event) => setReason(event.target.value)} />
            </label>
            <button className="as-btn" type="button" disabled={busy || reason.trim() === ''} onClick={() => void cancelMeeting()}>
              {busy ? t('meetings.dossier.saving') : t('meetings.dossier.cancelConfirm')}
            </button>
          </div>
        </section>
      ) : null}

      <section className="mt-card" aria-label={t('meetings.dossier.agenda')}>
        <div className="mt-card__head">
          <h2 className="mt-card__title">{t('meetings.dossier.agenda')}</h2>
          <span className="mt-chip" data-tone={agenda.length > 0 ? 'ok' : 'warn'}>
            <Clock size={12} aria-hidden="true" />
            {t('meetings.dossier.preparedLabel')} {t('meetings.count.minutes', { count: agendaMinutes })}
            {windowMinutes !== null && (
              <>
                {' · '}
                {t('meetings.dossier.windowLabel')} {t('meetings.count.minutes', { count: windowMinutes })}
              </>
            )}
          </span>
        </div>

        {meeting.preparationNotes && <p className="mt-notes">{meeting.preparationNotes}</p>}

        {agenda.length === 0 ? (
          <p className="mt-empty">{t('meetings.dossier.agendaEmpty')}</p>
        ) : (
          <ol className="mt-timeline">
            {agenda.map((part) => (
              <li key={`${part.position}-${part.topicAr}`} className="mt-part">
                {/* Each time is isolated from the other: the «م» of an Arabic clock is what bidi reorders when the
                    two times sit in one run, and the range then read end-first. */}
                <span className="mt-part__time">
                  <bdi>{part.startsAt ? formatTime(new Date(part.startsAt), arabic ? 'ar' : 'en') : '—'}</bdi>
                  <span className="mt-part__dash">–</span>
                  <bdi>{part.endsAt ? formatTime(new Date(part.endsAt), arabic ? 'ar' : 'en') : '—'}</bdi>
                </span>
                <span className="mt-part__body">
                  <span className="mt-part__topic">{part.topicAr}</span>
                  <span className="mt-part__meta">
                    <span>{t('meetings.dossier.duration', { count: part.durationMinutes })}</span>
                    {part.toolsAr && <span>{t('meetings.dossier.toolsValue', { tools: part.toolsAr })}</span>}
                    {part.responsibleName && (
                      <span className="mt-chip" data-tone="muted">
                        {t('meetings.dossier.responsibleValue', {
                          name: part.responsibleName,
                          role: part.responsibleKind === 'leader' ? t('meetings.dossier.roleLeader') : t('meetings.dossier.roleScout'),
                        })}
                      </span>
                    )}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}

        {windowMinutes !== null && agenda.length > 0 && difference !== 0 && (
          <p className="mt-note" data-tone={difference > 0 ? 'warn' : 'muted'}>
            {difference > 0
              ? t('meetings.dossier.over', { count: difference })
              : t('meetings.dossier.remaining', { count: -difference })}
          </p>
        )}

        <p className="mt-hint">
          {meeting.preparedByName && meeting.preparedAt ? (
            <>
              {t('meetings.dossier.prepared', {
                name: meeting.preparedByName,
                when: formatDate(meeting.preparedAt, arabic ? 'ar' : 'en'),
              })}{' '}
              <span className="mt-when" dir="ltr">
                {formatTime(new Date(meeting.preparedAt), arabic ? 'ar' : 'en')}
              </span>
            </>
          ) : (
            t('meetings.dossier.notPrepared')
          )}
        </p>
      </section>

      <section className="mt-card" aria-label={t('meetings.dossier.attendanceTitle')}>
        <div className="mt-card__head">
          <h2 className="mt-card__title">{t('meetings.dossier.attendanceTitle')}</h2>
          <span className="mt-chip" data-tone={attendance.open ? 'ok' : 'muted'}>
            {attendance.open ? t('meetings.dossier.open') : t('meetings.dossier.notOpen')}
          </span>
        </div>

        <div className="mt-attendance">
          <QuorumRing done={attendance.recorded} total={attendance.members} />
          <div className="mt-attendance__figure">
            <Users size={15} aria-hidden="true" />
            <span>{t('meetings.dossier.attendanceRecorded', { done: formatNumber(attendance.recorded), total: formatNumber(attendance.members) })}</span>
          </div>
          <div className="mt-bar" role="img" aria-label={t('meetings.dossier.attendanceBar', { done: attendance.recorded, total: attendance.members })}>
            <span className="mt-bar__fill" style={{ width: `${recordedShare}%` }} />
          </div>
          <ul className="mt-counts">
            {(['present', 'absent', 'excused', 'late'] as const).map((state) => (
              <li key={state} className="mt-counts__row" data-state={state}>
                <span className="mt-counts__label">{t(`meetings.dossier.state.${state}`)}</span>
                <span className="mt-counts__value" dir="ltr">{formatNumber(attendance[state])}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <p className="mt-hint">
        <Link className="mt-link" to={`${base}/meetings`}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('meetings.dossier.back')}
        </Link>
        <Link className="mt-link" to={`${base}/patrols`}>
          {t('meetings.tabs.patrols')} <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </p>
    </div>
  );
}
