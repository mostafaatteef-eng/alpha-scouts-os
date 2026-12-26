import { useTranslation } from 'react-i18next';
import { PORTALS, type PortalId } from '../portals';

const CARDS = [
  { key: 'designSystemReady', badge: 'PASS', tone: 'success' },
  { key: 'backendNotConfigured', badge: 'BLOCKED', tone: 'warning' },
  { key: 'databaseUnverified', badge: 'FAIL', tone: 'danger' },
] as const;

/**
 * Honest status page. No operational figure is shown because no backend is
 * connected and no member data exists: rendering a number here would be an
 * invented statistic (AGENTS.md rule 7).
 */
export function PortalHome({ portal }: { portal: PortalId }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="as-pagehead">
        <div className="as-pagehead__text">
          <h1 className="as-h1">{t(PORTALS[portal].labelKey)}</h1>
          <span className="as-sm as-muted">{t('page.subtitle')}</span>
        </div>
        <span className="as-synthetic">{t('app.synthetic')}</span>
      </div>

      <p className="as-sm as-muted" data-testid="stage-note">{t('shell.stageNote')}</p>

      <div className="as-grid-2">
        {CARDS.map((card) => (
          <section className="as-card" key={card.key}>
            <div className="as-card__head">
              <h2 className="as-h2">{t(`status.${card.key}`)}</h2>
              <span className={`as-badge as-badge--${card.tone}`}>{card.badge}</span>
            </div>
            <div className="as-card__body">
              <p className="as-sm as-muted">{t(`status.${card.key}Body`)}</p>
            </div>
          </section>
        ))}
        <section className="as-card">
          <div className="as-card__head">
            <h2 className="as-h2">{t('states.empty')}</h2>
            <span className="as-badge as-badge--plain">EMPTY STATE</span>
          </div>
          <div className="as-card__body">
            <p className="as-sm as-muted">{t('states.emptyBody')}</p>
          </div>
        </section>
      </div>

      <p className="as-xs as-faint">{t('shell.scopeNote')}</p>
    </>
  );
}
