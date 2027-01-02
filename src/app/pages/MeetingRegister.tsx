import { useCallback, useEffect, useMemo, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, ClipboardList, MapPin } from 'lucide-react';
import {
  ATTENDANCE_STATES,
  getAttendanceRepository,
  type AttendanceState,
  type MeetingRow,
  type RegisterRow,
  type UnitRef,
} from '../../core/attendance';
import {
  AttendanceQueue,
  IndexedDbQueueStore,
  MemoryQueueStore,
  type PendingRegister,
} from '../../core/attendance/queue';
import { formatDateTime, formatNumber } from '../../core/format';
import './meeting-register.css';

/**
 * The register: one meeting, every active member of its unit, one state each.
 *
 * Two things this screen refuses to do, both because a register is a record and not a form:
 *
 *  * it never says the register was saved until the server has answered with what it wrote. A request that fails
 *    keeps the edits on the screen and says so; a request that fails without an answer says the outcome is unknown
 *    rather than guessed, because a network that dropped may or may not have committed.
 *  * it sends only the rows whose state changed. `record_attendance` counts a row it rewrote as a correction, so
 *    resending the whole list would report twenty corrections for one edited member.
 */
type Edit = { state: AttendanceState; reason: string };

type MeetingsLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; units: UnitRef[]; meetings: MeetingRow[] };

type RegisterLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: RegisterRow[] };

type Outcome = { written: number | null; corrected: number | null };

/**
 * Where a register goes when the network does not answer.
 *
 * IndexedDB where the browser has it, memory where it does not (a refused private mode): a queue in memory still keeps
 * the work for the life of the screen, and the screen says it is waiting either way. It never says saved.
 */
function makeQueue(writer: ConstructorParameters<typeof AttendanceQueue>[1]): AttendanceQueue {
  const hasIndexedDb = typeof indexedDB !== 'undefined';
  return new AttendanceQueue(hasIndexedDb ? new IndexedDbQueueStore() : new MemoryQueueStore(), writer);
}

export function MeetingRegister() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getAttendanceRepository();
  const [params] = useSearchParams();
  const meetingId = params.get('meeting');

  const [load, setLoad] = useState<MeetingsLoad>({ kind: 'loading' });
  const [register, setRegister] = useState<RegisterLoad>({ kind: 'loading' });
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [queued, setQueued] = useState<PendingRegister[]>([]);
  const [syncing, setSyncing] = useState(false);

  const queue = useMemo(() => makeQueue(repo), [repo]);

  const refreshQueue = useCallback(
    async (id: string | null) => {
      const pending = id ? await guard(() => queue.pendingFor(id), () => setQueued([])) : [];
      if (pending === null) return;
      setQueued(pending);
    },
    [queue],
  );

  const readMeetings = useCallback(async () => {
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
    void readMeetings();
  }, [readMeetings]);

  const readRegister = useCallback(
    async (id: string) => {
      setRegister({ kind: 'loading' });
      const result = await guard(() => repo.register(id), () => setRegister({ kind: 'failed', messageKey: 'centre.states.error' }));
      if (!result) return;
      if (!result.ok) {
        setRegister({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setRegister({ kind: 'ready', rows: result.data });
      setEdits({});
    },
    [repo],
  );

  useEffect(() => {
    if (meetingId) void readRegister(meetingId);
  }, [meetingId, readRegister]);

  useEffect(() => {
    void refreshQueue(meetingId);
  }, [meetingId, refreshQueue]);

  // The browser says the network is back: try the queue once. The listener is removed with the screen, so a register
  // left behind by a navigation is not synced by a component that is no longer drawn.
  useEffect(() => {
    const onOnline = () => {
      void (async () => {
        const result = await queue.sync();
        await refreshQueue(meetingId);
        if (result.confirmed > 0 && meetingId) {
          const fresh = await repo.register(meetingId);
          if (fresh.ok) setRegister({ kind: 'ready', rows: fresh.data });
        }
      })();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [queue, meetingId, refreshQueue, repo]);

  const meeting = useMemo(
    () => (load.kind === 'ready' && meetingId ? load.meetings.find((row) => row.meetingId === meetingId) ?? null : null),
    [load, meetingId],
  );

  const rows = register.kind === 'ready' ? register.rows : [];
  const current = useCallback(
    (row: RegisterRow): { state: AttendanceState | null; reason: string } =>
      edits[row.memberId] ?? { state: row.state, reason: row.reason ?? '' },
    [edits],
  );

  const changed = useMemo(
    () => rows.filter((row) => current(row).state !== null && current(row).state !== row.state),
    [rows, current],
  );
  const recorded = rows.filter((row) => row.state !== null).length;
  const pending = rows.length - recorded;
  const canRecord = meeting?.canRecord === true;

  const setState = (row: RegisterRow, state: AttendanceState) => {
    const previous = current(row);
    setEdits((all) => ({ ...all, [row.memberId]: { state, reason: previous.reason } }));
    setOutcome(null);
    setProblem(null);
  };

  const setReason = (row: RegisterRow, reason: string) => {
    const previous = current(row);
    if (!previous.state) return;
    setEdits((all) => ({ ...all, [row.memberId]: { state: previous.state as AttendanceState, reason } }));
    setOutcome(null);
  };

  const markAllPresent = () => {
    const next = { ...edits };
    for (const row of rows) {
      if (current(row).state === null) next[row.memberId] = { state: 'present', reason: '' };
    }
    setEdits(next);
    setOutcome(null);
    setProblem(null);
  };

  const save = async () => {
    if (!meetingId || register.kind !== 'ready' || changed.length === 0) return;
    setBusy(true);
    setProblem(null);
    setOutcome(null);
    const entries = changed.map((row) => {
      const value = current(row);
      const reason = value.reason.trim();
      return { memberId: row.memberId, state: value.state as AttendanceState, reason: reason === '' ? null : reason };
    });
    const result = await repo.record(meetingId, entries);
    if (!result.ok) {
      // No answer at all is not a refusal: the request may or may not have been written. The register goes to the
      // device's queue with the time it was taken, and the screen says it is waiting — never that it is saved.
      if (result.reason === 'unknown') {
        await queue.enqueue(meetingId, entries);
        await refreshQueue(meetingId);
        setEdits({});
        setBusy(false);
        setProblem(null);
        setOutcome(null);
        return;
      }
      // A refusal is a refusal: nothing is cleared, and the person's work stays on the screen.
      setBusy(false);
      setProblem(t(`centre.register.errors.${result.reason ?? 'error'}`));
      return;
    }
    setOutcome({ written: result.written ?? null, corrected: result.corrected ?? null });
    const fresh = await repo.register(meetingId);
    setBusy(false);
    if (!fresh.ok) {
      setProblem(t('centre.register.errors.reloadFailed'));
      return;
    }
    setRegister({ kind: 'ready', rows: fresh.data });
    setEdits({});
    await refreshQueue(meetingId);
  };

  const syncNow = async () => {
    if (!meetingId) return;
    setSyncing(true);
    const result = await queue.sync();
    setSyncing(false);
    await refreshQueue(meetingId);
    if (result.confirmed > 0) {
      const fresh = await repo.register(meetingId);
      if (fresh.ok) {
        setRegister({ kind: 'ready', rows: fresh.data });
        setOutcome({ written: null, corrected: null });
      }
    }
  };

  if (load.kind === 'loading') return <SkeletonStack rows={3} label={t('centre.states.loading')} />;
  if (load.kind === 'failed') {
    return (
      <div className="rg-state rg-state--card">
        <h1>{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('centre.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  if (!meetingId || !meeting) {
    return (
      <div className="rg-page">
        <header className="rg-head">
          <p className="rg-eyebrow">{t('centre.eyebrow')}</p>
          <h1 className="rg-title">{t('centre.register.pickTitle')}</h1>
          <p className="rg-hint">{t('centre.register.pickHint')}</p>
        </header>
        <section className="rg-card">
          {load.meetings.length === 0 ? (
            <p className="rg-empty">{t('centre.register.noMeetings')}</p>
          ) : (
            <ul className="rg-pick">
              {load.meetings.map((row) => (
                <li key={row.meetingId} className="rg-pick__row">
                  <div className="rg-pick__when" dir="ltr">
                    {formatDateTime(row.startsAt, arabic ? 'ar' : 'en')}
                  </div>
                  <div className="rg-pick__body">
                    <span className="rg-pick__title">{row.titleAr}</span>
                    <span className="rg-pick__meta">
                      {row.unitNameAr}
                      {row.place ? (
                        <>
                          {' · '}
                          <MapPin size={12} aria-hidden="true" /> {row.place}
                        </>
                      ) : null}
                    </span>
                  </div>
                  <div className="rg-pick__counts">
                    <span className="rg-count">
                      <ClipboardList size={13} aria-hidden="true" />
                      {t('centre.recorded', {
                        done: formatNumber(row.recordedCount),
                        total: formatNumber(row.memberCount),
                      })}
                    </span>
                    {!row.canRecord && <span className="rg-chip rg-chip--muted">{t('centre.notOpen')}</span>}
                  </div>
                  <Link className="as-btn as-btn--sm" to={`/leader/attendance?meeting=${row.meetingId}`}>
                    {t('centre.register.open')}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <p className="rg-hint">
          <Link className="rg-link" to="/leader">
            {t('centre.register.backToCentre')}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="rg-page">
      <header className="rg-head">
        <p className="rg-eyebrow">{t('centre.register.eyebrow')}</p>
        <h1 className="rg-title">{meeting.titleAr}</h1>
        <p className="rg-sub">
          <span>{meeting.unitNameAr}</span>
          {/* Whose register this is: the patrol when the meeting is for one, the whole unit otherwise (0396). The counter
              below used to call every register «الوحدة» while a patrol meeting listed the whole unit. */}
          <span>{meeting.subunitNameAr
            ? t('centre.register.audiencePatrol', { name: meeting.subunitNameAr })
            : t('centre.register.audienceUnit')}</span>
          <span dir="ltr">{formatDateTime(meeting.startsAt, arabic ? 'ar' : 'en')}</span>
          {meeting.place ? <span>{meeting.place}</span> : null}
        </p>
      </header>

      {/* A cancelled meeting keeps its register as a record: it is read, with the reason, and never written again. */}
      {meeting.cancelledAt ? (
        <p className="rg-problem rg-cancelled">
          <span className="rg-cancelled__title">{t('centre.register.cancelled.title')}</span>
          {meeting.cancelReason ? <span>{meeting.cancelReason}</span> : null}
        </p>
      ) : null}

      {problem && <p className="rg-problem">{problem}</p>}
      {outcome && (
        <p className="rg-saved">
          <Check size={14} aria-hidden="true" />
          <span>{t('centre.register.savedOnServer')}</span>
          {outcome.written !== null && (
            <span className="rg-saved__count">{t('centre.register.writtenCount', { count: outcome.written })}</span>
          )}
          {outcome.corrected !== null && (
            <span className="rg-saved__count">{t('centre.register.correctedCount', { count: outcome.corrected })}</span>
          )}
        </p>
      )}

      {queued.length > 0 && (
        <div className="rg-pending" role="status">
          <div className="rg-pending__head">
            <span className="rg-pending__title">{t('centre.register.queue.title')}</span>
            <span className="rg-pending__count" dir="ltr">{formatNumber(queued.length)}</span>
          </div>
          <p className="rg-pending__body">{t('centre.register.queue.body')}</p>
          <button type="button" className="as-btn as-btn--sm" onClick={() => void syncNow()} disabled={syncing}>
            {syncing ? t('centre.register.queue.syncing') : t('centre.register.queue.retry')}
          </button>
        </div>
      )}

      <section className="rg-card" aria-label={t('centre.register.meetingLabel')}>
        <div className="rg-bar">
          <span className="rg-count rg-count--strong">{t('centre.register.memberCount', { count: rows.length })}</span>
          <span className="rg-count">{t('centre.register.recordedCount', { count: recorded })}</span>
          <span className="rg-count">{t('centre.register.pendingCount', { count: pending })}</span>
        </div>
        <div className="rg-progress" role="img" aria-label={t('centre.register.progressLabel', { done: recorded, total: rows.length })}>
          <span className="rg-progress__fill" style={{ width: rows.length === 0 ? '0%' : `${Math.round((recorded / rows.length) * 100)}%` }} />
        </div>
        {!canRecord && <p className="rg-note">{t('centre.register.notOpen')}</p>}
        {/* The line states what is pending. With nothing pending there is nothing to state: the progress bar and the
            recorded count above already carry it, and a sentence there used to tell the reader to press a state to
            begin — advice, and false after a save that had written every row. */}
        {canRecord && changed.length > 0 && (
          <p className="rg-note rg-note--state">{t('centre.register.dirtyCount', { count: changed.length })}</p>
        )}

        {register.kind === 'loading' && <SkeletonStack rows={4} label={t('centre.states.loading')} />}
        {register.kind === 'failed' && <p className="rg-empty">{t(register.messageKey)}</p>}
        {register.kind === 'ready' && rows.length === 0 && <p className="rg-empty">{t('centre.register.emptyRegister')}</p>}

        {register.kind === 'ready' && rows.length > 0 && (
          <ul className="rg-list">
            {rows.map((row) => {
              const value = current(row);
              // A reason belongs to a member who was not there. «حاضر» has nothing to explain, and a box under it
              // makes a finished row look unfinished.
              const showReason = value.state === 'absent' || value.state === 'excused' || value.state === 'late';
              return (
                <li key={row.memberId} className="rg-row" data-state={value.state ?? 'none'}>
                  <div className="rg-row__who">
                    <span className="rg-row__name">{row.name}</span>
                    <span className="rg-row__code" dir="ltr">
                      {row.scoutCode}
                    </span>
                    {row.corrected && (
                      <span className="rg-chip">
                        {row.correctedBy
                          ? t('centre.register.correctedBy', { name: row.correctedBy })
                          : t('centre.register.correctedChip')}
                      </span>
                    )}
                    {row.ratePercent !== null && (
                      <span className="rg-chip rg-chip--rate">
                        {t('centre.register.rate', { percent: formatNumber(row.ratePercent), count: row.meetingsCount ?? 0 })}
                      </span>
                    )}
                  </div>
                  <div className="rg-seg" role="group" aria-label={t('centre.register.stateFor', { name: row.name })}>
                    {ATTENDANCE_STATES.map((state) => (
                      <button
                        key={state}
                        type="button"
                        className="rg-seg__btn"
                        aria-pressed={value.state === state}
                        disabled={!canRecord || busy}
                        onClick={() => setState(row, state)}
                      >
                        {t(`centre.register.state.${state}`)}
                      </button>
                    ))}
                  </div>
                  {showReason && (
                    <input
                      className="rg-reason"
                      value={value.reason}
                      onChange={(event) => setReason(row, event.target.value)}
                      placeholder={t('centre.register.reasonPlaceholder')}
                      aria-label={t('centre.register.reasonFor', { name: row.name })}
                      disabled={!canRecord || busy}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* The bar holds the two things a person acts with, and nothing else: on a phone the sentence explaining the
          register's state pushed the save button off the bar, and a register that cannot be saved from a phone is not a
          register. The sentence lives above the register. */}
      <div className="rg-savebar">
        {canRecord && rows.length > 0 && (
          <button type="button" className="as-btn as-btn--sm rg-savebar__all" onClick={markAllPresent} disabled={busy}>
            {t('centre.register.markAllPresent')}
          </button>
        )}
        <button
          type="button"
          className="as-btn as-btn--primary rg-savebar__save"
          onClick={() => void save()}
          disabled={busy || !canRecord || changed.length === 0}
        >
          {busy ? t('centre.register.saving') : t('centre.register.save')}
        </button>
      </div>

      <p className="rg-hint">
        <Link className="rg-link" to="/leader">
          <ArrowRight size={13} aria-hidden="true" /> {t('centre.register.backToCentre')}
        </Link>
      </p>
    </div>
  );
}
