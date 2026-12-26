import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { CalendarDays, ChevronLeft, ChevronRight, LayoutList, MapPin, LayoutGrid, Plus } from 'lucide-react';
import { formatDate, formatMoneyMinor, formatNumber } from '../../core/format';
import {
  getActivitiesRepository,
  type ActivitiesFailureReason,
  type ActivitiesPage,
  type ActivityRow,
  type ActivityStatus,
} from '../../core/activities';
import './activities.css';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: ActivitiesFailureReason; messageKey: string }
  | { kind: 'ready'; page: ActivitiesPage };

type ViewMode = 'list' | 'cards' | 'calendar';

const FILTERS: (ActivityStatus | null)[] = [null, 'open', 'approved', 'draft', 'closed', 'cancelled'];

/** The next thing that has to happen to an activity, derived from its own state. */
const NEXT_STEP: Record<ActivityStatus, string> = {
  draft: 'activities.next.draft',
  approved: 'activities.next.approved',
  open: 'activities.next.open',
  closed: 'activities.next.closed',
  cancelled: 'activities.next.cancelled',
};

/**
 * Activities.
 *
 * The screen reads `public.list_activities` (migration 0021) and shows what the database returns
 * for this user: no sample activities, no invented counts, and no button whose action is not built
 * yet. Each row states the next step its own status implies; the control that performs that step
 * arrives with the activity lifecycle, not before it.
 */

/** A month grid with the activities placed on their own day. Nothing is invented: a day with no
 *  activity is empty, and a day with more than two shows how many more there are. */
function Calendar({
  rows,
  t,
  monthOffset,
  setMonthOffset,
}: {
  rows: ActivityRow[];
  t: TFunction;
  monthOffset: number;
  setMonthOffset: (value: number) => void;
}) {
  const today = new Date();
  const anchor = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const monthLabel = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' }).format(anchor);
  const firstWeekday = anchor.getDay(); // 0 = Sunday
  // Arabic week starts on Saturday: shift so Saturday is column 0.
  const lead = (firstWeekday + 1) % 7;
  const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const byDay = new Map<number, ActivityRow[]>();
  for (const row of rows) {
    const date = new Date(row.startsAt);
    if (date.getFullYear() === anchor.getFullYear() && date.getMonth() === anchor.getMonth()) {
      const list = byDay.get(date.getDate()) ?? [];
      list.push(row);
      byDay.set(date.getDate(), list);
    }
  }
  const weekdays = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
  const isToday = (day: number) =>
    monthOffset === 0 && day === today.getDate();

  return (
    <div className="ac-cal">
      <div className="ac-cal__bar">
        <div className="ac-cal__title">{monthLabel}</div>
        <div className="ac-cal__nav">
          <button type="button" onClick={() => setMonthOffset(monthOffset - 1)} aria-label={t('activities.calendar.previous')}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setMonthOffset(0)}>{t('activities.calendar.today')}</button>
          <button type="button" onClick={() => setMonthOffset(monthOffset + 1)} aria-label={t('activities.calendar.next')}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="ac-cal__grid">
        {weekdays.map((day) => (
          <div className="ac-cal__weekday" key={day}>{day}</div>
        ))}
        {cells.map((day, index) => (
          <div className={`ac-cal__cell${day ? '' : ' is-empty'}${day && isToday(day) ? ' is-today' : ''}`} key={index}>
            {day ? <span className="ac-cal__day">{formatNumber(day)}</span> : null}
            {day
              ? (byDay.get(day) ?? []).slice(0, 2).map((activity) => (
                  <span className={`ac-cal__chip ac-cal__chip--${activity.status}`} key={activity.activityId}>
                    <span className="ac-cal__chip-dot" aria-hidden="true" />
                    {activity.titleAr}
                  </span>
                ))
              : null}
            {day && (byDay.get(day)?.length ?? 0) > 2 ? (
              <span className="ac-cal__more">{t('activities.calendar.more', { count: formatNumber((byDay.get(day)?.length ?? 0) - 2) })}</span>
            ) : null}
          </div>
        ))}
      </div>
      {rows.length === 0 || byDay.size === 0 ? (
        <p className="ac-cal__empty">{t('activities.calendar.empty')}</p>
      ) : null}
    </div>
  );
}

export function Activities() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [status, setStatus] = useState<ActivityStatus | null>(null);
  const [view, setView] = useState<ViewMode>('list');
  const [monthOffset, setMonthOffset] = useState(0);
  const repo = getActivitiesRepository();

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.list({ status }).then((result) => {
      if (!alive) return;
      setState(
        result.ok
          ? { kind: 'ready', page: result.page }
          : { kind: 'failed', reason: result.reason, messageKey: result.messageKey },
      );
    });
    return () => {
      alive = false;
    };
  }, [repo, status]);

  const arabic = i18n.language !== 'en';
  const rows = state.kind === 'ready' ? state.page.rows : [];
  const total = state.kind === 'ready' ? state.page.total : 0;

  const counts = useMemo(() => {
    const map = new Map<ActivityStatus, number>();
    for (const row of rows) map.set(row.status, (map.get(row.status) ?? 0) + 1);
    return map;
  }, [rows]);

  const dateRange = (row: ActivityRow) => {
    const start = formatDate(row.startsAt, arabic ? 'ar' : 'en');
    return start;
  };

  return (
    <>
      <div className="ac-head">
        <div className="ac-head__text">
        <h1 className="ac-title">
          <span className="ac-title__gold">{t('activities.title')}</span>
          <span className="ac-title__sub">
            {state.kind === 'ready'
              ? t('activities.subtitleWithCount', { count: formatNumber(total) })
              : t('activities.subtitle')}
          </span>
        </h1>
        <svg className="ac-squiggle" viewBox="0 0 260 12" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M2 8C20 2 32 12 52 6s30-4 48 2 34 3 52-3 32 2 50 5 34 1 56-4"
            fill="none"
            stroke="var(--as-gold)"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.8"
          />
        </svg>
        </div>
        <div className="ac-head__actions">
          <button type="button" className="as-btn as-btn--primary" onClick={() => navigate('/admin/activities/new')}>
            <Plus size={16} aria-hidden="true" />
            {t('activities.form.actions.newActivity')}
          </button>
        </div>
      </div>

      <div className="ac-toolbar">
        <div className="ac-chips" role="group" aria-label={t('activities.filters.label')}>
          {FILTERS.map((filter) => {
            const active = filter === status;
            const label = filter ? t(`activities.status.${filter}`) : t('activities.filters.all');
            return (
              <button
                key={filter ?? 'all'}
                type="button"
                className={`ac-chip${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setStatus(filter)}
              >
                {label}
                {filter && counts.get(filter) ? <span className="ac-chip__n">{formatNumber(counts.get(filter) ?? 0)}</span> : null}
              </button>
            );
          })}
        </div>

        <div className="ac-seg" role="group" aria-label={t('activities.views.label')}>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
            <LayoutList size={16} aria-hidden="true" />
            {t('activities.views.list')}
          </button>
          <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>
            <LayoutGrid size={16} aria-hidden="true" />
            {t('activities.views.cards')}
          </button>
          <button type="button" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}>
            <CalendarDays size={16} aria-hidden="true" />
            {t('activities.views.calendar')}
          </button>
        </div>
      </div>

      {state.kind === 'loading' ? <p className="as-sm as-muted">{t('activities.states.loading')}</p> : null}

      {state.kind === 'failed' ? (
        <div className="as-state">
          <div className="as-state__title">{t(state.messageKey)}</div>
        </div>
      ) : null}

      {state.kind === 'ready' && rows.length === 0 && view !== 'calendar' ? (
        <div className="ac-empty">
          <div className="ac-empty__title">{t('activities.states.empty')}</div>
          <p className="ac-empty__body">{t('activities.states.emptyBody')}</p>
          <button type="button" className="as-btn as-btn--primary" onClick={() => navigate('/admin/activities/new')}>
            <Plus size={16} aria-hidden="true" />
            {t('activities.form.actions.newActivity')}
          </button>
        </div>
      ) : null}

      {state.kind === 'ready' && rows.length > 0 && view === 'list' ? (
        <div className="ac-table" role="table" aria-label={t('activities.title')}>
          <div className="ac-table__head" role="row">
            <span role="columnheader">{t('activities.cols.activity')}</span>
            <span role="columnheader">{t('activities.cols.date')}</span>
            <span role="columnheader">{t('activities.cols.leader')}</span>
            <span role="columnheader">{t('activities.cols.registered')}</span>
            <span role="columnheader">{t('activities.cols.status')}</span>
            <span role="columnheader">{t('activities.cols.next')}</span>
          </div>
          {rows.map((row) => (
            <div className="ac-row" role="row" key={row.activityId}>
              <span className="ac-row__title" role="cell">
                <span className="ac-row__name">{row.titleAr}</span>
                <span className="ac-row__meta">
                  {row.location ? (
                    <>
                      <MapPin size={14} aria-hidden="true" />
                      {row.location}
                    </>
                  ) : null}
                  {row.costMinor > 0 ? <span className="ac-dot" /> : null}
                  {row.costMinor > 0 ? formatMoneyMinor(row.costMinor) : null}
                </span>
              </span>
              <span className="ac-row__date" role="cell">{dateRange(row)}</span>
              <span className="ac-row__leader" role="cell">
                {row.responsibleName ? (
                  <>
                    <span className={`ac-arch${row.status === 'open' ? '' : ' is-gold'}`} aria-hidden="true">
                      {row.responsibleName.replace(/^أ\.\s*/, '').slice(0, 1)}
                    </span>
                    {row.responsibleName}
                  </>
                ) : (
                  <span className="ac-row__none">{t('activities.noLeader')}</span>
                )}
              </span>
              <span className="ac-row__fill" role="cell">
                <span className="ac-meter">
                  <span className="ac-meter__track">
                    <span
                      className={`ac-meter__fill${row.capacity && row.registered >= row.capacity ? ' is-full' : ''}`}
                      style={{ width: `${row.capacity ? Math.min(100, Math.round((row.registered / row.capacity) * 100)) : 0}%` }}
                    />
                  </span>
                  <span className="ac-meter__num">
                    {row.capacity ? (
                      <>
                        <bdi>{formatNumber(row.registered)}</bdi>
                        <span className="ac-meter__of"> {t('activities.registeredOfWord')} </span>
                        <bdi>{formatNumber(row.capacity)}</bdi>
                      </>
                    ) : (
                      formatNumber(row.registered)
                    )}
                  </span>
                </span>
              </span>
              <span role="cell">
                <span className={`ac-status ac-status--${row.status}`}>{t(`activities.status.${row.status}`)}</span>
              </span>
              <span className="ac-row__next" role="cell">{t(NEXT_STEP[row.status])}</span>
            </div>
          ))}
        </div>
      ) : null}


      {state.kind === 'ready' && view === 'calendar' ? (
        <Calendar rows={rows} t={t} monthOffset={monthOffset} setMonthOffset={setMonthOffset} />
      ) : null}

      {state.kind === 'ready' && rows.length > 0 && view === 'cards' ? (
        <div className="ac-cards">
          {rows.map((row) => (
            <article className="ac-card" key={row.activityId}>
              <header className="ac-card__head">
                <h2 className="ac-card__title">{row.titleAr}</h2>
                <span className={`ac-status ac-status--${row.status}`}>{t(`activities.status.${row.status}`)}</span>
              </header>
              <dl className="ac-card__facts">
                <div>
                  <dt>{t('activities.cols.date')}</dt>
                  <dd>{dateRange(row)}</dd>
                </div>
                <div>
                  <dt>{t('activities.cols.leader')}</dt>
                  <dd>{row.responsibleName ?? t('activities.noLeader')}</dd>
                </div>
                <div>
                  <dt>{t('activities.cols.registered')}</dt>
                  <dd>
                    {row.capacity ? (
                      <>
                        <bdi>{formatNumber(row.registered)}</bdi>
                        <span className="ac-meter__of"> {t('activities.registeredOfWord')} </span>
                        <bdi>{formatNumber(row.capacity)}</bdi>
                      </>
                    ) : (
                      formatNumber(row.registered)
                    )}
                  </dd>
                </div>
              </dl>
              <footer className="ac-card__foot">
                <span className="ac-card__next">{t(NEXT_STEP[row.status])}</span>
              </footer>
            </article>
          ))}
        </div>
      ) : null}
    </>
  );
}
