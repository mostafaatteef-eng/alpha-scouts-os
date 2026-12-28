import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * A panel from the inline edge. Escape closes it, focus moves into it, the scrim is a real element, and a closed
 * drawer renders nothing — so it has no hidden controls in the document.
 */
export function Drawer({ open, title, onClose, children, footer }: { open: boolean; title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    panel.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="as-scrim" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="as-drawer" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1} ref={panel}>
        <div className="as-row" style={{ justifyContent: 'space-between' }}>
          <h2 className="as-h3">{title}</h2>
          <button type="button" className="as-btn as-btn--quiet as-btn--sm" onClick={onClose} aria-label={t('actions.close')}>✕</button>
        </div>
        <div className="as-stack">{children}</div>
        {footer ? <div className="as-dialog__actions">{footer}</div> : null}
      </div>
    </div>
  );
}
