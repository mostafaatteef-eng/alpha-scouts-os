import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export interface TabItem {
  key: string;
  label: ReactNode;
  to: string;
  count?: number;
}

/**
 * The area tab strip. A tab here is a route, so it is a link with aria-current, not a button that fakes a page:
 * the URL is the state, the browser's back button works, and a middle-click opens a new tab.
 */
export function Tabs({ items, current, label }: { items: TabItem[]; current: string; label: string }) {
  return (
    <nav className="as-tabs" aria-label={label}>
      {items.map((item) => {
        const active = item.key === current;
        return (
          <Link key={item.key} to={item.to} className="as-tab" aria-current={active ? 'page' : undefined}>
            {item.label}
            {typeof item.count === 'number' ? <span className="as-tab__count as-num">{item.count}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
