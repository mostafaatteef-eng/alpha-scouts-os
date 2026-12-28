import { Fragment } from 'react';
import { Link } from 'react-router-dom';

export interface Crumb { label: string; to?: string }

/** The way back up. The last crumb is the current page and is not a link. */
export function Breadcrumbs({ items, label }: { items: Crumb[]; label: string }) {
  return (
    <nav className="as-breadcrumbs" aria-label={label}>
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <Fragment key={`${item.label}-${index}`}>
            {item.to && !last ? <Link to={item.to}>{item.label}</Link> : <span aria-current={last ? 'page' : undefined}>{item.label}</span>}
            {!last ? <span className="as-breadcrumbs__sep" aria-hidden="true">/</span> : null}
          </Fragment>
        );
      })}
    </nav>
  );
}
