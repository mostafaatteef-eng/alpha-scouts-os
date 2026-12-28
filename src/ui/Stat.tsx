import type { ReactNode } from 'react';

export interface StatProps {
  label: string;
  value: ReactNode;
  meta?: ReactNode;
  accent?: boolean;
  icon?: ReactNode;
}

/**
 * One number with its label and, where it exists, the sentence that says what the number counts.
 * The value is `bdi` so a figure inside an RTL sentence keeps its own direction.
 */
export function Stat({ label, value, meta, accent = false, icon }: StatProps) {
  return (
    <div className={`as-metric ${accent ? 'as-metric--accent' : ''}`.trim()}>
      <div className="as-metric__label as-row" style={{ justifyContent: 'space-between' }}>
        <span>{label}</span>
        {icon}
      </div>
      <div className="as-metric__value"><bdi>{value}</bdi></div>
      {meta ? <div className="as-metric__meta">{meta}</div> : null}
    </div>
  );
}
