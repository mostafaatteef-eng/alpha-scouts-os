import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check } from 'lucide-react';
import {
  getPatrolsRepository,
  type PatrolDetailData,
  type PatrolMeeting,
  type RollCallEntry,
} from '../../core/patrols';
import { formatDateTime, formatNumber } from '../../core/format';
import './patrols.css';
import { RollMark } from '../components/Marks';
// The save bar is the preparation sheet's (`.mt-savebar`), borrowed rather than copied: a product where one save bar is
// laid out one way and the next one another way reads as two products.
import './meetings.css';

/**
 * The roll call a patrol leader takes: his patrol's scouts, at a meeting that has started.
 *
 * This is the whole of what a scout who leads a patrol may do (0252). The screen decides nothing about that: it asks
 * `my_led_patrol` on load, and `patrol_attendance_save` asks the same question again when it writes — a scout moved out
 * of the patrol between the two calls is refused by the server, and the screen says the fact rather than the reason.
 *
 * One state line and nothing else: a scout standing in a hall with a phone does not need the screen explained to him.
 * The cards are the register's, at the same size, because it is the same act.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'not-leading' }
  | { kind: 'ready'; patrol: PatrolDetailData; meetings: PatrolMeeting[] };

const STATES = ['present', 'absent', 'excused', 'late'] as const;
type Mark = { state: (typeof STATES)[number]; reason: string };

export function PatrolRollCall() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getPatrolsRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [meetingId, setMeetingId] = useState('');
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ written: number; corrected: number } | null>(null);
  /**
   * The members this person has touched since the last save, which is not the same thing as the members on screen.
   *
   * `marks` holds what the server recorded (0285) as well as the edits in hand, so counting its keys as "changes" told
   * the person «فيه تغيير لسه ما اتحفظش» the moment a meeting had any attendance in it — measured on the live build
   * 2026-12-29, after a save, with nothing touched. The note and the button follow the edits; the buttons follow the
   * marks.
   */
  const [edited, setEdited] = useState<string[]>([]);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'patrols.states.notConfigured' });
      return;
    }
    const led = await guard(() => repo.ledPatrol(), () => setLoad({ kind: 'failed', messageKey: 'patrols.states.error' }));
    if (!led) return;;
    if (!led.ok) {
      setLoad({ kind: 'failed', messageKey: led.messageKey });
      return;
    }
    if (led.data === null) {
      setLoad({ kind: 'not-leading' });
      return;
    }
    const leadingId = led.data;
    const answers = await guard(() => Promise.all([repo.detail(leadingId), repo.myMeetings()]), () => setLoad({ kind: 'failed', messageKey: 'patrols.states.error' }));
    if (!answers) return;
    const [detail, meetings] = answers;
    if (!detail.ok || !meetings.ok) {
      setLoad({ kind: 'failed', messageKey: detail.ok ? (meetings.ok ? 'patrols.states.error' : meetings.messageKey) : detail.messageKey });
      return;
    }
    // The write refuses a meeting that has not started, so the list must not offer one.
    const started = meetings.data.filter((meeting) => new Date(meeting.startsAt).getTime() <= Date.now());
    setLoad({ kind: 'ready', patrol: detail.data, meetings: started });
    setMeetingId((current) => (current === '' ? started[0]?.meetingId ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  /**
   * The screen has to show what it wrote. `patrol_attendance_save` answers with counts and the patrol is re-read after
   * every save, but the buttons draw from pending marks — so a saved meeting came back with four unpressed buttons and a
   * header counting one recorded. `patrol_roll_call` (0285) is the read that closes it: the same door the write uses.
   */
  useEffect(() => {
    if (load.kind !== 'ready' || meetingId === '') return;
    let alive = true;
    void repo.rollCall(meetingId).then((result) => {
      if (!alive || !result.ok) return;
      const recorded: Record<string, Mark> = {};
      for (const row of result.data) {
        if (row.state !== null) recorded[row.memberId] = { state: row.state, reason: row.reason ?? '' };
      }
      setMarks(recorded);
      setEdited([]);
    });
    return () => { alive = false; };
  }, [repo, load, meetingId]);

  const patrol = load.kind === 'ready' ? load.patrol : null;
  const meetings = load.kind === 'ready' ? load.meetings : [];
  const meeting = useMemo(() => meetings.find((row) => row.meetingId === meetingId) ?? null, [meetings, meetingId]);

  const setState = (memberId: string, state: Mark['state']) => {
    setMarks((all) => ({ ...all, [memberId]: { state, reason: all[memberId]?.reason ?? '' } }));
    setEdited((all) => (all.includes(memberId) ? all : [...all, memberId]));
    setOutcome(null);
    setProblem(null);
  };

  const setReason = (memberId: string, reason: string) => {
    setMarks((all) => (all[memberId] ? { ...all, [memberId]: { ...all[memberId], reason } } : all));
    setEdited((all) => (all.includes(memberId) ? all : [...all, memberId]));
  };

  const save = async () => {
    if (!meeting || busy || edited.length === 0) return;
    setBusy(true);
    setProblem(null);
    setOutcome(null);
    const entries: RollCallEntry[] = edited.filter((memberId) => marks[memberId]).map((memberId) => ({
      memberId,
      state: marks[memberId].state,
      reason: marks[memberId].reason.trim() === '' ? null : marks[memberId].reason.trim(),
    }));
    const result = await repo.saveAttendance(meeting.meetingId, entries);
    setBusy(false);
    if (!result.ok) {
      if ('problem' in result) {
        const { code, params } = result.problem;
        // The function refuses with its own sentences for the rules it holds; the screen never repeats the server's
        // words, and an unknown code says only that the save did not go through.
        const key = `patrols.rollCall.problem.${code}`;
        setProblem(i18n.exists(key) ? t(key, params) : t('patrols.rollCall.problem.error'));
        return;
      }
      setProblem(t(result.messageKey));
      return;
    }
    // The write answers with what it wrote; the patrol is re-read so the next card reflects the server, not the screen.
    setOutcome({ written: result.written ?? entries.length, corrected: result.corrected ?? 0 });
    setEdited([]);
    // The marks stay as they were written; the effect above re-reads them from the server and is what the screen shows.
    await read();
  };

  if (load.kind === 'loading') return <p className="pt-state">{t('patrols.states.loading')}</p>;
  if (load.kind === 'not-leading') {
    return (
      <div className="pt-state pt-state--card">
        <h1>{t('patrols.rollCall.notLeading')}</h1>
        <Link className="pt-link" to="/member">
          <ArrowLeft size={13} aria-hidden="true" /> {t('patrols.rollCall.backHome')}
        </Link>
      </div>
    );
  }
  if (load.kind === 'failed') {
    return (
      <div className="pt-state pt-state--card">
        <h1>{t(load.messageKey)}</h1>
        <Link className="pt-link" to="/member">
          <ArrowLeft size={13} aria-hidden="true" /> {t('patrols.rollCall.backHome')}
        </Link>
      </div>
    );
  }

  const members = patrol?.members ?? [];
  /**
   * What the header counts: the meeting on screen, not the patrol.
   *
   * `meeting.myRecorded` / `myMembers` count across every meeting of the patrol, so a meeting with nothing recorded came
   * back with blank buttons above «المسجّل 1 من 1» — one view, two numbers, two sources (ASOS-04-026). The register below
   * draws `marks` for the selected meeting, so the header counts the same thing: the members of this patrol who have a
   * mark in this meeting.
   */
  const recordedHere = members.filter((member) => marks[member.memberId] !== undefined).length;

  return (
    <div className="pt-page">
      <header className="pt-head">
        <p className="pt-eyebrow">{t('patrols.rollCall.eyebrow')}</p>
        <h1 className="pt-title">{patrol?.patrol.nameAr}</h1>
        <p className="pt-sub">
          <span>{t('patrols.list.members', { count: members.length })}</span>
          {meeting && <span dir="ltr">{formatDateTime(meeting.startsAt, arabic ? 'ar' : 'en')}</span>}
        </p>
      </header>

      {meetings.length === 0 ? (
        <p className="pt-empty">{t('patrols.rollCall.noMeeting')}</p>
      ) : (
        <>
          {meetings.length > 1 && (
            <label className="pt-field pt-field--row">
              <span className="pt-field__label">{t('patrols.rollCall.meeting')}</span>
              <select
                className="pt-field__input"
                value={meetingId}
                onChange={(event) => {
                  setMeetingId(event.target.value);
                  setMarks({});
                  setOutcome(null);
                  setProblem(null);
                }}
              >
                {meetings.map((row) => (
                  <option key={row.meetingId} value={row.meetingId}>
                    {row.titleAr} — {formatDateTime(row.startsAt, arabic ? 'ar' : 'en')}
                  </option>
                ))}
              </select>
            </label>
          )}

          {problem && <p className="pt-problem">{problem}</p>}
          {outcome && (
            <p className="pt-notice">
              <Check size={14} aria-hidden="true" /> {t('patrols.rollCall.saved', { count: outcome.written })}
            </p>
          )}

          <ul className="pt-list">
            {members.map((member) => {
              const mark = marks[member.memberId];
              return (
                <li key={member.memberId} className="pt-row" data-leader={member.isLeader ? 'yes' : 'no'} data-state={mark?.state ?? 'none'}>
                  <div className="pt-row__body">
                    <span className="pt-row__name">{member.nameAr}</span>
                    <span className="pt-row__meta">
                      <span dir="ltr">{member.scoutCode}</span>
                    </span>
                  </div>
                  <div className="pt-roll" role="group" aria-label={t('patrols.rollCall.stateFor', { name: member.nameAr })}>
                    {STATES.map((state) => (
                      <button
                        key={state}
                        type="button"
                        className="pt-roll__btn"
                        aria-pressed={mark?.state === state}
                        disabled={busy}
                        onClick={() => setState(member.memberId, state)}
                      >
                        <RollMark state={state} />
                        {t(`patrols.rollCall.state.${state}`)}
                      </button>
                    ))}
                  </div>
                  {(mark?.state === 'absent' || mark?.state === 'excused' || mark?.state === 'late') && (
                    <input
                      className="pt-field__input pt-roll__reason"
                      value={mark.reason}
                      onChange={(event) => setReason(member.memberId, event.target.value)}
                      placeholder={t('patrols.rollCall.reasonPlaceholder')}
                      aria-label={t('patrols.rollCall.reasonFor', { name: member.nameAr })}
                      disabled={busy}
                    />
                  )}
                </li>
              );
            })}
          </ul>

          <div className="mt-savebar">
            <span className="mt-savebar__state">
              {edited.length > 0 ? t('patrols.rollCall.dirty', { count: edited.length }) : t('patrols.rollCall.unchanged')}
            </span>
            <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy || edited.length === 0}>
              {busy ? t('patrols.rollCall.saving') : t('patrols.rollCall.save')}
            </button>
          </div>
          {meeting && (
            <p className="pt-hint">
              {t('patrols.rollCall.recorded', { done: formatNumber(recordedHere), total: formatNumber(members.length) })}
            </p>
          )}
        </>
      )}

      <p className="pt-hint">
        <Link className="pt-link" to="/member">
          <ArrowLeft size={13} aria-hidden="true" /> {t('patrols.rollCall.backHome')}
        </Link>
      </p>
    </div>
  );
}
