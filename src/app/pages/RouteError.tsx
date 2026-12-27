import { useTranslation } from 'react-i18next';
import { clearChunkRecovery, isStaleChunkFailure } from '../chunkRecovery';
import './route-error.css';

/**
 * The screen a route shows when it cannot be drawn at all. There are two reasons it can appear, and they need
 * different words: a chunk that a deploy removed while this page was open (reload fixes it), and a bug in the screen
 * itself (reloading cannot fix it, and saying "a new version is live" hides the bug from the person and from whoever
 * they report it to). `isStaleChunkFailure` decides which one we are looking at.
 *
 * It is deliberately a real screen and not the router's default: that one is English, names a file, and offers
 * nothing to press. This one says what happened in the person's language and gives them the one action that
 * fixes it. The reload is asked for, not automatic, so nothing loops: pressing it also forgets the automatic
 * reload that already happened, which lets the next stale chunk reload itself again.
 */
export function RouteError() {
  const { t } = useTranslation();
  const stale = isStaleChunkFailure();
  const reload = () => {
    clearChunkRecovery();
    window.location.reload();
  };
  return (
    <div className="re-page">
      <div className="re-card as-state" role="alert">
        <div className="as-state__title">{t(stale ? 'shell.staleTitle' : 'shell.errorTitle')}</div>
        <p className="as-state__body">{t(stale ? 'shell.staleBody' : 'shell.errorBody')}</p>
        <button className="as-btn as-btn--primary" type="button" onClick={reload}>
          {t('shell.staleAction')}
        </button>
      </div>
    </div>
  );
}
