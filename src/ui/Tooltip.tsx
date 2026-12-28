import type { ReactNode } from 'react';

/** A label for an icon-only control: visible on hover and on keyboard focus, never the only name of the control. */
export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="as-tip">
      {children}
      <span className="as-tip__bubble" role="tooltip">{text}</span>
    </span>
  );
}
