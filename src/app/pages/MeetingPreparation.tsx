import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUp, ArrowDown, Check, Clock, Plus, Trash2 } from 'lucide-react';
import {
  getMeetingsRepository,
  type MeetingDossierData,
  type MeetingPeople,
  type PreparationInput,
} from '../../core/meetings';
import { formatDateTime, formatNumber } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './meetings.css';
import { AttendanceTrend, type TrendPoint } from '../components/Marks';

/**
 * The preparation sheet: the parts of a meeting, their lengths, their tools, and who runs each one.
 *
 * What this screen refuses to do:
 *
 *  * it never decides the timeline. The times each part runs at are the database's answer (`meeting_dossier` derives
 *    them from the meeting's start and the lengths before each part), so moving the meeting moves the sheet — the
 *    screen shows the minutes it is about to save and nothing it computed itself.
 *  * it never writes the refusal. A part with no topic comes back as a code with its position, and the sentence comes
 *    from the locale, so a rule and its wording each live in one place.
 *  * it does not clear what the person wrote when the server refuses it. The work stays on the screen until it is
 *    saved, which is the only thing that makes a refusal useful.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; data: MeetingDossierData };

type Person = { id: string; nameAr: string; kind: 'leader' | 'scout'; code?: string };

interface PartDraft {
  /** `leader:<profile id>`, `scout:<member id>`, or empty for a part nobody was named on. */
  responsible: string;
  duration: string;
  topic: string;
  tools: string;
}

const emptyPart = (): PartDraft => ({ responsible: '', duration: '15', topic: '', tools: '' });

const responsibleOf = (value: string): { profile: string | null; member: string | null } => {
  if (value.startsWith('leader:')) return { profile: value.slice('leader:'.length), member: null };
  if (value.startsWith('scout:')) return { profile: null, member: value.slice('scout:'.length) };
  return { profile: null, member: null };
};

const draftFromDossier = (data: MeetingDossierData): PartDraft[] =>
  data.agenda.map((part) => ({
    responsible: part.responsibleProfileId
      ? `leader:${part.responsibleProfileId}`
      : part.responsibleMemberId
        ? `scout:${part.responsibleMemberId}`
        : '',
    duration: String(part.durationMinutes),
    topic: part.topicAr,
    tools: part.toolsAr ?? '',
  }));

export function MeetingPreparation({ previewMeetingId }: { previewMeetingId?: string } = {}) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const base = useAreaBase();
  const { meetingId: routeMeetingId } = useParams();
  // The development preview has no route parameter: it draws this screen over a fixed meeting.
  const meetingId = previewMeetingId ?? routeMeetingId ?? '';
  const repo = getMeetingsRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  /** The last meetings of the same unit, so the preparation can see the attendance it is building on. */
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [people, setPeople] = useState<MeetingPeople>({ leaders: [], scouts: [] });
  const [notes, setNotes] = useState('');
  const [parts, setParts] = useState<PartDraft[]>([emptyPart()]);
  const [initial, setInitial] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ parts: number } | null>(null);

  const apply = useCallback((data: MeetingDossierData) => {
    const drafts = draftFromDossier(data);
    // A meeting with no sheet still gets one empty part to type into, and the "nothing has changed" comparison starts
    // from that same part — otherwise a sheet nobody touched would look edited and the save button would be on.
    const shown = drafts.length > 0 ? drafts : [emptyPart()];
    const notes = data.meeting.preparationNotes ?? '';
    setNotes(notes);
    setParts(shown);
    setInitial(JSON.stringify({ notes, parts: shown }));
  }, []);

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
    apply(result.data);
  }, [repo, meetingId, apply]);

  useEffect(() => {
    void read();
  }, [read]);

  // The people a part can be given to. A failed call leaves both lists empty and the select saying so, rather than
  // hiding the whole sheet: the parts, the lengths and the topics are still worth writing without a name on them.
  useEffect(() => {
    if (load.kind !== 'ready') return;
    let alive = true;
    void repo.people(load.data.meeting.unitId).then((result) => {
      if (alive && result.ok) setPeople(result.data);
    });
    return () => {
      alive = false;
    };
  }, [repo, load]);

  const current = useMemo(() => JSON.stringify({ notes, parts }), [notes, parts]);
  const dirty = load.kind === 'ready' && current !== initial;

  const minutes = parts.reduce((total, part) => {
    const value = Number(part.duration);
    return total + (Number.isFinite(value) && value > 0 ? value : 0);
  }, 0);

  const windowMinutes =
    load.kind === 'ready' && load.data.meeting.endsAt
      ? Math.max(
          0,
          Math.round(
            (new Date(load.data.meeting.endsAt).getTime() - new Date(load.data.meeting.startsAt).getTime()) / 60000,
          ),
        )
      : null;

  const update = (index: number, patch: Partial<PartDraft>) => {
    setParts((rows) => rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
    setSaved(null);
    setProblem(null);
  };

  const move = (index: number, direction: -1 | 1) => {
    setParts((rows) => {
      const next = [...rows];
      const target = index + direction;
      if (target < 0 || target >= next.length) return rows;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setSaved(null);
    setProblem(null);
  };

  const save = async () => {
    if (busy || load.kind !== 'ready') return;
    setBusy(true);
    setProblem(null);
    setSaved(null);
    const input: PreparationInput = {
      notes,
      items: parts
        // A row nobody touched is not a part: it is the empty line the screen starts with. A row somebody typed into
        // and left without a topic is sent, so the database refuses it by position and the screen says which line —
        // dropping it here would silently lose what the person wrote.
        .filter((part) => part.topic.trim() !== '' || part.tools.trim() !== '' || part.responsible !== '')
        .map((part) => {
          const owner = responsibleOf(part.responsible);
          return {
            topicAr: part.topic.trim(),
            durationMinutes: Number(part.duration) > 0 ? Math.round(Number(part.duration)) : 15,
            toolsAr: part.tools.trim() === '' ? null : part.tools.trim(),
            responsibleProfileId: owner.profile,
            responsibleMemberId: owner.member,
          };
        }),
    };
  useEffect(() => {
    if (load.kind !== 'ready') return;
    let alive = true;
    void repo.meetings(load.data.meeting.unitId).then((result) => {
      if (!alive || !result.ok) return;
      const now = Date.now();
      const past = result.data
        .filter((row) => new Date(row.startsAt).getTime() < now && row.memberCount > 0 && row.recordedCount > 0)
        .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime())
        .slice(0, 6)
        .reverse()
        .map((row) => ({
          label: new Intl.DateTimeFormat(arabic ? 'ar-EG' : 'en-GB', { day: '2-digit', month: '2-digit' }).format(new Date(row.startsAt)),
          done: row.recordedCount,
          total: row.memberCount,
        }));
      if (past.length > 1) setTrend(past);
    });
    return () => { alive = false; };
  }, [load, repo, arabic]);

    const result = await repo.savePreparation(meetingId, input);
    setBusy(false);
    if (!result.ok) {
      if ('problem' in result) {
        const code = result.problem.code;
        const params: Record<string, string> = { ...result.problem.params };
        setProblem(
          code.startsWith('preparation_') || code === 'meeting_not_found'
            ? t(`meetings.prepare.problem.${code}`, params)
            : t('meetings.prepare.problem.error'),
        );
        return;
      }
      setProblem(t(result.messageKey));
      return;
    }
    setSaved({ parts: result.parts });
    const fresh = await repo.dossier(meetingId);
    if (fresh.ok) {
      setLoad({ kind: 'ready', data: fresh.data });
      apply(fresh.data);
    }
  };

  if (load.kind === 'loading') return <p className="mt-state">{t('meetings.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="mt-state mt-state--card">
        <h1>{t(load.messageKey)}</h1>
        <Link className="mt-link" to={`${base}/meetings`}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('meetings.dossier.back')}
        </Link>
      </div>
    );
  }

  const { meeting, canPrepare } = load.data;

  if (!canPrepare) {
    return (
      <div className="mt-state mt-state--card">
        <h1>{t('meetings.prepare.forbiddenTitle')}</h1>
        <p className="mt-hint">{t('meetings.prepare.forbiddenHint')}</p>
        <Link className="mt-link" to={`${base}/meetings/${meeting.id}`}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('meetings.dossier.back')}
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-page">
      <header className="mt-head">
        <p className="mt-eyebrow">{t('meetings.prepare.eyebrow')}</p>
        <h1 className="mt-title">{meeting.titleAr}</h1>
        <p className="mt-sub">
          <span>{meeting.unitNameAr}</span>
          <span>{meeting.subunitNameAr ?? t('meetings.list.wholeUnit')}</span>
          <span dir="ltr">{formatDateTime(meeting.startsAt, arabic ? 'ar' : 'en')}</span>
        </p>
        <p className="mt-hint">{t('meetings.prepare.hint')}</p>
      </header>

      {problem && <p className="mt-problem">{problem}</p>}
      {saved && (
        <p className="mt-notice">
          <Check size={14} aria-hidden="true" />
          {t('meetings.prepare.saved')} <span className="mt-notice__count">{t('meetings.prepare.savedParts', { count: saved.parts })}</span>
        </p>
      )}

      {trend.length > 1 && (
        <section className="mt-card" aria-label={t('meetings.prepare.trendLabel')}>
          <div className="mt-card__head">
            <h2 className="mt-card__title">{t('meetings.prepare.trendTitle')}</h2>
          </div>
          <div className="mt-trend">
            <AttendanceTrend points={trend} label={t('meetings.prepare.trendLabel')} />
            <p className="mt-hint">{t('meetings.prepare.trendHint')}</p>
          </div>
        </section>
      )}

      <section className="mt-card">
        <label className="mt-field mt-field--wide">
          <span className="mt-field__label">{t('meetings.prepare.notesLabel')}</span>
          <textarea
            className="mt-field__input mt-field__input--area"
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
              setSaved(null);
              setProblem(null);
            }}
            placeholder={t('meetings.prepare.notesPlaceholder')}
            rows={3}
          />
        </label>
      </section>

      <section className="mt-card" aria-label={t('meetings.prepare.partsLabel')}>
        <div className="mt-card__head">
          <h2 className="mt-card__title">{t('meetings.prepare.partsLabel')}</h2>
          <span className="mt-chip" data-tone={windowMinutes !== null && minutes > windowMinutes ? 'warn' : 'muted'}>
            <Clock size={12} aria-hidden="true" />
            {t('meetings.dossier.preparedLabel')} {t('meetings.count.minutes', { count: minutes })}
            {windowMinutes !== null && (
              <>
                {' · '}
                {t('meetings.dossier.windowLabel')} {t('meetings.count.minutes', { count: windowMinutes })}
              </>
            )}
          </span>
        </div>

        <ul className="mt-parts">
          {parts.map((part, index) => (
            <li key={index} className="mt-partrow">
              <div className="mt-partrow__head">
                <span className="mt-partrow__index">{t('meetings.prepare.part', { number: formatNumber(index + 1) })}</span>
                <div className="mt-partrow__tools">
                  <button
                    type="button"
                    className="mt-iconbtn"
                    onClick={() => move(index, -1)}
                    disabled={index === 0 || busy}
                    aria-label={t('meetings.prepare.moveUp')}
                  >
                    <ArrowUp size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="mt-iconbtn"
                    onClick={() => move(index, 1)}
                    disabled={index === parts.length - 1 || busy}
                    aria-label={t('meetings.prepare.moveDown')}
                  >
                    <ArrowDown size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="mt-iconbtn mt-iconbtn--danger"
                    onClick={() => {
                      setParts((rows) => rows.filter((_, position) => position !== index));
                      setSaved(null);
                      setProblem(null);
                    }}
                    disabled={parts.length === 1 || busy}
                    aria-label={t('meetings.prepare.removePart')}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-partrow__grid">
                <label className="mt-field">
                  <span className="mt-field__label">{t('meetings.prepare.topic')}</span>
                  <input
                    className="mt-field__input"
                    value={part.topic}
                    onChange={(event) => update(index, { topic: event.target.value })}
                    placeholder={t('meetings.prepare.topicPlaceholder')}
                    disabled={busy}
                  />
                </label>
                <label className="mt-field mt-field--narrow">
                  <span className="mt-field__label">{t('meetings.prepare.duration')}</span>
                  <input
                    className="mt-field__input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={600}
                    value={part.duration}
                    onChange={(event) => update(index, { duration: event.target.value })}
                    disabled={busy}
                  />
                </label>
                <label className="mt-field">
                  <span className="mt-field__label">{t('meetings.prepare.toolsLabel')}</span>
                  <input
                    className="mt-field__input"
                    value={part.tools}
                    onChange={(event) => update(index, { tools: event.target.value })}
                    placeholder={t('meetings.prepare.toolsPlaceholder')}
                    disabled={busy}
                  />
                </label>
                <label className="mt-field">
                  <span className="mt-field__label">{t('meetings.prepare.responsibleLabel')}</span>
                  <select
                    className="mt-field__input"
                    value={part.responsible}
                    onChange={(event) => update(index, { responsible: event.target.value })}
                    disabled={busy}
                  >
                    <option value="">{t('meetings.prepare.responsibleNone')}</option>
                    {people.leaders.length > 0 && (
                      <optgroup label={t('meetings.prepare.leaders')}>
                        {people.leaders.map((person: Person) => (
                          <option key={person.id} value={`leader:${person.id}`}>
                            {person.nameAr}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {people.scouts.length > 0 && (
                      <optgroup label={t('meetings.prepare.scouts')}>
                        {people.scouts.map((person: Person) => (
                          <option key={person.id} value={`scout:${person.id}`}>
                            {person.nameAr}
                            {person.code ? ` — ${person.code}` : ''}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-actions">
          <button
            type="button"
            className="as-btn as-btn--sm"
            onClick={() => {
              setParts((rows) => [...rows, emptyPart()]);
              setSaved(null);
              setProblem(null);
            }}
            disabled={busy || parts.length >= 40}
          >
            <Plus size={14} aria-hidden="true" /> {t('meetings.prepare.addPart')}
          </button>
          <span className="mt-hint">{t('meetings.prepare.limitHint')}</span>
        </div>
      </section>

      <div className="mt-savebar">
        <span className="mt-savebar__state">{dirty ? t('meetings.prepare.unsaved') : t('meetings.prepare.unchanged')}</span>
        <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy || !dirty}>
          {busy ? t('meetings.prepare.saving') : t('meetings.prepare.save')}
        </button>
      </div>

      <p className="mt-hint">
        <Link className="mt-link" to={`${base}/meetings/${meeting.id}`}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('meetings.dossier.back')}
        </Link>
      </p>
    </div>
  );
}
