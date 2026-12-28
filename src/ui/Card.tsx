import type { HTMLAttributes, ReactNode } from 'react';

export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`as-card ${className ?? ''}`.trim()} {...rest}>{children}</div>;
}

export function CardHead({ title, actions, id }: { title: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <div className="as-card__head">
      <h2 id={id} className="as-h3">{title}</h2>
      {actions ? <div className="as-row">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`as-card__body ${className ?? ''}`.trim()} {...rest}>{children}</div>;
}
