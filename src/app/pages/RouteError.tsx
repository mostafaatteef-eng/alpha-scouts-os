import { useTranslation } from 'react-i18next';
import { clearChunkRecovery } from '../chunkRecovery';
import './route-error.css';

/**
 * The screen a route shows when it cannot be drawn at all — in practice, a chunk that a deploy removed while
 * this page was open.
 *
 * It is deliberately a real screen and not the router's default: that one is English, names a file, and offers
 * nothing to press. This one says what happened in the person's language and gives them the one action that
 * fixes it. The reload is asked for, not automatic, so nothing loops: pressing it also forgets the automatic
 * reload that already happened, which lets the next stale chunk reload itself again.
 */
export function RouteError() {
  const { t } = useTranslation();
  const reload = () => {
    clearChunkRecovery();
    window.location.reload();
  };
  return (
    <div className="re-page">
      <div className="re-card as-state" role="alert">
        <div className="as-state__title">{t('shell.staleTitle')}</div>
        <p className="as-state__body">{t('shell.staleBody')}</p>
        <button className="as-btn as-btn--primary" type="button" onClick={reload}>
          {t('shell.staleAction')}
        </button>
      </div>
    </div>
  );
}
