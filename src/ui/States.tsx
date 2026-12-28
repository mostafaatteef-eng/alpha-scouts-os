import type { ReactNode } from 'react';

export function EmptyState({ icon, title, body, actions }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="as-state" role="status">
      {icon ? <div className="as-state__icon" aria-hidden="true">{icon}</div> : null}
      <p className="as-state__title">{title}</p>
      {body ? <p className="as-state__body">{body}</p> : null}
      {actions ? <div className="as-state__actions">{actions}</div> : null}
    </div>
  );
}

/** A failure the person can act on: what happened, and the one control that tries again. */
export function ErrorState({ title, body, action }: { title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="as-state as-state--error" role="alert">
      <div className="as-state__icon" aria-hidden="true">!</div>
      <p className="as-state__title">{title}</p>
      {body ? <p className="as-state__body">{body}</p> : null}
      {action ? <div className="as-state__actions">{action}</div> : null}
    </div>
  );
}

/** Reserves the shape of what is coming, so the page does not jump when it lands. */
export function Skeleton({ rows = 3, variant = 'row' }: { rows?: number; variant?: 'row' | 'card' | 'line' }) {
  return (
    <div className="as-stack" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={variant === 'card' ? 'as-skel as-skel--card' : variant === 'line' ? 'as-skel as-skel--line' : 'as-skel as-skel--row'} />
      ))}
    </div>
  );
}
