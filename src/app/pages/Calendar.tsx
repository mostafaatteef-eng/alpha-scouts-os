import { useCallback, useEffect, useMemo, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, MapPin, Plus, X } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  EMPTY_INPUT,
  getCalendarRepository,
  type CalendarEntry,
  type CalendarInput,
  type CalendarKindOption,
  type CalendarPerson,
  type CalendarConflict,
  type CalendarProblem,
  type CalendarSettings,
  type CalendarUnit,
  type ConflictKind,
} from '../../core/calendar';
import {
  addDays,
  cairoClock,
  cairoDay,
  cairoWallToUtc,
  dayBoundsUtc,
  formatCairoDay,
  monthBoundsUtc,
  monthGrid,
  monthOf,
  shiftMonth,
  startOfWeek,
  utcToCairoWall,
  weekBoundsUtc,
  weekDays,
  weekdayName,
} from '../../core/calendar/week';
import { formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './calendar.css';

/**
 * The calendar: the organisation's moments in one place, with the clash shown before anything is written.
 *
 * Three things this screen does not do:
 *
 *  * it does not decide which day a moment belongs to. `cairoDay` does, from the tz database — a meeting at 22:30 UTC
 *    is 00:30 tomorrow in Cairo, and a grid built on UTC dates would draw it on the wrong row.
 *  * it does not decide where a week starts. `calendar_settings` answers, and the default is Saturday.
 *  * it does not save over a conflict. It asks `calendar_conflicts` first and, when the answer is not empty, shows the
 *    clashes and leaves the form alone. `calendar_save` asks the same question and refuses with a code, so the screen
 *    and the server cannot disagree about whether something is double-booked.
 */
type View = 'month' | 'week' | 'day';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; settings: CalendarSettings; units: CalendarUnit[]; people: CalendarPerson[]; kinds: CalendarKindOption[] };

type EntriesLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: CalendarEntry[] };

export function Calendar() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getCalendarRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [entries, setEntries] = useState<EntriesLoad>({ kind: 'loading' });
  const [view, setView] = useState<View>('month');
  const [anchor, setAnchor] = useState(() => cairoDay(new Date().toISOString()));
  const [unitId, setUnitId] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [input, setInput] = useState<CalendarInput>(EMPTY_INPUT);
  const [conflicts, setConflicts] = useState<CalendarConflict[]>([]);
  const [problem, setProblem] = useState<CalendarProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Calling an entry off asks once, in the screen's own words and its own box. A browser prompt wears the browser's
  // chrome, sits outside the page's direction and style, and cannot be read on a phone.
  const [cancelTarget, setCancelTarget] = useState<CalendarEntry | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelProblem, setCancelProblem] = useState<CalendarProblem | null>(null);

  const settings = load.kind === 'ready' ? load.settings : DEFAULT_SETTINGS;
  const kinds = load.kind === 'ready' ? load.kinds : [];
  const activeKinds = useMemo(() => kinds.filter((option) => option.isActive), [kinds]);
  /** A kind's name comes from its row, so a kind added by an administrator is named without a deployment. */
  const kindLabel = useCallback(
    (code: string) => {
      const option = kinds.find((row) => row.code === code);
      if (!option) return code;
      return arabic ? option.nameAr : option.nameEn ?? option.nameAr;
    },
    [kinds, arabic],
  );
  const weekStart = settings.weekStart;

  const readAll = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'calendar.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const answers = await guard(() => Promise.all([repo.settings(), repo.units(), repo.people(), repo.kinds()]), () => setLoad({ kind: 'failed', messageKey: 'calendar.states.unknown', reason: 'error' }));
    if (!answers) return;
    const [config, units, people, kinds] = answers;
    if (!config.ok) {
      setLoad({ kind: 'failed', messageKey: config.messageKey, reason: config.reason });
      return;
    }
    setLoad({
      kind: 'ready',
      settings: config.data,
      units: units.ok ? units.data : [],
      people: people.ok ? people.data : [],
      kinds: kinds.ok ? kinds.data : [],
    });
  }, [repo]);

  useEffect(() => {
    void readAll();
  }, [readAll]);

  const span = useMemo(() => {
    if (view === 'day') return dayBoundsUtc(anchor);
    if (view === 'week') return weekBoundsUtc(anchor, weekStart);
    return monthBoundsUtc(anchor, weekStart);
  }, [view, anchor, weekStart]);

  const readEntries = useCallback(async () => {
    setEntries({ kind: 'loading' });
    const result = await guard(() => repo.range(span.from, span.to, unitId === '' ? null : unitId, false), () => setEntries({ kind: 'failed', messageKey: 'calendar.states.unknown' }));
    if (!result) return;
    if (!result.ok) {
      setEntries({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setEntries({ kind: 'ready', rows: result.data });
  }, [repo, span.from, span.to, unitId]);

  useEffect(() => {
    if (load.kind !== 'ready') return;
    void readEntries();
  }, [load.kind, readEntries]);

  const rows = entries.kind === 'ready' ? entries.rows : [];
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    for (const row of rows) {
      const day = cairoDay(row.startsAt);
      map.set(day, [...(map.get(day) ?? []), row]);
    }
    return map;
  }, [rows]);

  const problemSentence = (given: CalendarProblem) => {
    const params: Record<string, string> = { ...given.params };
    if (params.kind) params.kind = kindLabel(params.kind);
    if (params.source && ['manual', 'meeting', 'activity'].includes(params.source)) params.source = t(`calendar.source.${params.source}`);
    if (params.kinds) {
      params.kinds = params.kinds
        .split(',')
        .filter(Boolean)
        .map((kind) => t(`calendar.conflictKind.${kind}`))
        .join('، ');
    }
    // `count` decides the plural form, and i18next only applies the Arabic rules to a number.
    const options: Record<string, unknown> = { ...params };
    if (params.count !== undefined) options.count = Number(params.count);
    return t(`calendar.problem.${given.code}`, options);
  };

  const openForm = (entry?: CalendarEntry) => {
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
    setConflicts([]);
    if (entry) {
      setEditingId(entry.id);
      setInput({
        kind: entry.kind,
        titleAr: entry.titleAr,
        titleEn: entry.titleEn ?? '',
        startsAt: utcToCairoWall(entry.startsAt),
        endsAt: entry.endsAt ? utcToCairoWall(entry.endsAt) : '',
        unitId: entry.unitId ?? '',
        leaderId: entry.leaderId ?? '',
        place: entry.place ?? '',
        notes: entry.notes ?? '',
      });
      return;
    }
    setEditingId(null);
    const start = `${anchor}T09:00`;
    setInput({
      ...EMPTY_INPUT,
      kind: activeKinds[0]?.code ?? 'event',
      startsAt: start,
      endsAt: `${anchor}T10:00`,
      unitId,
    });
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setInput(EMPTY_INPUT);
    setConflicts([]);
    setProblem(null);
  };

  /** The input as the server reads it: Cairo wall clocks become UTC instants, empty strings become nulls. */
  const toServerInput = (): CalendarInput => ({
    ...input,
    startsAt: input.startsAt === '' ? '' : cairoWallToUtc(input.startsAt),
    endsAt: input.endsAt === '' ? '' : cairoWallToUtc(input.endsAt),
  });

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const payload = toServerInput();

    // Asked before anything is written: a clash is shown while the form is still the person's to change.
    const preview = await repo.conflicts(payload, editingId);
    if (!preview.ok) {
      setBusy(false);
      setProblem({ code: preview.reason === 'forbidden' ? 'forbidden' : 'error', params: {} });
      return;
    }
    if (preview.data.length > 0) {
      setBusy(false);
      setConflicts(preview.data);
      return;
    }

    const result = await repo.save(payload, editingId);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setNotice(t(editingId ? 'calendar.notices.updated' : 'calendar.notices.created'));
    setConflicts([]);
    setFormOpen(false);
    setEditingId(null);
    setInput(EMPTY_INPUT);
    await readEntries();
  };

  const askCancel = (entry: CalendarEntry) => {
    setCancelTarget(entry);
    setCancelReason('');
    setCancelProblem(null);
    setNotice(null);
  };

  const closeCancel = () => {
    setCancelTarget(null);
    setCancelReason('');
    setCancelProblem(null);
  };

  const confirmCancel = async () => {
    if (busy || !cancelTarget) return;
    setBusy(true);
    setCancelProblem(null);
    const result = await repo.cancel(cancelTarget.id, cancelReason.trim());
    setBusy(false);
    if (!result.ok) {
      setCancelProblem(result.problem);
      return;
    }
    setNotice(t('calendar.notices.cancelled'));
    setCancelTarget(null);
    setCancelReason('');
    await readEntries();
  };

  const move = (direction: -1 | 1) => {
    if (view === 'day') setAnchor((current) => addDays(current, direction));
    else if (view === 'week') setAnchor((current) => addDays(current, direction * 7));
    else setAnchor((current) => shiftMonth(current, direction));
  };

  const rangeLabel = useMemo(() => {
    if (view === 'day') return formatCairoDay(anchor, arabic ? 'ar' : 'en');
    if (view === 'week') {
      const days = weekDays(anchor, weekStart);
      return `${formatCairoDay(days[0], arabic ? 'ar' : 'en')} — ${formatCairoDay(days[6], arabic ? 'ar' : 'en')}`;
    }
    const month = shiftMonth(anchor, 0);
    return new Intl.DateTimeFormat(arabic ? 'ar-EG-u-nu-latn' : 'en-GB-u-nu-latn', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${month}T00:00:00Z`));
  }, [view, anchor, weekStart, arabic]);

  if (load.kind === 'loading') {
    return (
      <div className="cv-page">
        <header className="cv-head">
          <p className="cv-eyebrow">{t('calendar.eyebrow')}</p>
          <h1 className="cv-title">{t('calendar.title')}</h1>
        </header>
        <SkeletonStack rows={3} label={t('calendar.states.loading')} />
      </div>
    );
  }

  if (load.kind === 'failed') {
    return (
      <div className="cv-page">
        <header className="cv-head">
          <p className="cv-eyebrow">{t('calendar.eyebrow')}</p>
          <h1 className="cv-title">{t('calendar.title')}</h1>
        </header>
        <div className="cv-state cv-state--card">
          <h2>{t(load.messageKey)}</h2>
          {load.reason === 'no_session' && (
            <Link className="as-btn as-btn--primary" to="/login">
              {t('calendar.states.goToSignIn')}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const grid = monthGrid(anchor, weekStart);
  const week = weekDays(anchor, weekStart);
  const today = cairoDay(new Date().toISOString());

  const renderEntry = (entry: CalendarEntry, compact: boolean) => (
    <li key={entry.id} className="cv-entry" data-kind={entry.kind} data-cancelled={entry.cancelled}>
      <span className="cv-entry__time" dir="ltr">
        {cairoClock(entry.startsAt)}
        {entry.endsAt ? `–${cairoClock(entry.endsAt)}` : ''}
      </span>
      <span className="cv-entry__title">{arabic ? entry.titleAr : entry.titleEn ?? entry.titleAr}</span>
      {!compact && entry.place && (
        <span className="cv-entry__place">
          <MapPin size={11} aria-hidden="true" /> {entry.place}
        </span>
      )}
      {!compact && <span className="cv-tag cv-tag--kind">{kindLabel(entry.kind)}</span>}
      {!compact && entry.unitName && <span className="cv-entry__unit">{entry.unitName}</span>}
      {!compact && entry.source !== 'manual' && <span className="cv-tag">{t(`calendar.source.${entry.source}`)}</span>}
      {!compact && entry.canManage && entry.source === 'manual' && (
        <span className="cv-entry__actions">
          <button type="button" className="as-btn as-btn--sm" onClick={() => openForm(entry)} disabled={busy}>
            {t('calendar.form.edit')}
          </button>
          <button type="button" className="as-btn as-btn--sm" onClick={() => askCancel(entry)} disabled={busy}>
            {t('calendar.form.cancel')}
          </button>
        </span>
      )}
    </li>
  );

  return (
    <div className="cv-page">
      <header className="cv-head">
        <p className="cv-eyebrow">{t('calendar.eyebrow')}</p>
        <h1 className="cv-title">{t('calendar.title')}</h1>
        <p className="cv-sub">
          <span>{t('calendar.sub')}</span>
          <span className="cv-week-note">{t('calendar.weekStartNote', { day: weekdayName(week[0], arabic ? 'ar' : 'en') })}</span>
        </p>
      </header>

      <div className="cv-toolbar">
        <div className="cv-nav">
          <button type="button" className="as-btn as-btn--sm" onClick={() => move(-1)} aria-label={t('calendar.previous')}>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <button type="button" className="as-btn as-btn--sm" onClick={() => setAnchor(today)}>
            {t('calendar.today')}
          </button>
          <button type="button" className="as-btn as-btn--sm" onClick={() => move(1)} aria-label={t('calendar.next')}>
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <span className="cv-range">{rangeLabel}</span>
        </div>

        <div className="cv-views" role="group" aria-label={t('calendar.viewLabel')}>
          {(['month', 'week', 'day'] as View[]).map((candidate) => (
            <button
              key={candidate}
              type="button"
              className="cv-view"
              aria-pressed={view === candidate}
              onClick={() => setView(candidate)}
            >
              {t(`calendar.view.${candidate}`)}
            </button>
          ))}
        </div>

        <div className="cv-toolbar__end">
          {load.units.length > 0 && (
            <select
              className="cv-select cv-select--sm"
              value={unitId}
              onChange={(event) => setUnitId(event.target.value)}
              aria-label={t('calendar.unit')}
            >
              <option value="">{t('calendar.allUnits')}</option>
              {load.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.nameAr}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={() => openForm()}>
            <Plus size={13} aria-hidden="true" /> {t('calendar.new')}
          </button>
        </div>
      </div>

      {problem && (
        <p className="cv-problem" role="alert">
          {problemSentence(problem)}
        </p>
      )}
      {notice && <p className="cv-notice">{notice}</p>}

      {formOpen && (
        <section className="cv-card" aria-label={t('calendar.form.label')}>
          <div className="cv-card__head">
            <h2 className="cv-card__title">{editingId ? t('calendar.form.editTitle') : t('calendar.form.title')}</h2>
            <button type="button" className="as-btn as-btn--sm" onClick={closeForm} disabled={busy}>
              <X size={13} aria-hidden="true" /> {t('calendar.form.close')}
            </button>
          </div>

          <div className="cv-form">
            <label className="cv-field">
              <span className="cv-field__label">{t('calendar.form.kind')}</span>
              <select
                className="cv-select"
                value={input.kind}
                onChange={(event) => setInput((current) => ({ ...current, kind: event.target.value }))}
                disabled={busy}
              >
                {activeKinds.map((option) => (
                  <option key={option.code} value={option.code}>
                    {arabic ? option.nameAr : option.nameEn ?? option.nameAr}
                  </option>
                ))}
              </select>
            </label>

            <label className="cv-field">
              <span className="cv-field__label">{t('calendar.form.titleAr')}</span>
              <input
                className="cv-input"
                value={input.titleAr}
                onChange={(event) => setInput((current) => ({ ...current, titleAr: event.target.value }))}
                disabled={busy}
              />
            </label>

            <label className="cv-field">
              <span className="cv-field__label">{t('calendar.form.unit')}</span>
              <select
                className="cv-select"
                value={input.unitId}
                onChange={(event) => setInput((current) => ({ ...current, unitId: event.target.value }))}
                disabled={busy}
              >
                <option value="">{t('calendar.form.wholeOrganization')}</option>
                {load.units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.nameAr}
                  </option>
                ))}
              </select>
            </label>

            <div className="cv-field">
              <DateField
                label={t('calendar.form.startsAt')}
                value={input.startsAt}
                onChange={(value) => setInput((current) => ({ ...current, startsAt: value }))}
              />
            </div>

            <div className="cv-field">
              <DateField
                label={t('calendar.form.endsAt')}
                value={input.endsAt}
                onChange={(value) => setInput((current) => ({ ...current, endsAt: value }))}
              />
            </div>

            <label className="cv-field">
              <span className="cv-field__label">{t('calendar.form.place')}</span>
              <input
                className="cv-input"
                value={input.place}
                onChange={(event) => setInput((current) => ({ ...current, place: event.target.value }))}
                placeholder={t('calendar.form.placePlaceholder')}
                disabled={busy}
              />
            </label>

            <label className="cv-field">
              <span className="cv-field__label">{t('calendar.form.leader')}</span>
              <select
                className="cv-select"
                value={input.leaderId}
                onChange={(event) => setInput((current) => ({ ...current, leaderId: event.target.value }))}
                disabled={busy}
              >
                <option value="">{t('calendar.form.noLeader')}</option>
                {load.people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.nameAr}
                  </option>
                ))}
              </select>
            </label>

            <label className="cv-field cv-field--wide">
              <span className="cv-field__label">{t('calendar.form.notes')}</span>
              <textarea
                className="cv-textarea"
                value={input.notes}
                onChange={(event) => setInput((current) => ({ ...current, notes: event.target.value }))}
                disabled={busy}
              />
            </label>
          </div>

          {conflicts.length > 0 && (
            <div className="cv-conflicts" role="alert">
              <p className="cv-conflicts__title">
                <AlertTriangle size={14} aria-hidden="true" /> {t('calendar.conflictTitle', { n: formatNumber(conflicts.length) })}
              </p>
              <ul className="cv-conflicts__list">
                {conflicts.map((conflict) => (
                  <li key={`${conflict.entryId}-${conflict.kind}`}>
                    <span className="cv-tag">{t(`calendar.conflictKind.${conflict.kind}`)}</span>
                    <span>{conflict.titleAr}</span>
                    <span className="cv-conflicts__time" dir="ltr">
                      {cairoClock(conflict.startsAt)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="cv-conflicts__hint">{t('calendar.conflictHint')}</p>
            </div>
          )}

          <div className="cv-actions">
            <button type="button" className="as-btn as-btn--primary" onClick={() => void submit()} disabled={busy}>
              {busy ? t('calendar.form.saving') : t('calendar.form.save')}
            </button>
          </div>
        </section>
      )}

      <section className="cv-card">
        {entries.kind === 'loading' && <SkeletonStack rows={5} label={t('calendar.states.loading')} />}
        {entries.kind === 'failed' && <p className="cv-state">{t(entries.messageKey)}</p>}

        {entries.kind === 'ready' && view === 'month' && (
          <div className="cv-month" role="grid" aria-label={rangeLabel}>
            <div className="cv-month__head" role="row">
              {week.map((day) => (
                <span key={day} className="cv-month__weekday" role="columnheader">
                  {weekdayName(day, arabic ? 'ar' : 'en')}
                </span>
              ))}
            </div>
            {grid.map((row) => (
              <div key={row[0]} className="cv-month__row" role="row">
                {row.map((day) => {
                  const dayEntries = byDay.get(day) ?? [];
                  return (
                    <div
                      key={day}
                      className="cv-cell"
                      role="gridcell"
                      data-today={day === today}
                      data-outside={monthOf(day) !== monthOf(anchor)}
                      onClick={() => {
                        setAnchor(day);
                        setView('day');
                      }}
                    >
                      <span className="cv-cell__num" dir="ltr">
                        {Number(day.slice(8))}
                      </span>
                      <ul className="cv-cell__entries">
                        {dayEntries.slice(0, 2).map((entry) => renderEntry(entry, true))}
                      </ul>
                      {/* On a phone a month cell is forty pixels wide: two titles and two buttons cannot be read there,
                          and the buttons landed in the next day's cell. The cell keeps a mark per moment and the day
                          view — one tap away — says what they are. */}
                      <span className="cv-cell__dots" aria-hidden="true">
                        {dayEntries.slice(0, 3).map((entry) => (
                          <i key={entry.id} data-kind={entry.kind} />
                        ))}
                      </span>
                      {dayEntries.length > 2 && (
                        <span className="cv-cell__more">{t('calendar.moreCount', { count: dayEntries.length - 2 })}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {entries.kind === 'ready' && view === 'week' && (
          <div className="cv-week">
            {week.map((day) => (
              <div key={day} className="cv-week__col" data-today={day === today}>
                <div className="cv-week__day">
                  <span>{weekdayName(day, arabic ? 'ar' : 'en')}</span>
                  <bdi dir="ltr">{formatCairoDay(day, arabic ? 'ar' : 'en')}</bdi>
                </div>
                <ul className="cv-week__entries">
                  {(byDay.get(day) ?? []).map((entry) => renderEntry(entry, false))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {entries.kind === 'ready' && view === 'day' && (
          <div className="cv-day">
            {rows.length === 0 ? (
              <p className="cv-state">
                <CalendarDays size={14} aria-hidden="true" /> {t('calendar.empty')}
              </p>
            ) : (
              <ul className="cv-day__list">{rows.map((entry) => renderEntry(entry, false))}</ul>
            )}
          </div>
        )}
      </section>

      {cancelTarget && (
        <div
          className="cv-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget && !busy) closeCancel();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !busy) closeCancel();
          }}
          role="presentation"
        >
          <div className="cv-modal__card" role="dialog" aria-modal="true" aria-labelledby="cv-cancel-title">
            <h3 className="cv-modal__title" id="cv-cancel-title">
              {t('calendar.cancel.title')}
            </h3>
            <p className="cv-modal__lead">
              {t('calendar.cancel.lead', { title: arabic ? cancelTarget.titleAr : cancelTarget.titleEn ?? cancelTarget.titleAr })}
            </p>
            <label className="cv-modal__field">
              <span className="cv-field__label">{t('calendar.cancel.reason')}</span>
              <textarea
                className="cv-textarea"
                rows={3}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder={t('calendar.cancel.reasonPlaceholder')}
                maxLength={400}
                autoFocus
              />
            </label>
            {cancelProblem && <p className="cv-problem">{problemSentence(cancelProblem)}</p>}
            <div className="cv-modal__actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void confirmCancel()} disabled={busy}>
                {busy ? t('calendar.cancel.working') : t('calendar.cancel.confirm')}
              </button>
              <button type="button" className="as-btn" onClick={closeCancel} disabled={busy}>
                {t('calendar.cancel.back')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
