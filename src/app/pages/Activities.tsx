import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
import {
  FALLBACK_ACTIVITY_TYPES,
  getConfigRepository,
  type ConfigItem,
} from '../../core/config';
import { ActivityTransitions } from './ActivityTransitions';
import { useAreaBase } from '../portalBase';
import './activities.css';
import { SkeletonStack } from '../../ui/Skeleton';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: ActivitiesFailureReason; messageKey: string }
  | { kind: 'ready'; page: ActivitiesPage; canCreate: boolean };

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
    <div className="atv-cal">
      <div className="atv-cal__bar">
        <div className="atv-cal__title">{monthLabel}</div>
        <div className="atv-cal__nav">
          <button type="button" onClick={() => setMonthOffset(monthOffset - 1)} aria-label={t('activities.calendar.previous')}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setMonthOffset(0)}>{t('activities.calendar.today')}</button>
          <button type="button" onClick={() => setMonthOffset(monthOffset + 1)} aria-label={t('activities.calendar.next')}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="atv-cal__grid">
        {weekdays.map((day) => (
          <div className="atv-cal__weekday" key={day}>{day}</div>
        ))}
        {cells.map((day, index) => (
          <div className={`atv-cal__cell${day ? '' : ' is-empty'}${day && isToday(day) ? ' is-today' : ''}`} key={index}>
            {day ? <span className="atv-cal__day">{formatNumber(day)}</span> : null}
            {day
              ? (byDay.get(day) ?? []).slice(0, 2).map((activity) => (
                  <span className={`atv-cal__chip atv-cal__chip--${activity.status}`} key={activity.activityId}>
                    <span className="atv-cal__chip-dot" aria-hidden="true" />
                    {activity.titleAr}
                  </span>
                ))
              : null}
            {day && (byDay.get(day)?.length ?? 0) > 2 ? (
              <span className="atv-cal__more">{t('activities.calendar.more', { count: (byDay.get(day)?.length ?? 0) - 2 })}</span>
            ) : null}
          </div>
        ))}
      </div>
      {rows.length === 0 || byDay.size === 0 ? (
        <p className="atv-cal__empty">{t('activities.calendar.empty')}</p>
      ) : null}
    </div>
  );
}

export function Activities() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const base = useAreaBase();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [status, setStatus] = useState<ActivityStatus | null>(null);
  // The kinds are configuration, not code (0044): the chips are the organisation's own list, and the fallback is
  // what ships with the product when none is published. `camp` is one of them — a camp is an activity (owner's
  // decision 2027-01-01), so it is filtered here rather than given a screen of its own.
  const [kinds, setKinds] = useState<ConfigItem[]>(FALLBACK_ACTIVITY_TYPES);
  const [kindFilter, setKindFilter] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('list');
  const [monthOffset, setMonthOffset] = useState(0);
  const repo = getActivitiesRepository();

  useEffect(() => {
    let alive = true;
    void getConfigRepository().activityTypes().then((read) => {
      if (alive) setKinds(read.items);
    });
    return () => {
      alive = false;
    };
  }, []);

  const [reloadCount, setReloadCount] = useState(0);
  const reload = () => setReloadCount((count) => count + 1);

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.list({ status, kind: kindFilter }).then((result) => {
      if (!alive) return;
      setState(
        result.ok
          ? { kind: 'ready', page: result.page, canCreate: result.canCreate }
          : { kind: 'failed', reason: result.reason, messageKey: result.messageKey },
      );
    });
    return () => {
      alive = false;
    };
  }, [repo, status, kindFilter, reloadCount]);

  const arabic = i18n.language !== 'en';
  const rows = state.kind === 'ready' ? state.page.rows : [];
  const canCreate = state.kind === 'ready' && state.canCreate;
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
      <div className="atv-head">
        <div className="atv-head__text">
        <h1 className="atv-title">
          <span className="atv-title__gold">{t('activities.title')}</span>
          <span className="atv-title__sub">
            {state.kind === 'ready'
              ? t('activities.subtitleWithCount', { count: total })
              : t('activities.subtitle')}
          </span>
        </h1>
        <svg className="atv-squiggle" viewBox="0 0 260 12" preserveAspectRatio="none" aria-hidden="true">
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
        {canCreate && (
          <div className="atv-head__actions">
            <button type="button" className="as-btn as-btn--primary" onClick={() => navigate(`${base}/activities/new`)}>
              <Plus size={16} aria-hidden="true" />
              {t('activities.form.actions.newActivity')}
            </button>
          </div>
        )}
      </div>

      <div className="atv-toolbar">
        <div className="atv-chips" role="group" aria-label={t('activities.filters.label')}>
          {FILTERS.map((filter) => {
            const active = filter === status;
            const label = filter ? t(`activities.status.${filter}`) : t('activities.filters.all');
            return (
              <button
                key={filter ?? 'all'}
                type="button"
                className={`atv-chip${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setStatus(filter)}
              >
                {label}
                {filter && counts.get(filter) ? <span className="atv-chip__n">{formatNumber(counts.get(filter) ?? 0)}</span> : null}
              </button>
            );
          })}
        </div>

        <div className="atv-chips" role="group" aria-label={t('activities.kinds.label')}>
          <button
            type="button"
            className={`atv-chip${kindFilter === null ? ' is-active' : ''}`}
            aria-pressed={kindFilter === null}
            onClick={() => setKindFilter(null)}
          >
            {t('activities.kinds.all')}
          </button>
          {kinds.filter((item) => item.enabled !== false).map((item) => (
            <button
              key={item.code}
              type="button"
              className={`atv-chip${kindFilter === item.code ? ' is-active' : ''}`}
              aria-pressed={kindFilter === item.code}
              onClick={() => setKindFilter(item.code)}
            >
              {arabic ? item.labelAr : (item.labelEn || item.labelAr)}
            </button>
          ))}
        </div>

        <div className="atv-seg" role="group" aria-label={t('activities.views.label')}>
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

      {state.kind === 'loading' ? (
        <div className="as-sm as-muted">
          <SkeletonStack rows={5} label={t('activities.states.loading')} />
        </div>
      ) : null}

      {state.kind === 'failed' ? (
        <div className="as-state">
          <div className="as-state__title">{t(state.messageKey)}</div>
        </div>
      ) : null}

      {state.kind === 'ready' && rows.length === 0 && view !== 'calendar' ? (
        <div className="atv-empty">
          <div className="atv-empty__title">{t('activities.states.empty')}</div>
          <p className="atv-empty__body">{t('activities.states.emptyBody')}</p>
          {canCreate && (
            <button type="button" className="as-btn as-btn--primary" onClick={() => navigate(`${base}/activities/new`)}>
              <Plus size={16} aria-hidden="true" />
              {t('activities.form.actions.newActivity')}
            </button>
          )}
        </div>
      ) : null}

      {state.kind === 'ready' && rows.length > 0 && view === 'list' ? (
        <div className="atv-table" role="table" aria-label={t('activities.title')}>
          <div className="atv-table__head" role="row">
            <span role="columnheader">{t('activities.cols.activity')}</span>
            <span role="columnheader">{t('activities.cols.date')}</span>
            <span role="columnheader">{t('activities.cols.leader')}</span>
            <span role="columnheader">{t('activities.cols.registered')}</span>
            <span role="columnheader">{t('activities.cols.status')}</span>
            <span role="columnheader">{t('activities.cols.next')}</span>
          </div>
          {rows.map((row) => (
            <div className="atv-row" role="row" key={row.activityId}>
              <span className="atv-row__title" role="cell">
                <Link className="atv-row__name" to={`${base}/activities/${row.activityId}/roster`}>{row.titleAr}</Link>
                <span className="atv-row__meta">
                  {row.location ? (
                    <>
                      <MapPin size={14} aria-hidden="true" />
                      {row.location}
                    </>
                  ) : null}
                  {row.costMinor > 0 ? <span className="atv-dot" /> : null}
                  {row.costMinor > 0 ? formatMoneyMinor(row.costMinor) : null}
                </span>
              </span>
              <span className="atv-row__date" role="cell">{dateRange(row)}</span>
              <span className="atv-row__leader" role="cell">
                {row.responsibleName ? (
                  <>
                    <span className={`atv-arch${row.status === 'open' ? '' : ' is-gold'}`} aria-hidden="true">
                      {row.responsibleName.replace(/^أ\.\s*/, '').slice(0, 1)}
                    </span>
                    {row.responsibleName}
                  </>
                ) : (
                  <span className="atv-row__none">{t('activities.noLeader')}</span>
                )}
              </span>
              <span className="atv-row__fill" role="cell">
                <span className="atv-meter">
                  <span className="atv-meter__track">
                    <span
                      className={`atv-meter__fill${row.capacity && row.registered >= row.capacity ? ' is-full' : ''}`}
                      style={{ width: `${row.capacity ? Math.min(100, Math.round((row.registered / row.capacity) * 100)) : 0}%` }}
                    />
                  </span>
                  <span className="atv-meter__num">
                    {row.capacity ? (
                      <>
                        <bdi>{formatNumber(row.registered)}</bdi>
                        <span className="atv-meter__of"> {t('activities.registeredOfWord')} </span>
                        <bdi>{formatNumber(row.capacity)}</bdi>
                      </>
                    ) : (
                      formatNumber(row.registered)
                    )}
                  </span>
                </span>
              </span>
              <span role="cell">
                <span className={`atv-status atv-status--${row.status}`}>{t(`activities.status.${row.status}`)}</span>
              </span>
              <span className="atv-row__next" role="cell">
                {t(NEXT_STEP[row.status])}
                <ActivityTransitions activityId={row.activityId} onDone={() => void reload()} />
              </span>
            </div>
          ))}
        </div>
      ) : null}


      {state.kind === 'ready' && view === 'calendar' ? (
        <Calendar rows={rows} t={t} monthOffset={monthOffset} setMonthOffset={setMonthOffset} />
      ) : null}

      {state.kind === 'ready' && rows.length > 0 && view === 'cards' ? (
        <div className="atv-cards">
          {rows.map((row) => (
            <article className="atv-card" key={row.activityId}>
              <header className="atv-card__head">
                <h2 className="atv-card__title">{row.titleAr}</h2>
                <span className={`atv-status atv-status--${row.status}`}>{t(`activities.status.${row.status}`)}</span>
              </header>
              <dl className="atv-card__facts">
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
                        <span className="atv-meter__of"> {t('activities.registeredOfWord')} </span>
                        <bdi>{formatNumber(row.capacity)}</bdi>
                      </>
                    ) : (
                      formatNumber(row.registered)
                    )}
                  </dd>
                </div>
              </dl>
              <footer className="atv-card__foot">
                <span className="atv-card__next">{t(NEXT_STEP[row.status])}</span>
              </footer>
            </article>
          ))}
        </div>
      ) : null}
    </>
  );
}
