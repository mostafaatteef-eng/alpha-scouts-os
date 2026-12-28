import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * «فيه نسخة جديدة — حدّث».
 *
 * A tab that stays open across a deploy keeps running the old bundle while the server answers with the new one, and the
 * result looks exactly like a broken screen: a page that rendered a minute ago renders nothing. The person cannot tell a
 * stale client from a fault, so the app has to tell them.
 *
 * The check is a plain fetch of `version.json`, which the build writes on every deploy: the first fetch is the baseline,
 * and any later value that differs means a new build is live. No knowledge of our own build id is needed, so this keeps
 * working however the deploy names itself.
 */
const POLL_MS = 120_000;

export function BuildWatcher() {
  const { t } = useTranslation();
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let alive = true;
    let baseline: string | null = null;
    const read = async () => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
        if (!response.ok) return;
        const body = (await response.json()) as { build?: string };
        const build = body.build ?? null;
        if (!alive || !build) return;
        if (baseline === null) baseline = build;
        else if (build !== baseline) setStale(true);
      } catch {
        // A failed check is not news: the network being down is not a new build.
      }
    };
    void read();
    const timer = window.setInterval(() => void read(), POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!stale) return null;
  return (
    <div className="as-newbuild" role="status" data-testid="new-build">
      <span>{t('shell.newBuild.message')}</span>
      <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={() => window.location.reload()}>
        {t('shell.newBuild.action')}
      </button>
    </div>
  );
}
