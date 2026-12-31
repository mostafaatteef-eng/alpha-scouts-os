import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarPlus, Check, ClipboardList, MapPin } from 'lucide-react';
import { getAttendanceRepository, type MeetingRow, type SubunitRef, type UnitRef } from '../../core/attendance';
import { formatDateTime, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import { SkeletonStack } from '../../ui/Skeleton';
import { LeaderDashboard } from './leader/Dashboard';
import './leader-centre.css';

/**
 * The leader's centre: their unit's meetings, and the one thing they need before a meeting — to create it.
 *
 * The units on this screen are the units where this person holds the permission to record, taken from their own
 * permissions rather than from a role name. A leader with two units sees two; an administrator who granted the
 * permission to a deputy gives them this screen with it.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; units: UnitRef[]; meetings: MeetingRow[] }
  | { kind: 'failed'; messageKey: string; reason: string };

export function LeaderCentre() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getAttendanceRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [unitId, setUnitId] = useState('');
  const [subunitId, setSubunitId] = useState('');
  const [subunits, setSubunits] = useState<SubunitRef[]>([]);
  const [startsAt, setStartsAt] = useState('');
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'centre.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const units = await guard(() => repo.units(), () => setLoad({ kind: 'failed', messageKey: 'centre.states.error', reason: 'error' }));
    if (!units) return;;
    if (!units.ok) {
      setLoad({ kind: 'failed', messageKey: units.messageKey, reason: units.reason });
      return;
    }
    if (units.data.length === 0) {
      setLoad({ kind: 'ready', units: [], meetings: [] });
      return;
    }
    // The patrols this person may name as an audience, and the unit the form is pointing at. A failed read here
    // leaves the picker empty, which means "the whole unit": the same meeting this screen could always create.
    const patrols = await guard(() => repo.subunits(), () => setSubunits([]));
    setSubunits(patrols && patrols.ok ? patrols.data : []);
    setUnitId((current) => current || units.data[0].id);
    const lists = await guard(() => Promise.all(units.data.map((unit) => repo.meetings(unit.id))), () => setLoad({ kind: 'failed', messageKey: 'centre.states.error', reason: 'error' }));
    if (!lists) return;
    const failed = lists.find((list) => !list.ok);
    if (failed && !failed.ok) {
      setLoad({ kind: 'failed', messageKey: failed.messageKey, reason: failed.reason });
      return;
    }
    const meetings = lists.flatMap((list, index) =>
      list.ok ? list.data.map((meeting) => ({ ...meeting, unitNameAr: units.data[index].nameAr })) : [],
    );
    setLoad({ kind: 'ready', units: units.data, meetings });
  }, [repo]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const activeUnitId = unitId || (load.kind === 'ready' && load.units.length > 0 ? load.units[0].id : '');
  const audienceOptions = subunits.filter((patrol) => patrol.unitId === activeUnitId);

  const create = async () => {
    if (load.kind !== 'ready' || load.units.length === 0) return;
    if (!title.trim() || !startsAt) {
      setProblem(t('centre.errors.required'));
      return;
    }
    setBusy(true);
    const result = await repo.createMeeting(activeUnitId, {
      titleAr: title.trim(),
      startsAt: new Date(startsAt).toISOString(),
      place: place.trim() || null,
    }, subunitId || null);
    setBusy(false);
    if (!result.ok) {
      // The reason, not the server's own sentence: a refusal code becomes a sentence in the person's language.
      setProblem(t(`centre.errors.${result.reason ?? 'error'}`));
      return;
    }
    setProblem(null);
    setNotice(t('centre.notices.created'));
    setTitle('');
    setStartsAt('');
    setPlace('');
    setCreating(false);
    await reload();
  };

  // The screen keeps its title in every state. A page that replaces its own heading with an error message loses the
  // one thing that tells the reader where they are — and a person who lands here from a link cannot tell a broken
  // screen from a screen that is working and has nothing to show yet.
  if (load.kind === 'loading' || load.kind === 'failed') {
    return (
      <div className="lc-page">
        <header className="lc-head">
          <p className="lc-eyebrow">{t('centre.eyebrow')}</p>
          <h1 className="lc-title">{t('centre.title')}</h1>
        </header>
        {load.kind === 'loading' ? (
          <div className="lc-state">
            <SkeletonStack rows={4} label={t('centre.states.loading')} />
          </div>
        ) : (
          <div className="lc-state lc-state--card">
            <h2>{t(load.messageKey)}</h2>
            {load.reason === 'no_session' && (
              <Link className="as-btn as-btn--primary" to="/login">
                {t('centre.states.goToSignIn')}
              </Link>
            )}
          </div>
        )}
      </div>
    );
  }

  if (load.units.length === 0) {
    return (
      <div className="lc-page">
        <header className="lc-head">
          <p className="lc-eyebrow">{t('centre.eyebrow')}</p>
          <h1 className="lc-title">{t('centre.title')}</h1>
        </header>
        <div className="lc-state lc-state--card">
          <h2>{t('centre.noUnit')}</h2>
          <p className="lc-hint">{t('centre.noUnitHint')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="lc-page">
      <header className="lc-head">
        <p className="lc-eyebrow">{t('centre.eyebrow')}</p>
        <h1 className="lc-title">
          <span className="lc-title__main">{t('centre.title')}</span>
          <span className="lc-title__sub">
            {load.units.map((unit) => unit.nameAr).join(' · ')}
          </span>
        </h1>
      </header>

      {problem && <p className="lc-problem">{problem}</p>}
      {notice && <p className="lc-notice">{notice}</p>}

      <LeaderDashboard />

      <section className="lc-card" aria-label={t('centre.meetingsLabel')}>
        <div className="lc-card__head">
          <h2 className="lc-card__title">{t('centre.meetingsLabel')}</h2>
          <span className="lc-card__meta" dir="auto">
            {t('centre.meetingCount', { count: load.meetings.length })}
          </span>
          <button type="button" className="as-btn as-btn--sm" onClick={() => setCreating((open) => !open)}>
            <CalendarPlus size={14} /> {t('centre.newMeeting')}
          </button>
        </div>

        {creating && (
          <div className="lc-form">
            {load.units.length > 1 && (
              <label className="lc-input">
                <span>{t('centre.fields.unit')}</span>
                <select
                  className="lc-input__select"
                  value={activeUnitId}
                  onChange={(e) => { setUnitId(e.target.value); setSubunitId(''); }}
                >
                  {load.units.map((unit) => (
                    <option key={unit.id} value={unit.id}>{unit.nameAr}</option>
                  ))}
                </select>
              </label>
            )}
            {audienceOptions.length > 0 && (
              <label className="lc-input">
                <span>{t('centre.fields.audience')}</span>
                <select className="lc-input__select" value={subunitId} onChange={(e) => setSubunitId(e.target.value)}>
                  <option value="">{t('centre.fields.audienceAll')}</option>
                  {audienceOptions.map((patrol) => (
                    <option key={patrol.id} value={patrol.id}>{patrol.nameAr}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="lc-input">
              <span>{t('centre.fields.title')}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('centre.fields.titlePlaceholder')} />
            </label>
            <DateField
              label={t('centre.fields.startsAt')}
              value={startsAt}
              onChange={setStartsAt}
              required
            />
            <label className="lc-input">
              <span>{t('centre.fields.place')}</span>
              <input value={place} onChange={(e) => setPlace(e.target.value)} />
            </label>
            <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void create()}>
              <Check size={14} /> {busy ? t('centre.saving') : t('centre.create')}
            </button>
          </div>
        )}

        {load.meetings.length === 0 ? (
          <p className="lc-empty">{t('centre.emptyMeetings')}</p>
        ) : (
          <ul className="lc-list">
            {load.meetings.map((meeting) => (
              <li key={meeting.meetingId} className="lc-meeting">
                <div className="lc-meeting__when" dir="ltr">
                  {formatDateTime(meeting.startsAt, arabic ? 'ar' : 'en')}
                </div>
                <div className="lc-meeting__body">
                  <span className="lc-meeting__title">{meeting.titleAr}</span>
                  <span className="lc-meeting__meta">
                    {meeting.unitNameAr}
                    {meeting.place ? (
                      <>
                        {' · '}
                        <MapPin size={12} aria-hidden="true" /> {meeting.place}
                      </>
                    ) : null}
                  </span>
                </div>
                <div className="lc-meeting__counts" dir="auto">
                  <span className="lc-count">
                    <ClipboardList size={13} aria-hidden="true" />
                    {t('centre.recorded', {
                      done: formatNumber(meeting.recordedCount),
                      total: formatNumber(meeting.memberCount),
                    })}
                  </span>
                  <span className={`lc-chip${meeting.isRecorded ? ' is-done' : ''}`}>
                    {meeting.isRecorded ? t('centre.recordedState') : t('centre.notRecorded')}
                  </span>
                  {!meeting.canRecord && <span className="lc-chip lc-chip--muted">{t('centre.notOpen')}</span>}
                  <Link className="as-btn as-btn--sm" to={`/leader/attendance?meeting=${meeting.meetingId}`}>
                    {t('centre.register.open')}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
