import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getAuthProvider } from '../../core/auth';
import { getMembersRepository } from '../../core/members';
import { getOrgRepository } from '../../core/org';
import { formatNumber } from '../../core/format';
import { PORTALS, type PortalId } from '../portals';

interface Live {
  configured: boolean;
  signedIn: boolean;
  sections: number;
  units: number;
  members: number;
  undefinedPosts: number;
  readable: boolean;
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; live: Live }
  /** No backend configured at all in this build. */
  | { kind: 'not_configured' }
  /** Configured, but the read failed or the session is missing: say that, not "no backend". */
  | { kind: 'unreadable'; reason: 'no_session' | 'error' };

/**
 * Portal home.
 *
 * Every figure here is measured when the page loads: the connection state, the session,
 * and the counts the signed-in user is allowed to read. Nothing is a hard-coded status
 * card, because a card that always says FAIL teaches people to distrust the numbers next
 * to it (AGENTS.md rule 7).
 */
export function PortalHome({ portal }: { portal: PortalId }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    const auth = getAuthProvider();
    const orgRepo = getOrgRepository();
    const membersRepo = getMembersRepository();

    if (!orgRepo.isConfigured) {
      setState({ kind: 'not_configured' });
      return;
    }

    void (async () => {
      const session = auth.isConfigured ? await auth.getSession() : null;
      const org = await orgRepo.load();
      const members = await membersRepo.search({ limit: 1 });
      if (!alive) return;
      if (!org.ok) {
        // The backend exists; the read did not succeed. Saying "not connected" here would
        // contradict the session the visitor is holding.
        setState({ kind: 'unreadable', reason: org.reason === 'no_session' ? 'no_session' : 'error' });
        return;
      }
      const sections = new Set(org.snapshot.rows.map((row) => row.sectionId)).size;
      const live: Live = {
        configured: true,
        signedIn: Boolean(session),
        sections,
        units: org.snapshot.rows.length,
        members: members.ok ? members.page.total : 0,
        undefinedPosts: org.snapshot.positions.filter((position) => !position.isDefined).length,
        readable: members.ok,
      };
      setState({ kind: 'ready', live });
    })();

    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      <div className="as-pagehead">
        <div className="as-pagehead__text">
          <h1 className="as-h1">{t(PORTALS[portal].labelKey)}</h1>
          <span className="as-sm as-muted">{t('page.subtitle')}</span>
        </div>
      </div>

      <p className="as-sm as-muted" data-testid="stage-note">{t('shell.stageNote')}</p>

      {state.kind === 'loading' ? <p className="as-sm as-muted">{t('page.loading')}</p> : null}

      {state.kind === 'not_configured' ? (
        <div className="as-state">
          <div className="as-state__title">{t('status.backendNotConfigured')}</div>
          <p className="as-state__body">{t('status.backendNotConfiguredBody')}</p>
        </div>
      ) : null}

      {state.kind === 'unreadable' ? (
        <div className="as-state">
          <div className="as-state__title">
            {state.reason === 'no_session' ? t('home.needSession') : t('home.readFailed')}
          </div>
          <p className="as-state__body">
            {state.reason === 'no_session' ? t('home.needSessionBody') : t('home.readFailedBody')}
          </p>
        </div>
      ) : null}

      {state.kind === 'ready' ? (
        <>
          <div className="as-toolbar" data-testid="live-status">
            <span className="as-badge as-badge--success">{t('home.backendConnected')}</span>
            <span className={`as-badge as-badge--${state.live.signedIn ? 'success' : 'warning'}`}>
              {state.live.signedIn ? t('home.signedIn') : t('home.signedOut')}
            </span>
          </div>

          {state.live.units === 0 && state.live.members === 0 ? (
            <div className="as-state">
              <div className="as-state__title">{t('home.nothingYet')}</div>
              <p className="as-state__body">{t('home.nothingYetBody')}</p>
            </div>
          ) : (
            <div className="as-metrics" data-testid="live-metrics">
              <div className="as-metric">
                <span className="as-metric__label">{t('org.metrics.sections')}</span>
                <span className="as-metric__value">{formatNumber(state.live.sections)}</span>
              </div>
              <div className="as-metric">
                <span className="as-metric__label">{t('org.metrics.units')}</span>
                <span className="as-metric__value">{formatNumber(state.live.units)}</span>
              </div>
              <div className="as-metric">
                <span className="as-metric__label">{t('org.metrics.members')}</span>
                <span className="as-metric__value">{formatNumber(state.live.members)}</span>
              </div>
              <div className="as-metric">
                <span className="as-metric__label">{t('org.metrics.undefinedPositions')}</span>
                <span className="as-metric__value">{formatNumber(state.live.undefinedPosts)}</span>
              </div>
            </div>
          )}

          {!state.live.readable ? (
            <p className="as-xs as-faint">{t('home.partial')}</p>
          ) : null}
        </>
      ) : null}

      <p className="as-xs as-faint">{t('shell.scopeNote')}</p>
    </>
  );
}
