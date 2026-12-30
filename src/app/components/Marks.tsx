import './marks.css';

/**
 * The small drawn marks the lists, the badges and the dossier were missing.
 *
 * Everything here is drawn on the same grid as the empty-state marks: one stroke weight (1.6 at 96, 1.3 at 16), round
 * caps and joins, the palette's own ink, and gold only where the mark states an achievement. No character, no face,
 * no gradient. A mark is a fact about a row, so it has to read at 16px before it reads at 32.
 */

export type BadgeState = 'earned' | 'partial' | 'locked';

/** The badge itself: a disc and a ribbon. Earned is filled, partial carries the share it has, locked is an outline. */
export function BadgeMark({ state, label }: { state: BadgeState; label?: string }) {
  return (
    <svg className={`mk-badge mk-badge--${state}`} viewBox="0 0 40 44" role={label ? 'img' : undefined} aria-hidden={label ? undefined : true}>
      {label ? <title>{label}</title> : null}
      <path className="mk-badge__ribbon" d="M15 28 12 41l8-4 8 4-3-13" />
      <circle className="mk-badge__disc" cx="20" cy="17" r="12" />
      {state === 'earned' && (
        <path className="mk-badge__star" d="M20 11.6l1.8 3.9 4.3.5-3.2 3 .9 4.2-3.8-2.1-3.8 2.1.9-4.2-3.2-3 4.3-.5z" />
      )}
      {/* Half the disc, twelve to six: the mark says «in progress», it does not measure how far. */}
      {state === 'partial' && <path className="mk-badge__share" d="M20 9a8 8 0 0 1 0 16" />}
      {state === 'locked' && (
        <>
          <rect className="mk-badge__lock" x="16.4" y="16.2" width="7.2" height="6" rx="1.3" />
          <path className="mk-badge__lock" d="M17.8 16.2v-2a2.2 2.2 0 0 1 4.4 0v2" />
        </>
      )}
    </svg>
  );
}

export type TrendPoint = { label: string; done: number; total: number };

/**
 * The share of the room that was recorded in each of the last meetings, oldest on the right.
 *
 * Every bar is a real meeting: the label is its date, the height is recorded members over the members on the roll that
 * day. The component draws nothing if it is given fewer than two meetings, because one bar is not a trend.
 */
export function AttendanceTrend({ points, label }: { points: TrendPoint[]; label: string }) {
  const width = 240;
  const height = 84;
  const gap = 8;
  const barWidth = (width - gap * (points.length - 1)) / points.length;
  return (
    <svg className="mk-trend" viewBox={`0 0 ${width} ${height + 20}`} role="img" aria-label={label}>
      <line className="mk-trend__base" x1="0" y1={height} x2={width} y2={height} />
      {points.map((point, index) => {
        const share = point.total > 0 ? Math.max(0, Math.min(1, point.done / point.total)) : 0;
        const barHeight = Math.max(2, share * (height - 6));
        const x = width - barWidth - index * (barWidth + gap);
        const latest = index === points.length - 1;
        return (
          <g key={point.label}>
            <rect
              className={latest ? 'mk-trend__bar mk-trend__bar--latest' : 'mk-trend__bar'}
              x={x}
              y={height - barHeight}
              width={barWidth}
              height={barHeight}
              rx="2"
            />
            <text className="mk-trend__label" x={x + barWidth / 2} y={height + 14} textAnchor="middle">{point.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export type MemberStatusState = 'applicant' | 'active' | 'suspended' | 'alumni' | 'withdrawn';

/** The member's state in a table row: a shape first, so the column still reads when the colour does not. */
export function MemberStatusMark({ state }: { state: MemberStatusState }) {
  return (
    <svg className={`mk-status mk-status--${state}`} viewBox="0 0 16 16" aria-hidden="true">
      {state === 'active' && <path d="M3.4 8.5 6.4 11.4 12.7 4.9" />}
      {state === 'applicant' && (
        <>
          <circle cx="8" cy="8" r="5.7" />
          <path d="M8 4.6v3.7l2.3 1.5" />
        </>
      )}
      {state === 'suspended' && <path d="M6.2 4.8v6.4M9.8 4.8v6.4" />}
      {state === 'alumni' && (
        <>
          <circle cx="8" cy="8" r="5.7" />
          <path d="M5.2 8.3 7.2 10.3 10.9 6" />
        </>
      )}
      {state === 'withdrawn' && <path d="M4.4 8h7.2" />}
    </svg>
  );
}

export type RollState = 'present' | 'absent' | 'excused' | 'late';

/** The register's four answers as marks, so a column of rows can be read without reading the words. */
export function RollMark({ state }: { state: RollState }) {
  return (
    <svg className={`mk-roll mk-roll--${state}`} viewBox="0 0 16 16" aria-hidden="true">
      {state === 'present' && <path d="M3.4 8.5 6.4 11.4 12.7 4.9" />}
      {state === 'absent' && <path d="M4.3 4.3 11.7 11.7M11.7 4.3 4.3 11.7" />}
      {state === 'excused' && (
        <>
          <circle cx="8" cy="8" r="5.7" />
          <path d="M4.4 11.6 11.6 4.4" />
        </>
      )}
      {state === 'late' && (
        <>
          <circle cx="8" cy="8" r="5.7" />
          <path d="M8 4.6v3.7l2.3 1.5" />
        </>
      )}
    </svg>
  );
}

/** How much of the room answered: one arc, one figure, and the count it is a share of. */
export function QuorumRing({ done, total }: { done: number; total: number }) {
  const share = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
  const circumference = 2 * Math.PI * 40;
  return (
    <div className="mk-ring">
      <svg className="mk-ring__art" viewBox="0 0 96 96" aria-hidden="true">
        <circle className="mk-ring__track" cx="48" cy="48" r="40" />
        <circle
          className="mk-ring__arc"
          cx="48"
          cy="48"
          r="40"
          transform="rotate(-90 48 48)"
          strokeDasharray={`${(circumference * share).toFixed(1)} ${circumference.toFixed(1)}`}
        />
      </svg>
      <span className="mk-ring__figure" dir="ltr">{Math.round(share * 100)}%</span>
    </div>
  );
}
