import { useState } from 'react';
import { formatNumber } from '../core/format';
import './exec.css';

/**
 * Executive dashboard — the reference screen for the product's visual direction.
 *
 * Every number in `docs/design/DASHBOARD-SPEC.md` is applied here and nowhere else yet: five type
 * sizes (12/14/20/28/40), three weights (400/500/600), the 4-based space scale, three named
 * elevation levels, and the 44/36 row heights. The chart is a real one — an axis with ticks, a
 * target line, week labels and a highlighted current value — not a bar standing in for a chart.
 *
 * The data is synthetic and labelled as such in the footer. The period control really switches the
 * dataset; nothing else on the screen pretends to be interactive, because a control that does
 * nothing is the defect AGENTS.md rule 6 exists to prevent.
 */

const MONTH = [71, 74, 72, 78, 80, 77, 83, 85, 84, 86, 87, 88];
const SEASON = [64, 68, 71, 75, 79, 81, 84, 86, 88];
const TARGET = 90;

type Period = 'month' | 'season';

const KPIS = [
  { label: 'الأعضاء النشطون', value: 428, unit: 'من 500', delta: '+12', note: 'هذا الشهر', spark: [402, 405, 404, 409, 411, 410, 414, 417, 419, 421, 424, 428] },
  { label: 'نسبة الحضور', value: 88, unit: '٪', delta: '+3.4', note: 'نقطة عن الشهر الماضي', spark: [71, 74, 72, 78, 80, 77, 83, 85, 84, 86, 87, 88] },
  { label: 'طلبات بانتظار القرار', value: 17, unit: 'طلب', delta: '5', note: 'وصلت اليوم', down: false, spark: [9, 11, 10, 12, 14, 13, 15, 14, 16, 15, 16, 17] },
  { label: 'تحصيل الاشتراكات', value: 76, unit: '٪', delta: '-2.1', note: 'نقطة عن الشهر الماضي', down: true, spark: [82, 81, 83, 80, 79, 80, 78, 79, 77, 78, 77, 76] },
];

const STAGES = [
  { name: 'الأشبال', count: 128 },
  { name: 'الكشافة', count: 142 },
  { name: 'المتقدم', count: 84 },
  { name: 'الجوالة', count: 51 },
  { name: 'الرواد', count: 23 },
];

const TEAMS = [
  { name: 'فريق النور', lead: 'أ. منى سعيد', attendance: 74, trend: 'انخفاض', down: true },
  { name: 'فريق الفجر', lead: 'أ. كريم فؤاد', attendance: 79, trend: 'انخفاض', down: true },
  { name: 'فريق السلام', lead: 'أ. هدى مصطفى', attendance: 81, trend: 'ثابت', down: false },
  { name: 'فريق الأمل', lead: 'أ. طارق سمير', attendance: 83, trend: 'ارتفاع', down: false },
  { name: 'فريق النيل', lead: 'أ. سارة علي', attendance: 85, trend: 'ارتفاع', down: false },
];

const TASKS = [
  { title: '3 طلبات انضمام بانتظار المراجعة', meta: 'آخر طلب وصل قبل 20 دقيقة', action: 'راجع' },
  { title: 'كشف حضور الأسبوع 12 يحتاج اعتمادك', meta: 'فريقان لم يُغلقا الكشف بعد', action: 'اعتمد' },
  { title: 'ميزانية رحلة يناير تحتاج موافقتك', meta: 'طلب من قائد مجموعة الجوالة', action: 'افتح' },
  { title: 'تعيين قائد فريق الفجر ما زال فاضيًا', meta: 'الاعتماد موقوف من 3 أيام', action: 'عيّن' },
];

const NAV = ['لوحة المتابعة', 'الهيكل التنظيمي', 'الأعضاء', 'الفرق والوحدات', 'الحضور', 'البرامج', 'المالية', 'التقارير'];

const ICONS: Record<string, string> = {
  'لوحة المتابعة': 'M3 3h7v7H3zM14 3h7v4h-7zM14 10h7v11h-7zM3 13h7v8H3z',
  'الهيكل التنظيمي': 'M10 3h4v3h-4zM3 14h4v3H3zM10 14h4v3h-4zM17 14h4v3h-4zM11 6v3M5 14v-3h12v3',
  الأعضاء: 'M7 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM2 17c0-2.8 2.2-5 5-5s5 2.2 5 5M14 4a2.5 2.5 0 0 1 0 5M15 12c2.2.5 3.6 2.4 3.6 5',
  'الفرق والوحدات': 'M4 5h5v5H4zM11 10h5v5h-5zM6.5 10v3h4.5',
  الحضور: 'M4 4h12v14H4zM4 8h12M8 2v4M12 2v4M7 12h2M11 12h2',
  البرامج: 'M3 6h14v11H3zM8 6V4h4v2M3 11h14',
  المالية: 'M3 6h14v10H3zM3 9h14M6 13h3',
  التقارير: 'M5 3h7l3 3v11H5zM12 3v4h4M8 12h5M8 15h5',
};

function Spark({ values, down }: { values: number[]; down?: boolean }) {
  const w = 104;
  const h = 32;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((v, i) => {
    const x = w - (i / (values.length - 1)) * (w - 6) - 3;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const stroke = down ? 'var(--as-danger)' : 'var(--as-primary)';
  const last = points[points.length - 1].split(',');
  return (
    <svg className="x-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="اتجاه آخر 12 نقطة">
      <polyline points={points.join(' ')} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill={stroke} />
    </svg>
  );
}

function AttendanceChart({ series, labels }: { series: number[]; labels: string[] }) {
  const w = 760;
  const h = 260;
  const padTop = 16;
  const padBottom = 28;
  const gutter = 52;
  const plotH = h - padTop - padBottom;
  const plotW = w - gutter - 10;
  const yMin = 60;
  const yMax = 100;
  const y = (v: number) => padTop + (1 - (v - yMin) / (yMax - yMin)) * plotH;
  // RTL: the first week sits at the right edge, so time reads with the layout.
  const x = (i: number) => w - gutter - (i / (series.length - 1)) * plotW;
  const ticks = [60, 70, 80, 90, 100];
  const line = series.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${x(0).toFixed(1)},${y(yMin)} ${line} ${x(series.length - 1).toFixed(1)},${y(yMin)}`;
  const lastValue = series[series.length - 1];
  const lastX = x(series.length - 1);

  return (
    <svg className="x-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="نسبة الحضور الأسبوعية مقابل الهدف">
      <defs>
        <linearGradient id="att-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--as-primary)" stopOpacity="0.18" />
          <stop offset="100%" stopColor="var(--as-primary)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={10} x2={w - gutter} y1={y(t)} y2={y(t)} stroke="var(--as-hairline)" strokeWidth="1" />
          <text x={w - 10} y={y(t) + 4} textAnchor="end" className="x-tick" direction="ltr">{formatNumber(t)}%</text>
        </g>
      ))}
      <line x1={10} x2={w - gutter} y1={y(TARGET)} y2={y(TARGET)} stroke="var(--as-ink-3)" strokeWidth="1.5" strokeDasharray="5 4" />
      <text x={w - gutter - 6} y={y(TARGET) + 15} textAnchor="end" className="x-tick-ar">الهدف {formatNumber(TARGET)}٪</text>
      <polygon points={area} fill="url(#att-fill)" />
      <polyline points={line} fill="none" stroke="var(--as-primary)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {series.map((v, i) =>
        i === series.length - 1 ? null : <circle key={i} cx={x(i)} cy={y(v)} r="2.5" fill="var(--as-surface)" stroke="var(--as-primary)" strokeWidth="1.5" />,
      )}
      <circle cx={lastX} cy={y(lastValue)} r="5" fill="var(--as-gold)" stroke="var(--as-surface)" strokeWidth="2" />
      <g transform={`translate(${lastX + 12} ${y(lastValue) + 22})`}>
        <rect x="-4" y="-15" width="52" height="24" rx="6" fill="var(--as-ink)" />
        <text x="22" y="2" textAnchor="middle" className="x-label-chip">{formatNumber(lastValue)}٪</text>
      </g>
      {labels.map((label, i) =>
        i % 2 === 0 || i === labels.length - 1 ? (
          <text
            key={label}
            x={Math.min(Math.max(x(i), 16), w - 16)}
            y={h - 8}
            textAnchor="middle"
            direction="ltr"
            className="x-tick"
          >
            {label}
          </text>
        ) : null,
      )}
    </svg>
  );
}

export function ExecDashboard() {
  const [period, setPeriod] = useState<Period>('month');
  const series = period === 'month' ? MONTH : SEASON;
  const labels = series.map((_, i) => (period === 'month' ? `أ${formatNumber(i + 1)}` : `ش${formatNumber(i + 1)}`));
  const maxStage = Math.max(...STAGES.map((s) => s.count));

  return (
    <div className="x-page" dir="rtl">
      <header className="x-top">
        <div className="x-brand">
          <span className="x-mark" aria-hidden="true">أ</span>
          <div>
            <div className="x-brand-name">ألفا سكاوتس</div>
            <div className="x-brand-sub">نظام إدارة المجموعة</div>
          </div>
        </div>
        <div className="x-top-spacer" />
        <div className="x-who">
          <span className="x-avatar" aria-hidden="true">مأ</span>
          <div>
            <div className="x-who-name">مصطفى عاطف</div>
            <div className="x-who-role">مدير عام</div>
          </div>
        </div>
      </header>

      <div className="x-shell">
        <nav className="x-side" aria-label="التنقل الرئيسي">
          <div className="x-side-label">المجموعة</div>
          {NAV.map((item) => (
            <span key={item} className="x-nav-item" aria-current={item === 'لوحة المتابعة' ? 'page' : undefined}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d={ICONS[item]} />
              </svg>
              {item}
              {item === 'طلبات' ? <span className="x-count">17</span> : null}
            </span>
          ))}
          <div className="x-side-foot">
            <p>موسم 2026/2027</p>
            <p>الأسبوع 12 من 24</p>
          </div>
        </nav>

        <main className="x-main">
          <div className="x-head">
            <div>
              <h1 className="x-title2">
                <span className="x-title2__gold">لوحة المتابعة</span>
                <span className="x-title2__sub">موسم 2026/2027 · الأسبوع 12</span>
              </h1>
              <p className="x-sub">نظرة تنفيذية على الحضور والاشتراكات والطلبات — محدّثة اليوم 17:20</p>
              <svg className="x-squiggle" viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true">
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
            <div className="x-head-actions">
              <div className="x-seg" role="group" aria-label="الفترة">
                <button type="button" aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>هذا الشهر</button>
                <button type="button" aria-pressed={period === 'season'} onClick={() => setPeriod('season')}>الموسم</button>
              </div>
            </div>
          </div>

          <section className="x-kpis" aria-label="المؤشرات">
            {KPIS.map((kpi, index) => (
              <article key={kpi.label} className={`x-card x-kpi${index === 0 ? ' x-kpi--hero' : ' x-span-3'}`}>
                <div className="x-kpi-label">{kpi.label}</div>
                {index === 0 ? (
                  <div className="x-kpi-hero">
                    <div className="x-kpi-arch">
                      <b>{formatNumber(kpi.value)}</b>
                    </div>
                    <span className="x-kpi-arch-unit">{kpi.unit}</span>
                    <div className="x-kpi-foot">
                      <span className={`x-delta${kpi.down ? ' is-down' : ''}`}>
                        {kpi.down ? '▼' : '▲'} {kpi.delta}
                      </span>
                      {kpi.note}
                    </div>
                  </div>
                ) : (
                  <div className="x-kpi-value">
                    <b>{formatNumber(kpi.value)}</b>
                    <span>{kpi.unit}</span>
                  </div>
                )}
                {index === 0 ? null : (
                  <div className="x-kpi-foot">
                    <span className={`x-delta${kpi.down ? ' is-down' : ''}`}>
                      {kpi.down ? '▼' : '▲'} {kpi.delta}
                    </span>
                    {kpi.note}
                  </div>
                )}
                <Spark values={kpi.spark} down={kpi.down} />
              </article>
            ))}
          </section>

          <section className="x-grid">
            <article className="x-card x-span-8">
              <div className="x-panel-head">
                <h2 className="x-panel-title">الحضور الأسبوعي</h2>
                <span className="x-panel-note">نسبة الحاضرين من إجمالي المسجّلين</span>
              </div>
              <div className="x-legend">
                <span><i className="x-swatch" />الحضور الفعلي</span>
                <span><i className="x-swatch is-target" />الهدف</span>
              </div>
              <div className="x-panel-body">
                <div className="x-chart-wrap">
                  <AttendanceChart series={series} labels={labels} />
                </div>
              </div>
            </article>

            <article className="x-card x-span-4">
              <div className="x-panel-head">
                <h2 className="x-panel-title">الأعضاء حسب المرحلة</h2>
                <span className="x-panel-note">428 عضوًا</span>
              </div>
              <div className="x-panel-body">
                <div className="x-stage">
                  {STAGES.map((stage) => (
                    <div key={stage.name} className="x-stage-row">
                      <span className="x-stage-name">{stage.name}</span>
                      <span className="x-stage-track">
                        <span
                          className={`x-stage-fill${stage.count === maxStage ? '' : ' is-quiet'}`}
                          style={{ width: `${Math.round((stage.count / maxStage) * 100)}%` }}
                        />
                      </span>
                      <span className="x-stage-num">{formatNumber(stage.count)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="x-rule" />
              <div className="x-stage-total">
                <span className="x-stage-name">الإجمالي</span>
                <span className="x-stage-note">أكبر مرحلة: الكشافة — 33٪</span>
                <span className="x-stage-num">{formatNumber(428)}</span>
              </div>
            </article>
          </section>

          <section className="x-grid">
            <article className="x-card x-span-7">
              <div className="x-panel-head">
                <h2 className="x-panel-title">أقل الفرق حضورًا</h2>
                <span className="x-panel-note">هذا الشهر</span>
              </div>
              <table className="x-table">
                <thead>
                  <tr>
                    <th scope="col">الفريق</th>
                    <th scope="col" className="x-col-lead">القائد</th>
                    <th scope="col">الحضور</th>
                    <th scope="col">الاتجاه</th>
                  </tr>
                </thead>
                <tbody>
                  {TEAMS.map((team) => (
                    <tr key={team.name}>
                      <td className="x-strong">
                        <span className="x-team">
                          <span className={`x-arch-av${team.down ? ' is-gold' : ''}`} aria-hidden="true">
                            {team.name.replace('فريق ', '').replace(/^ال/, '').slice(0, 1)}
                          </span>
                          {team.name}
                        </span>
                      </td>
                      <td className="x-muted x-col-lead">{team.lead}</td>
                      <td>
                        <span className="x-meter">
                          <span className="x-meter-track">
                            <span className={`x-meter-fill${team.attendance < 80 ? ' is-low' : ''}`} style={{ width: `${team.attendance}%` }} />
                          </span>
                          <span className="x-num">{formatNumber(team.attendance)}٪</span>
                        </span>
                      </td>
                      <td>
                        <span className="x-trend">{team.down ? '▼' : team.trend === 'ثابت' ? '—' : '▲'} {team.trend}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>

            <article className="x-card x-span-5">
              <div className="x-panel-head">
                <h2 className="x-panel-title">بانتظار قرارك</h2>
                <span className="x-panel-note">4 عناصر</span>
              </div>
              <ul className="x-tasks">
                {TASKS.map((task) => (
                  <li key={task.title}>
                    <span className="x-task-icon" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <path d="M4 10.5l4 4 8-9" />
                      </svg>
                    </span>
                    <span className="x-task-body">
                      <p className="x-task-title">{task.title}</p>
                      <p className="x-task-meta">{task.meta}</p>
                    </span>
                    <button type="button" className="x-task-btn">{task.action}</button>
                  </li>
                ))}
              </ul>
            </article>
          </section>

          <div className="x-foot">
            <span>بيانات تجريبية لمرجع التصميم — ليست بيانات أعضاء حقيقيين</span>
            <span className="x-dot" />
            <span>آخر مزامنة 17:20</span>
          </div>
        </main>
      </div>
    </div>
  );
}
