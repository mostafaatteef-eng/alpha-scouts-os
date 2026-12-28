import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type Tone = 'info' | 'success' | 'warning' | 'danger';
interface ToastItem { id: number; tone: Tone; title: string; body?: string }

const ToastContext = createContext<(tone: Tone, title: string, body?: string) => void>(() => {});

export function useToast() { return useContext(ToastContext); }

/** Notifications in one place, announced politely and dismissible; never the only place a change is visible. */
export function ToastHost({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((tone: Tone, title: string, body?: string) => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current, { id, tone, title, body }]);
    window.setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 6000);
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="as-toaster" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`as-toast as-toast--${item.tone}`} role="status">
            <div>
              <p className="as-toast__title">{item.title}</p>
              {item.body ? <p className="as-sm as-muted">{item.body}</p> : null}
            </div>
            <button type="button" className="as-toast__close" onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))} aria-label={t('actions.close')}>✕</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
