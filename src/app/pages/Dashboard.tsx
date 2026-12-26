import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CalendarDays, ClipboardCheck, LayoutGrid, Users } from 'lucide-react';
import { formatDate, formatNumber, formatTime } from '../../core/format';
import { getOrgRepository, type OrgSnapshot } from '../../core/org';
import { getDashboardSummary, type DashboardSummary } from '../../core/dashboard';
import './dashboard.css';

/**
 * The administration dashboard.
 *
 * Every figure on this page is read when the page loads, from the same functions the rest of the
 * product uses, and every figure states where it came from. There are no example numbers: a
 * dashboard that shows an invented 88% teaches people to distrust the real 62% next to it
 * (AGENTS.md rule 6). What has no source yet is not shown at all, and the page says which parts of
 * the operation are not measured yet instead of drawing an empty chart.
 *
 * This is the screen at /admin. The design preview it grew out of is gone: a second copy of a
 * screen is how the two drift apart.
 */

interface Data {
  org: OrgSnapshot;
  summary: DashboardSummary;
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; data: Data }
  | { kind: 'failed'; reason: 'not_configured' | 'no_session' | 'error' };


export function Dashboard() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const arabic = i18n.language !== 'en';

  useEffect(() => {
    let alive = true;
    const orgRepo = getOrgRepository();
    setState({ kind: 'loading' });
    setLoadedAt(null);
    void Promise.all([orgRepo.load(), getDashboardSummary()]).then(([org, summary]) => {
      if (!alive) return;
      if (!org.ok || !summary.ok) {
        const reason = (!org.ok && org.reason) || (!summary.ok && summary.reason) || 'error';
        setState({ kind: 'failed', reason });
        return;
      }
      setLoadedAt(new Date());
      setState({ kind: 'ready', data: { org: org.snapshot, summary: summary.data } });
    }).catch(() => {
      if (alive) setState({ kind: 'failed', reason: 'error' });
    });
    return () => {
      alive = false;
    };
  }, [attempt]);

  const name = state.kind === 'ready' ? (arabic ? state.data.org.organization?.nameAr : state.data.org.organization?.nameEn) ?? t('app.name') : t('app.name');

  return (
    <div className="dsh">
      <header className="dsh-head">
        <div className="dsh-head__text">
        <p className="dsh-eyebrow">{name}</p>
        <h1 className="dsh-title">
          <span className="dsh-title__gold">{t('dashboard.title')}</span>
          <span className="dsh-title__sub">{t('dashboard.subtitle')}</span>
        </h1>
        <svg className="dsh-squiggle" viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M2 8C22 2 36 12 58 6s34-4 54 2 40 3 60-3 36 2 56 5 40 1 68-4"
            fill="none"
            stroke="var(--as-gold)"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.8"
          />
        </svg>
        </div>
        {loadedAt ? <p className="dsh-stamp">{t('dashboard.updatedAt', { time: formatTime(loadedAt) })}</p> : null}
      </header>

      {state.kind === 'loading' ? <p className="as-sm as-muted">{t('dashboard.states.loading')}</p> : null}

      {state.kind === 'failed' ? (
        <div className="as-state">
          <div className="as-state__title">
            {state.reason === 'not_configured'
              ? t('dashboard.states.notConfigured')
              : state.reason === 'no_session'
                ? t('dashboard.states.noSession')
                : t('dashboard.states.error')}
          </div>
          {state.reason === 'error' ? <button type="button" className="as-btn" onClick={() => setAttempt(n => n + 1)}>{t('dashboard.retry')}</button> : null}
        </div>
      ) : null}

      {state.kind === 'ready' ? <Body data={state.data} arabic={arabic} /> : null}
    </div>
  );
}

function Body({ data, arabic }: { data: Data; arabic: boolean }) {
  const { t } = useTranslation();

  const { activeTotal, memberTotal, stages, upcoming, upcomingTotal, draftTotal, applicationTotal } = data.summary;
  const units = data.org.rows.filter(unit => unit.active);
  const seatsLeft = units.reduce((sum, unit) => sum + Math.max(0, unit.capacityLeft), 0);
  const maxStage = Math.max(1, ...stages.map((stage) => stage.count));

  const decisions: { key: string; icon: typeof ClipboardCheck; title: string; meta: string; to: string; action: string }[] = [];
  if (applicationTotal > 0) {
    decisions.push({
      key: 'applications',
      icon: ClipboardCheck,
      title: t('dashboard.todo.applications', { count: formatNumber(applicationTotal) }),
      meta: t('dashboard.todo.applicationsMeta'),
      to: '/admin/applications',
      action: t('dashboard.todo.review'),
    });
  }
  if (draftTotal > 0) {
    decisions.push({
      key: 'drafts',
      icon: CalendarDays,
      title: t('dashboard.todo.drafts', { count: formatNumber(draftTotal) }),
      meta: t('dashboard.todo.draftsMeta'),
      to: '/admin/activities',
      action: t('dashboard.todo.open'),
    });
  }

  return (
    <>
      <section className="dsh-kpis" aria-label={t('dashboard.kpis')}>
        <article className="dsh-card dsh-kpi dsh-kpi--hero">
          <div className="dsh-kpi__label">{t('dashboard.kpi.members')}</div>
          <div className="dsh-hero">
            <div className="dsh-arch">
              <b>{formatNumber(activeTotal)}</b>
            </div>
            <span className="dsh-hero__unit">{t('dashboard.kpi.membersUnit', { total: formatNumber(memberTotal) })}</span>
          </div>
          <p className="dsh-kpi__note">{t('dashboard.kpi.membersNote')}</p>
        </article>

        <article className="dsh-card dsh-kpi">
          <div className="dsh-kpi__label">
            <LayoutGrid size={14} aria-hidden="true" />
            {t('dashboard.kpi.units')}
          </div>
          <div className="dsh-kpi__value">{formatNumber(units.length)}</div>
          <p className="dsh-kpi__note">{t('dashboard.kpi.unitsNote', { seats: formatNumber(seatsLeft) })}</p>
        </article>

        <article className="dsh-card dsh-kpi">
          <div className="dsh-kpi__label">
            <CalendarDays size={14} aria-hidden="true" />
            {t('dashboard.kpi.upcoming')}
          </div>
          <div className="dsh-kpi__value">{formatNumber(upcomingTotal)}</div>
          <p className="dsh-kpi__note">
            {upcoming.length > 0
              ? t('dashboard.kpi.nextIs', { date: formatDate(upcoming[0].startsAt, arabic ? 'ar' : 'en') })
              : t('dashboard.kpi.noneScheduled')}
          </p>
        </article>

        <article className="dsh-card dsh-kpi">
          <div className="dsh-kpi__label">
            <Users size={14} aria-hidden="true" />
            {t('dashboard.kpi.applications')}
          </div>
          <div className="dsh-kpi__value">{formatNumber(applicationTotal)}</div>
          <p className="dsh-kpi__note">
            {applicationTotal > 0 ? t('dashboard.kpi.applicationsNote') : t('dashboard.kpi.applicationsNone')}
          </p>
        </article>
      </section>

      <div className="dsh-grid">
        <section className="dsh-card dsh-panel" aria-labelledby="dsh-stages">
          <header className="dsh-panel__head">
            <h2 id="dsh-stages">{t('dashboard.stages.title')}</h2>
            <span className="dsh-panel__meta">{t('dashboard.stages.meta', { count: formatNumber(activeTotal) })}</span>
          </header>
          {stages.length === 0 ? (
            <p className="dsh-empty">{t('dashboard.stages.empty')}</p>
          ) : (
            <ul className="dsh-bars">
              {stages.map((stage) => (
                <li key={stage.id}>
                  <span className="dsh-bars__name">{arabic ? stage.nameAr : stage.nameEn}</span>
                  <span className="dsh-bars__track">
                    <span
                      className={`dsh-bars__fill${stage.count === maxStage ? ' is-top' : ''}`}
                      style={{ width: `${Math.round((stage.count / maxStage) * 100)}%` }}
                    />
                  </span>
                  <span className="dsh-bars__n">{formatNumber(stage.count)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dsh-card dsh-panel" aria-labelledby="dsh-next">
          <header className="dsh-panel__head">
            <h2 id="dsh-next">{t('dashboard.upcoming.title')}</h2>
            <Link className="dsh-link" to="/admin/activities">
              {t('dashboard.upcoming.all')}
              <ArrowLeft size={14} aria-hidden="true" />
            </Link>
          </header>
          {upcoming.length === 0 ? (
            <p className="dsh-empty">{t('dashboard.upcoming.empty')}</p>
          ) : (
            <ul className="dsh-list">
              {upcoming.slice(0, 5).map((activity) => (
                <li key={activity.activityId}>
                  <span className={`ac-status ac-status--${activity.status}`}>{t(`activities.status.${activity.status}`)}</span>
                  <span className="dsh-list__title">{arabic ? activity.titleAr : activity.titleEn ?? activity.titleAr}</span>
                  <span className="dsh-list__date">{formatDate(activity.startsAt, arabic ? 'ar' : 'en')}</span>
                  {/* Numbers reorder inside Arabic text, so the pair is isolated: the count, then
                      the capacity, with no "من" for the bidi algorithm to move around. */}
                  <span className="dsh-list__fill">
                    <bdi>{formatNumber(activity.registered)}</bdi>
                    <span className="dsh-list__sep"> / </span>
                    <bdi>{activity.capacity ? formatNumber(activity.capacity) : '—'}</bdi>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {decisions.length === 0 ? (
        <p className="dsh-allclear">
          <b>{t('dashboard.todo.title')}:</b> {t('dashboard.todo.empty')}
        </p>
      ) : (
      <section className="dsh-card dsh-panel" aria-labelledby="dsh-todo">
        <header className="dsh-panel__head">
          <h2 id="dsh-todo">{t('dashboard.todo.title')}</h2>
        </header>
        <ul className="dsh-todo">
          {decisions.map((item) => (
            <li key={item.key}>
              <span className="dsh-todo__icon" aria-hidden="true">
                <item.icon size={16} />
              </span>
              <span className="dsh-todo__text">
                <span className="dsh-todo__title">{item.title}</span>
                <span className="dsh-todo__meta">{item.meta}</span>
              </span>
              <Link className="dsh-todo__action" to={item.to}>
                {item.action}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      )}

      <p className="dsh-foot">{t('dashboard.foot')}</p>
    </>
  );
}
