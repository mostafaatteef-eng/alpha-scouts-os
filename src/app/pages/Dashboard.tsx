import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SkeletonStack } from '../../ui/Skeleton';
import { LeaderPulse } from '../components/LeaderPulse';
import { WhoIsOnline } from '../components/WhoIsOnline';
import {
  Activity, AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, ClipboardList,
  Download, Filter, FileText, Layers3, Printer, RefreshCw, Users,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { isSampleSummary } from '../../core/dashboard';
import { formatDate, formatNumber, formatTime } from '../../core/format';
import { getOrgRepository, type OrgSnapshot } from '../../core/org';
import { getDashboardSummary, type DashboardSummary } from '../../core/dashboard';
import './dashboard.css';

interface Data {
  org: OrgSnapshot;
  summary: DashboardSummary;
}
type State =
  | { kind: 'loading' }
  | { kind: 'ready'; data: Data }
  | { kind: 'failed'; reason: 'not_configured' | 'no_session' | 'error' };

const number = (value: number, locale: string) => new Intl.NumberFormat(locale).format(value);
const percent = (value: number | null, locale: string) => value === null ? '—' : `${number(value, locale)}%`;
const csvCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;

function downloadCsv(summary: DashboardSummary, weekly: DashboardSummary['attendance']['weekly'], stageName: string, unitName: string, weeks: number) {
  const attendance = weekly.reduce((acc, row) => ({ eligible: acc.eligible + row.eligibleCount, attended: acc.attended + row.attendedCount }), { eligible: 0, attended: 0 });
  const filteredRate = attendance.eligible > 0 ? Math.round(100 * attendance.attended / attendance.eligible) : 'N/A';
  const rows: (string | number)[][] = [
    ['ALPHA SCOUTS OS — Executive dashboard'],
    ['Exported at', new Date().toISOString()],
    ['Stage filter', stageName],
    ['Unit filter', unitName],
    ['Attendance period (weeks)', weeks],
    [],
    ['Indicator', 'Value'],
    ['Registered members', summary.memberTotal],
    ['Active members', summary.activeTotal],
    ['Upcoming activities', summary.upcomingTotal],
    ['Upcoming registrations (all upcoming activities)', summary.activityTotals.registered],
    ['Upcoming registrations (activities with capacity)', summary.activityTotals.registeredWithCapacity],
    ['Upcoming capacity', summary.activityTotals.capacity],
    ['Attendance rate (selected filters)', filteredRate],
    ['Eligible member-meeting records (selected filters)', attendance.eligible],
    ['Open tasks visible to this account', summary.tasks.open],
    ['Overdue tasks visible to this account', summary.tasks.overdue],
    [],
    ['Week', 'Stage', 'Unit', 'Eligible records', 'Attended', 'Absent', 'Excused', 'Unrecorded', 'Attendance rate'],
    ...weekly.map(row => [
      row.weekStart, row.stageNameAr, row.unitNameAr, row.eligibleCount, row.attendedCount,
      row.absentCount, row.excusedCount, row.unrecordedCount, row.ratePercent ?? 'N/A',
    ]),
  ];
  const csv = '\uFEFF' + rows.map(row => row.map(value => value === undefined ? '' : csvCell(value)).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `alpha-scouts-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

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
    return () => { alive = false; };
  }, [attempt]);

  const name = state.kind === 'ready'
    ? (arabic ? state.data.org.organization?.nameAr : state.data.org.organization?.nameEn) ?? t('app.name')
    : t('app.name');

  return (
    <div className="dsh" aria-busy={state.kind === 'loading'}>
      <header className="dsh-head">
        <div className="dsh-head__text">
          <p className="dsh-eyebrow">{name}</p>
          <h1 className="dsh-title">
            <span className="dsh-title__gold">{t('dashboard.title')}</span>
            <span className="dsh-title__sub">{t('dashboard.subtitle')}</span>
          </h1>
          <svg className="dsh-squiggle" viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true">
            <path d="M2 8C22 2 36 12 58 6s34-4 54 2 40 3 60-3 36 2 56 5 40 1 68-4" fill="none"
              stroke="var(--as-gold)" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
          </svg>
        </div>
        <div className="dsh-head__meta">
          {loadedAt ? <p className="dsh-stamp" aria-live="polite">{isSampleSummary() ? t('dashboard.sampleStamp') : t('dashboard.updatedAt', { time: formatTime(loadedAt) })}</p> : null}
          <button type="button" className="as-btn as-btn--secondary dsh-refresh" onClick={() => setAttempt(n => n + 1)} disabled={state.kind === 'loading'}>
            <RefreshCw size={15} aria-hidden="true" /> {t('dashboard.refresh')}
          </button>
        </div>
      </header>

      {state.kind === 'loading' ? (
        <div className="dsh-loading" aria-live="polite">
          <SkeletonStack rows={5} label={t('dashboard.states.loading')} />
        </div>
      ) : null}
      {state.kind === 'failed' ? (
        <div className="as-state">
          <div className="as-state__title">
            {state.reason === 'not_configured' ? t('dashboard.states.notConfigured')
              : state.reason === 'no_session' ? t('dashboard.states.noSession') : t('dashboard.states.error')}
          </div>
          {state.reason === 'error' ? <button type="button" className="as-btn" onClick={() => setAttempt(n => n + 1)}>{t('dashboard.retry')}</button> : null}
        </div>
      ) : null}
      {state.kind === 'ready' ? <Body data={state.data} arabic={arabic} locale={i18n.language} /> : null}
    </div>
  );
}

function Body({ data, arabic, locale }: { data: Data; arabic: boolean; locale: string }) {
  const { t } = useTranslation();
  const { summary, org } = data;
  const [selectedStage, setSelectedStage] = useState('all');
  const [selectedUnit, setSelectedUnit] = useState('all');
  const [periodWeeks, setPeriodWeeks] = useState(12);
  const units = org.rows.filter(unit => unit.active);
  /**
   * The unit KPI counts units a member can be placed in, and their seats.
   *
   * The defect this closes: the tree carries a bucket per stage for the members who are not placed yet, marked
   * `synthetic`, and the KPI counted those buckets as units and their standing capacity as free seats. The dashboard
   * therefore reported eight units that nobody runs and 1,562 seats that no member can sit in, and the number went
   * down as members got placed — the opposite of what a capacity figure should do. The buckets stay in the filter
   * (a leader needs to find the unplaced members); they leave the count, and the members inside them are reported
   * as what they are.
   */
  const placedUnits = units.filter(unit => !unit.synthetic);
  const seatsLeft = placedUnits.reduce((sum, unit) => sum + Math.max(0, unit.capacityLeft), 0);
  const activeUnitCount = placedUnits.length;
  const unplacedMembers = units.filter(unit => unit.synthetic).reduce((sum, unit) => sum + unit.activeMembers, 0);
  const stageOptions = summary.stages;
  const unitOptions = units.filter(unit => selectedStage === 'all' || unit.stageId === selectedStage);
  const selectedStageName = selectedStage === 'all'
    ? t('dashboard.filters.allStages')
    : stageOptions.find(stage => stage.id === selectedStage)?.[arabic ? 'nameAr' : 'nameEn'] ?? t('dashboard.filters.allStages');
  const selectedUnitName = selectedUnit === 'all'
    ? t('dashboard.filters.allUnits')
    : unitOptions.find(unit => unit.unitId === selectedUnit)?.[arabic ? 'unitNameAr' : 'unitNameEn'] ?? t('dashboard.filters.allUnits');

  const attendanceRows = useMemo(() => {
    const weeks = [...new Set(summary.attendance.weekly.map(row => row.weekStart))].sort().slice(-periodWeeks);
    return summary.attendance.weekly.filter(row =>
      weeks.includes(row.weekStart) &&
      (selectedStage === 'all' || row.stageId === selectedStage) &&
      (selectedUnit === 'all' || row.unitId === selectedUnit));
  }, [summary.attendance.weekly, periodWeeks, selectedStage, selectedUnit]);

  const attendanceTotals = useMemo(() => attendanceRows.reduce((acc, row) => ({
    eligible: acc.eligible + row.eligibleCount,
    attended: acc.attended + row.attendedCount,
    present: acc.present + row.presentCount,
    late: acc.late + row.lateCount,
    absent: acc.absent + row.absentCount,
    excused: acc.excused + row.excusedCount,
    unrecorded: acc.unrecorded + row.unrecordedCount,
  }), { eligible: 0, attended: 0, present: 0, late: 0, absent: 0, excused: 0, unrecorded: 0 }), [attendanceRows]);
  const attendanceRate = attendanceTotals.eligible > 0 ? Math.round(100 * attendanceTotals.attended / attendanceTotals.eligible) : null;

  const trendData = useMemo(() => {
    const grouped = new Map<string, { weekStart: string; eligible: number; attended: number }>();
    for (const row of attendanceRows) {
      const current = grouped.get(row.weekStart) ?? { weekStart: row.weekStart, eligible: 0, attended: 0 };
      current.eligible += row.eligibleCount;
      current.attended += row.attendedCount;
      grouped.set(row.weekStart, current);
    }
    return [...grouped.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).map(row => ({
      label: formatDate(row.weekStart, arabic ? 'ar' : 'en'),
      ratePercent: row.eligible > 0 ? Math.round(100 * row.attended / row.eligible) : null,
      eligible: row.eligible,
      attended: row.attended,
    }));
  }, [attendanceRows, arabic]);

  const unitData = useMemo(() => {
    const grouped = new Map<string, { unitId: string; name: string; eligible: number; attended: number }>();
    for (const row of attendanceRows) {
      const current = grouped.get(row.unitId) ?? {
        unitId: row.unitId, name: arabic ? row.unitNameAr : row.unitNameEn || row.unitNameAr,
        eligible: 0, attended: 0,
      };
      current.eligible += row.eligibleCount;
      current.attended += row.attendedCount;
      grouped.set(row.unitId, current);
    }
    return [...grouped.values()].map(row => ({
      ...row, ratePercent: row.eligible > 0 ? Math.round(100 * row.attended / row.eligible) : null,
    })).sort((a, b) => (b.ratePercent ?? -1) - (a.ratePercent ?? -1));
  }, [attendanceRows, arabic]);

  const stageData = summary.stages.map(stage => ({
    stageId: stage.id, name: arabic ? stage.nameAr : stage.nameEn || stage.nameAr, count: stage.count,
  }));
  const activityData = summary.upcoming.filter(activity => activity.capacity !== null).map(activity => ({
    activityId: activity.activityId,
    name: arabic ? activity.titleAr : activity.titleEn || activity.titleAr,
    registered: activity.registered,
    capacity: activity.capacity ?? 0,
  }));

  const fullUnits = units.filter(unit => unit.capacity > 0 && unit.capacityLeft <= 0);
  const nearCapacityActivities = summary.upcoming.filter(activity => activity.capacity !== null &&
    activity.capacity > 0 && activity.registered / activity.capacity >= 0.8);
  const insights: { key: string; tone: 'danger' | 'warning' | 'info'; title: string; detail: string; to?: string }[] = [
    ...(summary.draftTotal > 0 ? [{ key: 'drafts', tone: 'warning' as const, title: t('dashboard.insights.drafts', { count: summary.draftTotal }), detail: t('dashboard.insights.draftsMeta'), to: '/admin/activities' }] : []),
    ...(fullUnits.length > 0 ? [{ key: 'full-units', tone: 'warning' as const, title: t('dashboard.insights.fullUnits', { count: fullUnits.length }), detail: t('dashboard.insights.fullUnitsMeta'), to: '/admin/organization' }] : []),
    ...(nearCapacityActivities.length > 0 ? [{ key: 'capacity', tone: 'info' as const, title: t('dashboard.insights.capacity', { count: nearCapacityActivities.length }), detail: t('dashboard.insights.capacityMeta'), to: '/admin/activities' }] : []),
    ...(summary.analyticsAvailable && summary.attendance.eligibleCount === 0 ? [{ key: 'attendance', tone: 'info' as const, title: t('dashboard.insights.noAttendance'), detail: t('dashboard.insights.noAttendanceMeta'), }] : []),
  ];

  const clearFilters = () => { setSelectedStage('all'); setSelectedUnit('all'); setPeriodWeeks(12); };
  const exportData = () => downloadCsv(summary, attendanceRows, selectedStageName, selectedUnitName, periodWeeks);

  return (
    <>
      {!summary.analyticsAvailable ? <p className="dsh-pending" role="status">{t('dashboard.analyticsPending')}</p> : null}
      {/* The leader dimension reads on its own (0335): a failed leadership read leaves these numbers as they are. */}
      <LeaderPulse />
      <section className="dsh-kpis" aria-label={t('dashboard.kpis')}>
        {/* A zero the account cannot see is not a zero: without members.view the counts come back empty because RLS
            returned no rows, and printing «0 من 0» reads as "the organisation has nobody" (0350). */}
        <Kpi icon={<Users size={16} />} label={t('dashboard.kpi.activeMembers')}
          value={summary.membersReadable ? formatNumber(summary.activeTotal) : '—'}
          note={summary.membersReadable
            ? t('dashboard.kpi.registeredNote', { total: formatNumber(summary.memberTotal) })
            : t('dashboard.kpi.notReadable')} hero />
        <Kpi icon={<Activity size={16} />} label={t('dashboard.kpi.attendance')} value={percent(attendanceRate, locale)}
          note={!summary.analyticsAvailable ? t('dashboard.analyticsPendingShort') : attendanceTotals.eligible > 0 ? t('dashboard.kpi.attendanceNote', { count: attendanceTotals.eligible }) : t('dashboard.insights.noAttendance')} />
        <Kpi icon={<Layers3 size={16} />} label={t('dashboard.kpi.units')} value={formatNumber(activeUnitCount)}
          note={t(unplacedMembers > 0 ? 'dashboard.kpi.capacityNoteUnplaced' : 'dashboard.kpi.capacityNote',
            { seats: formatNumber(seatsLeft), units: formatNumber(activeUnitCount), unplaced: formatNumber(unplacedMembers) })} />
        <Kpi icon={<CalendarDays size={16} />} label={t('dashboard.kpi.upcoming')} value={formatNumber(summary.upcomingTotal)}
          note={!summary.analyticsAvailable ? t('dashboard.analyticsPendingShort') : summary.activityTotals.capacityActivities > 0
            ? t('dashboard.kpi.registrationsNote', { registered: formatNumber(summary.activityTotals.registeredWithCapacity), capacity: formatNumber(summary.activityTotals.capacity) })
            : t('dashboard.kpi.registrationsNoCapacity', { registered: formatNumber(summary.activityTotals.registered) })} />
        <Kpi icon={<ClipboardList size={16} />} label={t('dashboard.kpi.openTasks')} value={summary.analyticsAvailable ? formatNumber(summary.tasks.open) : '—'}
          note={summary.analyticsAvailable ? t('dashboard.kpi.overdueNote', { count: summary.tasks.overdue }) : t('dashboard.analyticsPendingShort')} />
        <Kpi icon={<FileText size={16} />} label={t('dashboard.kpi.drafts')} value={formatNumber(summary.draftTotal)}
          note={t('dashboard.kpi.draftsNote')} />
      </section>

      <section className="dsh-card dsh-filters" aria-label={t('dashboard.filters.title')}>
        <div className="dsh-filters__title"><Filter size={16} aria-hidden="true" /><strong>{t('dashboard.filters.title')}</strong></div>
        <label className="dsh-filter">
          <span>{t('dashboard.filters.stage')}</span>
          <select className="dsh-filter__select" value={selectedStage} onChange={event => { setSelectedStage(event.target.value); setSelectedUnit('all'); }}>
            <option value="all">{t('dashboard.filters.allStages')}</option>
            {stageOptions.map(stage => <option key={stage.id} value={stage.id}>{arabic ? stage.nameAr : stage.nameEn || stage.nameAr}</option>)}
          </select>
        </label>
        <label className="dsh-filter">
          <span>{t('dashboard.filters.unit')}</span>
          <select className="dsh-filter__select" value={selectedUnit} onChange={event => setSelectedUnit(event.target.value)}>
            <option value="all">{t('dashboard.filters.allUnits')}</option>
            {unitOptions.map(unit => <option key={unit.unitId} value={unit.unitId}>{arabic ? unit.unitNameAr : unit.unitNameEn || unit.unitNameAr}</option>)}
          </select>
        </label>
        <label className="dsh-filter">
          <span>{t('dashboard.filters.period')}</span>
          <select className="dsh-filter__select" value={periodWeeks} onChange={event => setPeriodWeeks(Number(event.target.value))}>
            <option value={4}>{t('dashboard.filters.weeks4')}</option>
            <option value={8}>{t('dashboard.filters.weeks8')}</option>
            <option value={12}>{t('dashboard.filters.weeks12')}</option>
          </select>
        </label>
        <button type="button" className="dsh-filter-clear" onClick={clearFilters}>{t('dashboard.filters.clear')}</button>
        <button type="button" className="as-btn as-btn--secondary dsh-export" onClick={exportData}>
          <Download size={15} aria-hidden="true" /> {t('dashboard.exportCsv')}
        </button>
        <button type="button" className="as-btn as-btn--secondary dsh-export dsh-print" onClick={() => window.print()}>
          <Printer size={15} aria-hidden="true" /> {t('dashboard.printPdf')}
        </button>
      </section>

      <section className="dsh-insights" aria-labelledby="dsh-insights-title">
        <header className="dsh-section-head">
          <div><p className="dsh-section-eyebrow">{t('dashboard.insights.eyebrow')}</p><h2 id="dsh-insights-title">{t('dashboard.insights.title')}</h2></div>
          <span className="dsh-section-meta">{t('dashboard.insights.meta', { count: insights.length })}</span>
        </header>
        {insights.length === 0 ? (
          <p className="dsh-allclear"><CheckCircle2 size={17} aria-hidden="true" /><span>{t('dashboard.insights.clear')}</span></p>
        ) : (
          <div className="dsh-insight-list">
            {insights.map(item => (
              <article className={`dsh-insight dsh-insight--${item.tone}`} key={item.key}>
                <span className="dsh-insight__icon"><AlertTriangle size={17} aria-hidden="true" /></span>
                <div className="dsh-insight__copy"><strong>{item.title}</strong><span>{item.detail}</span></div>
                {item.to ? <Link to={item.to} className="dsh-link">{t('dashboard.insights.open')} <ArrowLeft size={14} /></Link> : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="dsh-analytics-grid">
        <section className="dsh-card dsh-panel" aria-labelledby="dsh-stage-title">
          <PanelHead id="dsh-stage-title" title={t('dashboard.stages.title')} meta={t('dashboard.stages.meta', { count: summary.activeTotal })} />
          {stageData.length === 0 ? <p className="dsh-empty">{t('dashboard.stages.empty')}</p> : (
            <div className="dsh-chart dsh-chart--stages" role="img" aria-label={t('dashboard.stages.chartLabel')}>
              <ResponsiveContainer width="100%" height={290}>
                <BarChart data={stageData} layout="vertical" margin={{ top: 8, right: 14, bottom: 4, left: 8 }}
                  onClick={event => {
                    const payload = (event as { activePayload?: { payload?: { stageId?: string } }[] } | null)?.activePayload?.[0]?.payload;
                    if (payload?.stageId) { setSelectedStage(payload.stageId); setSelectedUnit('all'); }
                  }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--as-hairline)" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" orientation={arabic ? 'right' : 'left'} width={arabic ? 120 : 104} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(value) => [formatNumber(Number(value)), t('dashboard.stages.members')]} />
                  <Bar dataKey="count" name={t('dashboard.stages.members')} fill="var(--as-primary)" radius={[0, 5, 5, 0]} cursor="pointer" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="dsh-chart-hint">{t('dashboard.stages.hint')}</p>
        </section>

        <section className="dsh-card dsh-panel" aria-labelledby="dsh-attendance-title">
          <PanelHead id="dsh-attendance-title" title={t('dashboard.attendance.title')}
            meta={attendanceRate === null ? t('dashboard.attendance.noData') : percent(attendanceRate, locale)} />
          {trendData.length === 0 ? (
            <div className="dsh-empty-state" role="status">
              <strong className="dsh-empty-state__title">{t(summary.attendance.meetingsCount === 0 ? 'dashboard.attendance.noMeetingsTitle' : 'dashboard.attendance.empty')}</strong>
              <p className="dsh-empty-state__detail">{summary.attendance.meetingsCount === 0 ? t('dashboard.attendance.noMeetings') : t('dashboard.attendance.noMatchingRecords')}</p>
            </div>
          ) : (
            <div className="dsh-chart" role="img" aria-label={t('dashboard.attendance.chartLabel')}>
              <ResponsiveContainer width="100%" height={270}>
                <LineChart data={trendData} margin={{ top: 12, right: 16, bottom: 2, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--as-hairline)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={12} />
                  <YAxis domain={[0, 100]} tickFormatter={value => `${value}%`} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(value) => [`${formatNumber(Number(value))}%`, t('dashboard.attendance.rate')]} />
                  <Line type="monotone" dataKey="ratePercent" name={t('dashboard.attendance.rate')} stroke="var(--as-primary)"
                    strokeWidth={3} dot={{ r: 3, fill: 'var(--as-primary)' }} activeDot={{ r: 5 }} connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="dsh-chart-hint">{t('dashboard.attendance.definition', {
            present: formatNumber(attendanceTotals.present), late: formatNumber(attendanceTotals.late),
            absent: formatNumber(attendanceTotals.absent), unrecorded: formatNumber(attendanceTotals.unrecorded),
          })}</p>
        </section>

        <section className="dsh-card dsh-panel" aria-labelledby="dsh-unit-title">
          <PanelHead id="dsh-unit-title" title={t('dashboard.units.title')} meta={t('dashboard.units.meta', { count: unitData.length })} />
          {unitData.length === 0 ? (
            <div className="dsh-empty-state" role="status">
              <strong className="dsh-empty-state__title">{t('dashboard.units.empty')}</strong>
              <p className="dsh-empty-state__detail">{summary.attendance.meetingsCount === 0 ? t('dashboard.attendance.noMeetings') : t('dashboard.attendance.noMatchingRecords')}</p>
            </div>
          ) : (
            <div className="dsh-chart" role="img" aria-label={t('dashboard.units.chartLabel')}>
              <ResponsiveContainer width="100%" height={270}>
                <BarChart data={unitData.slice(0, 10)} layout="vertical" margin={{ top: 8, right: 14, bottom: 4, left: 8 }}
                  onClick={event => {
                    const payload = (event as { activePayload?: { payload?: { unitId?: string } }[] } | null)?.activePayload?.[0]?.payload;
                    if (payload?.unitId) setSelectedUnit(payload.unitId);
                  }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--as-hairline)" />
                  <XAxis type="number" domain={[0, 100]} tickFormatter={value => `${value}%`} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" orientation={arabic ? 'right' : 'left'} width={arabic ? 120 : 104} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(value) => [`${formatNumber(Number(value))}%`, t('dashboard.attendance.rate')]} />
                  <Bar dataKey="ratePercent" name={t('dashboard.attendance.rate')} fill="var(--as-primary)" radius={[0, 5, 5, 0]} cursor="pointer" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="dsh-chart-hint">{t('dashboard.units.hint')}</p>
        </section>

        <section className="dsh-card dsh-panel" aria-labelledby="dsh-activities-title">
          <PanelHead id="dsh-activities-title" title={t('dashboard.activities.title')}
            action={<Link className="dsh-link" to="/admin/activities">{t('dashboard.upcoming.all')} <ArrowLeft size={14} /></Link>} />
          {activityData.length === 0 ? <p className="dsh-empty">{t('dashboard.activities.empty')}</p> : (
            <div className="dsh-chart" role="img" aria-label={t('dashboard.activities.chartLabel')}>
              <ResponsiveContainer width="100%" height={270}>
                <BarChart data={activityData} margin={{ top: 8, right: 12, bottom: 28, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--as-hairline)" />
                  <XAxis dataKey="name" interval={0} height={42} tickMargin={6} tickFormatter={value => { const label = String(value); return label.length > 9 ? `${label.slice(0, 9)}…` : label; }} tick={{ fontSize: 9 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(value, name) => [formatNumber(Number(value)), name]} />
                  <Legend />
                  <Bar dataKey="registered" name={t('dashboard.activities.registered')} fill="var(--as-primary)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="capacity" name={t('dashboard.activities.capacity')} fill="var(--as-gold)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="dsh-chart-hint">{t('dashboard.activities.hint')}</p>
        </section>
      </div>

      <div className="dsh-bottom-grid">
        <section className="dsh-card dsh-panel" aria-labelledby="dsh-attendance-breakdown-title">
          <PanelHead id="dsh-attendance-breakdown-title" title={t('dashboard.attendanceBreakdown.title')}
            meta={t('dashboard.attendanceBreakdown.meta')} />
          {attendanceTotals.eligible === 0 ? (
            <div className="dsh-empty-state" role="status">
              <strong className="dsh-empty-state__title">{t(summary.attendance.meetingsCount === 0 ? 'dashboard.attendance.noMeetingsTitle' : 'dashboard.attendanceBreakdown.empty')}</strong>
              <p className="dsh-empty-state__detail">{summary.attendance.meetingsCount === 0 ? t('dashboard.attendance.noMeetings') : t('dashboard.attendance.noMatchingRecords')}</p>
            </div>
          ) : (
            <div className="dsh-breakdown">
              <div className="dsh-breakdown__track" role="img" aria-label={t('dashboard.attendanceBreakdown.chartLabel')}>
                <span className="dsh-breakdown__segment dsh-breakdown__segment--present" style={{ width: `${100 * attendanceTotals.present / attendanceTotals.eligible}%` }} />
                <span className="dsh-breakdown__segment dsh-breakdown__segment--late" style={{ width: `${100 * attendanceTotals.late / attendanceTotals.eligible}%` }} />
                <span className="dsh-breakdown__segment dsh-breakdown__segment--absent" style={{ width: `${100 * attendanceTotals.absent / attendanceTotals.eligible}%` }} />
                <span className="dsh-breakdown__segment dsh-breakdown__segment--excused" style={{ width: `${100 * attendanceTotals.excused / attendanceTotals.eligible}%` }} />
                <span className="dsh-breakdown__segment dsh-breakdown__segment--unrecorded" style={{ width: `${100 * attendanceTotals.unrecorded / attendanceTotals.eligible}%` }} />
              </div>
              <div className="dsh-breakdown__legend">
                {[
                  ['present', t('dashboard.attendanceBreakdown.present'), attendanceTotals.present],
                  ['late', t('dashboard.attendanceBreakdown.late'), attendanceTotals.late],
                  ['absent', t('dashboard.attendanceBreakdown.absent'), attendanceTotals.absent],
                  ['excused', t('dashboard.attendanceBreakdown.excused'), attendanceTotals.excused],
                  ['unrecorded', t('dashboard.attendanceBreakdown.unrecorded'), attendanceTotals.unrecorded],
                ].map(([key, label, value]) => (
                  <div className="dsh-breakdown__item" key={String(key)}>
                    <span className={`dsh-breakdown__dot dsh-breakdown__dot--${key}`} />
                    <span>{label}</span>
                    <bdi>{formatNumber(Number(value))}</bdi>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="dsh-chart-hint">{t('dashboard.attendanceBreakdown.note')}</p>
        </section>
        <section className="dsh-card dsh-panel" aria-labelledby="dsh-task-title">
          <PanelHead id="dsh-task-title" title={t('dashboard.tasks.title')} />
          <div className="dsh-progress-metrics">
            <Metric value={summary.tasks.open} label={t('dashboard.tasks.openCount')} />
            <Metric value={summary.tasks.overdue} label={t('dashboard.tasks.overdue')} tone={summary.tasks.overdue > 0 ? 'danger' : 'normal'} />
          </div>
          <p className="dsh-chart-hint">{t('dashboard.tasks.note', { total: formatNumber(summary.tasks.totalVisible) })}</p>
        </section>
      </div>

      <WhoIsOnline />

      <section className="dsh-card dsh-panel dsh-upcoming" aria-labelledby="dsh-next-title">
        <PanelHead id="dsh-next-title" title={t('dashboard.upcoming.title')}
          action={<Link className="dsh-link" to="/admin/activities">{t('dashboard.upcoming.all')} <ArrowLeft size={14} /></Link>} />
        {summary.upcoming.length === 0 ? <p className="dsh-empty">{t('dashboard.upcoming.empty')}</p> : (
          <ul className="dsh-list">
            {summary.upcoming.map(activity => (
              <li key={activity.activityId}>
                <span className={`ac-status ac-status--${activity.status}`}>{t(`activities.status.${activity.status}`)}</span>
                <span className="dsh-list__title">{arabic ? activity.titleAr : activity.titleEn ?? activity.titleAr}</span>
                <span className="dsh-list__date">{formatDate(activity.startsAt, arabic ? 'ar' : 'en')}</span>
                <span className="dsh-list__fill"><bdi>{formatNumber(activity.registered)}</bdi><span className="dsh-list__sep"> / </span><bdi>{activity.capacity ? formatNumber(activity.capacity) : '—'}</bdi></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="dsh-foot">{t('dashboard.foot', { weeks: 12 })}</p>
    </>
  );
}

function Kpi({ icon, label, value, note, hero = false }: { icon: ReactNode; label: string; value: string; note: string; hero?: boolean }) {
  return (
    <article className={`dsh-card dsh-kpi${hero ? ' dsh-kpi--hero' : ''}`}>
      <div className="dsh-kpi__label">{icon}{label}</div>
      <div className={hero ? 'dsh-hero' : 'dsh-kpi__body'}>
        <div className={hero ? 'dsh-arch' : 'dsh-kpi__value'}><b>{value}</b></div>
        {hero ? <span className="dsh-hero__unit">{note}</span> : null}
      </div>
      {!hero ? <p className="dsh-kpi__note">{note}</p> : null}
    </article>
  );
}

function PanelHead({ id, title, meta, action }: { id: string; title: string; meta?: string; action?: ReactNode }) {
  return <header className="dsh-panel__head"><h2 id={id}>{title}</h2>{action ?? (meta ? <span className="dsh-panel__meta">{meta}</span> : null)}</header>;
}

function Metric({ value, label, tone = 'normal' }: { value: number; label: string; tone?: 'normal' | 'danger' }) {
  return <div className={`dsh-metric${tone === 'danger' ? ' dsh-metric--danger' : ''}`}><strong>{formatNumber(value)}</strong><span>{label}</span></div>;
}
