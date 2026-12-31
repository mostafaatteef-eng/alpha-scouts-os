import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { getMeetingsRepository, type MeetingReportData } from '../../core/meetings';
import { formatDate } from '../../core/format';
import './meetings.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: MeetingReportData };

type Draft = { executed: boolean; reason: string };

/**
 * تقرير ما بعد الاجتماع — what actually happened, which is what the leadership indicators read.
 *
 * The implementation percentage is computed from the rows the database returned (`executed / planned`), never typed by
 * hand: a percentage somebody can type is a percentage that can be wrong on purpose. A part that was not executed asks
 * for a reason before the report can be saved, because "not done" with no reason is an answer nobody can act on.
 */
export function MeetingReport() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { meetingId = '' } = useParams();
  const repo = getMeetingsRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [held, setHeld] = useState(true);
  const [reasons, setReasons] = useState('');
  const [obstacles, setObstacles] = useState('');
  const [support, setSupport] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await repo.readReport(meetingId);
      if (!alive) return;
      if (!result.ok) {
        setState({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setState({ kind: 'ready', data: result.data });
      const next: Record<string, Draft> = {};
      for (const part of result.data.parts) {
        next[part.id] = { executed: part.executed === true, reason: part.reason ?? '' };
      }
      setDraft(next);
      setHeld(result.data.report?.held ?? true);
      setReasons(result.data.report?.reasons_ar ?? '');
      setObstacles(result.data.report?.obstacles_ar ?? '');
      setSupport(result.data.report?.support_ar ?? '');
      setNotes(result.data.report?.notes_ar ?? '');
    })();
    return () => {
      alive = false;
    };
  }, [repo, meetingId]);

  const executedCount = useMemo(
    () => Object.values(draft).filter((item) => item.executed).length,
    [draft],
  );

  const save = async () => {
    if (state.kind !== 'ready' || busy) return;
    const missing = state.data.parts.find((part) => {
      const item = draft[part.id];
      return item && !item.executed && item.reason.trim() === '';
    });
    if (missing) {
      setProblem(t('meetings.report.errors.missingReason', { topic: missing.topicAr }));
      return;
    }
    setProblem('');
    setBusy(true);
    setSaved(false);
    const result = await repo.saveReport(meetingId, {
      held,
      reasons,
      obstacles,
      support,
      notes,
      parts: state.data.parts.map((part) => ({
        agendaItemId: part.id,
        executed: draft[part.id]?.executed ?? false,
        reason: draft[part.id]?.reason ?? '',
      })),
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.messageKey));
      return;
    }
    setSaved(true);
    const again = await repo.readReport(meetingId);
    if (again.ok) setState({ kind: 'ready', data: again.data });
  };

  if (state.kind === 'loading') return <p className="mt-state">{t('meetings.states.loading')}</p>;
  if (state.kind === 'failed') {
    return (
      <section className="mt-state mt-state--card">
        <h1>{t(state.messageKey)}</h1>
        <Link className="as-btn" to="/admin/meetings">{t('meetings.report.back')}</Link>
      </section>
    );
  }

  const { data } = state;
  const planned = data.planned;
  const percentage = planned === 0 ? 0 : Math.round((executedCount / planned) * 100);

  return (
    <div className="mt-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="mt-head">
        <div>
          <p className="mt-eyebrow">{t('meetings.report.eyebrow')}</p>
          <h1>{data.meeting.title_ar}</h1>
          <p>{formatDate(data.meeting.starts_at, arabic ? 'ar' : 'en')}{data.meeting.place ? ` · ${data.meeting.place}` : ''}</p>
        </div>
        <Link className="as-btn" to={`/admin/meetings/${meetingId}`}>{t('meetings.report.backToMeeting')}</Link>
      </header>

      <section className="mt-card">
        <header><ClipboardCheck size={17} /><h2>{t('meetings.report.summary')}</h2></header>
        <div className="mt-numbers">
          <div><span>{t('meetings.report.implementation')}</span><strong>{percentage}%</strong></div>
          <div><span>{t('meetings.report.planned')}</span><strong>{planned}</strong></div>
          <div><span>{t('meetings.report.executed')}</span><strong>{executedCount}</strong></div>
          <div><span>{t('meetings.report.attendance')}</span><strong>{data.attendance.present} / {data.attendance.recorded}</strong></div>
        </div>
      </section>

      <section className="mt-card">
        <header><h2>{t('meetings.report.heldQuestion')}</h2></header>
        <div className="mt-toggle">
          <button type="button" className={`as-btn${held ? ' as-btn--primary' : ''}`} onClick={() => setHeld(true)}>{t('meetings.report.heldYes')}</button>
          <button type="button" className={`as-btn${held ? '' : ' as-btn--primary'}`} onClick={() => setHeld(false)}>{t('meetings.report.heldNo')}</button>
        </div>
      </section>

      <section className="mt-card">
        <header><h2>{t('meetings.report.parts')}</h2></header>
        {data.parts.length === 0 ? (
          <p className="mt-empty">{t('meetings.report.noParts')}</p>
        ) : (
          <ul className="mt-parts">
            {data.parts.map((part) => {
              const item = draft[part.id] ?? { executed: false, reason: '' };
              return (
                <li key={part.id} className="mt-part">
                  <div className="mt-part__head">
                    <label className="mt-part__check">
                      <input
                        type="checkbox"
                        checked={item.executed}
                        onChange={(e) => setDraft({ ...draft, [part.id]: { ...item, executed: e.target.checked } })}
                      />
                      <span>{part.topicAr}</span>
                    </label>
                    <span className="mt-part__meta">
                      {part.durationMinutes} {t('meetings.report.minutes')}{part.responsible ? ` · ${part.responsible}` : ''}
                    </span>
                  </div>
                  {!item.executed ? (
                    <label className="mt-part__reason">
                      <span>{t('meetings.report.reason')}</span>
                      <input
                        className="as-input"
                        value={item.reason}
                        onChange={(e) => setDraft({ ...draft, [part.id]: { ...item, reason: e.target.value } })}
                        maxLength={300}
                      />
                    </label>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-card">
        <header><h2>{t('meetings.report.why')}</h2></header>
        <label className="mt-field"><span>{t('meetings.report.reasons')}</span>
          <textarea className="as-input" rows={3} value={reasons} onChange={(e) => setReasons(e.target.value)} maxLength={1000} />
        </label>
        <label className="mt-field"><span>{t('meetings.report.obstacles')}</span>
          <textarea className="as-input" rows={3} value={obstacles} onChange={(e) => setObstacles(e.target.value)} maxLength={1000} />
        </label>
        <label className="mt-field"><span>{t('meetings.report.support')}</span>
          <textarea className="as-input" rows={3} value={support} onChange={(e) => setSupport(e.target.value)} maxLength={1000} />
        </label>
        <label className="mt-field"><span>{t('meetings.report.notes')}</span>
          <textarea className="as-input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </label>
      </section>

      {problem ? <p className="as-error-text" role="alert">{problem}</p> : null}
      {saved ? <p className="mt-saved" role="status">{t('meetings.report.saved')}</p> : null}

      <div className="mt-actions">
        <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy}>
          {busy ? t('meetings.report.saving') : t('meetings.report.save')}
        </button>
      </div>
    </div>
  );
}
