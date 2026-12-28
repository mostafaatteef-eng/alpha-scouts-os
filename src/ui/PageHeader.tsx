import type { ReactNode } from 'react';

/** The screen's one heading, its subtitle, and the actions that belong to it — never repeated inside the body. */
export function PageHeader({ title, subtitle, actions, breadcrumbs, id = 'page-title' }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; breadcrumbs?: ReactNode; id?: string }) {
  return (
    <header className="as-pagehead">
      <div className="as-pagehead__text">
        {breadcrumbs}
        <h1 id={id} className="as-pagehead__title">{title}</h1>
        {subtitle ? <p className="as-pagehead__sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="as-pagehead__actions">{actions}</div> : null}
    </header>
  );
}
