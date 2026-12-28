import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** The last question before something irreversible: the confirming button carries the verb, not "OK". */
export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onCancel, busy = false, danger = false }: {
  open: boolean; title: ReactNode; body?: ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void; busy?: boolean; danger?: boolean;
}) {
  const { t } = useTranslation();
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="as-scrim" onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div className="as-dialog as-dialog--confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 className="as-dialog__title" id="confirm-title">{title}</h2>
        {body ? <p className="as-dialog__sub">{body}</p> : null}
        <div className="as-dialog__actions">
          <button type="button" className="as-btn as-btn--quiet" onClick={onCancel} disabled={busy}>{t('actions.cancel')}</button>
          <button ref={confirmRef} type="button" className={`as-btn ${danger ? 'as-btn--danger' : 'as-btn--primary'}`} onClick={onConfirm} disabled={busy} aria-busy={busy || undefined}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
