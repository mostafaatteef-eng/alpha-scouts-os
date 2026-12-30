import type { ReactElement } from 'react';

import './empty-state.css';

/**
 * An empty screen, drawn rather than sighed at.
 *
 * Every list in the product had its own answer to "there is nothing here yet": a grey glyph and a sentence in one
 * screen, a bare paragraph in another, a dashed box in a third. The first thing a new centre sees was the least
 * considered thing in the product.
 *
 * The marks are drawn, not imported: a tent and its flag for a unit with nobody in it, a ruled sheet and a coin for
 * money with no entries, a calendar with one day marked for a week with nothing on it. One stroke weight, one grid,
 * the palette's own ink, and no character — nothing here needs a face to explain itself.
 */
export type EmptyMark = 'roster' | 'ledger' | 'calendar';

const MARK_VIEWBOX = '0 0 96 72';

function Roster() {
  return (
    <svg className="es-mark" viewBox={MARK_VIEWBOX} role="img" aria-hidden="true">
      <path d="M6 58h84" />
      <path d="M20 58 46 20l26 38" />
      <path d="M46 20v-9" />
      <path d="M46 11h16l-4 5 4 5H46" className="es-mark__accent" />
      <path d="M38 58l8-13 8 13" />
    </svg>
  );
}

function Ledger() {
  return (
    <svg className="es-mark" viewBox={MARK_VIEWBOX} role="img" aria-hidden="true">
      <path d="M24 10h40a4 4 0 0 1 4 4v44a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" />
      <path d="M30 24h20" />
      <path d="M30 34h28" />
      <path d="M30 44h16" />
      <circle cx="66" cy="50" r="10" className="es-mark__accent" />
      <path d="M66 45v10" className="es-mark__accent" />
    </svg>
  );
}

function Calendar() {
  return (
    <svg className="es-mark" viewBox={MARK_VIEWBOX} role="img" aria-hidden="true">
      <path d="M18 18h60a4 4 0 0 1 4 4v36a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4z" />
      <path d="M14 30h68" />
      <path d="M30 12v10M66 12v10" />
      <path d="M40 42h10v10H40z" className="es-mark__accent" />
    </svg>
  );
}

const MARKS: Record<EmptyMark, () => ReactElement> = { roster: Roster, ledger: Ledger, calendar: Calendar };

export function EmptyState({
  mark,
  title,
  hint,
  action,
}: {
  mark: EmptyMark;
  title: string;
  hint?: string;
  action?: { label: string; onClick?: () => void; href?: string };
}) {
  const Mark = MARKS[mark];
  return (
    <div className="es">
      <Mark />
      <p className="es-title">{title}</p>
      {hint && <p className="es-hint">{hint}</p>}
      {action &&
        (action.href ? (
          <a className="es-action" href={action.href}>
            {action.label}
          </a>
        ) : (
          <button type="button" className="es-action" onClick={action.onClick}>
            {action.label}
          </button>
        ))}
    </div>
  );
}
