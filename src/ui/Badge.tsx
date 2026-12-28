import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'gold';

/** A status word, not a button: colour plus the word itself, so the meaning survives a greyscale screen. */
export function Badge({ tone = 'neutral', plain = false, children }: { tone?: BadgeTone; plain?: boolean; children: ReactNode }) {
  const toneClass = tone === 'neutral' ? '' : `as-badge--${tone}`;
  return <span className={['as-badge', toneClass, plain ? 'as-badge--plain' : ''].filter(Boolean).join(' ')}>{children}</span>;
}
