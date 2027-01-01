import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ClipboardList } from 'lucide-react';
import { SkeletonStack } from '../../ui/Skeleton';
import { formatDateTime } from '../../core/format';
import { getTasksRepository, taskHref, TASK_KINDS, type TaskKind, type TaskRow } from '../../core/tasks';
import { guard } from '../guard';
import { useAreaBase } from '../portalBase';
import './tasks.css';

/**
 * One queue for what is waiting on a decision.
 *
 * The four modules keep their own queues — intake, badges, certificates, and a draft activity waiting for its approval.
 * This screen is a second door onto the same rows, for the person who decides: it says what is waiting, since when, and
 * where it is decided. It never decides anything itself, so a module's own screen stays the one that knows the rules.
 */

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: TaskRow[] };

export function Tasks() {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const [kind, setKind] = useState<TaskKind | null>(null);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const result = await guard(
      () => getTasksRepository().list({ kind }),
      () => setLoad({ kind: 'failed', messageKey: 'tasks.states.error' }),
    );
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', rows: result.rows });
  }, [kind]);

  useEffect(() => {
    void read();
  }, [read]);

  return (
    <div className="tk-page">
      <header className="tk-head">
        <p className="tk-eyebrow">{t('tasks.eyebrow')}</p>
        <h1 className="tk-title">{t('tasks.title')}</h1>
        <p className="tk-hint">{t('tasks.hint')}</p>
      </header>

      <div className="tk-chips" role="group" aria-label={t('tasks.filterLabel')}>
        <button type="button" className={`tk-chip${kind === null ? ' is-on' : ''}`} onClick={() => setKind(null)}>
          {t('tasks.filters.all')}
        </button>
        {TASK_KINDS.map((value) => (
          <button
            key={value}
            type="button"
            className={`tk-chip${kind === value ? ' is-on' : ''}`}
            onClick={() => setKind(value)}
          >
            {t(`tasks.kind.${value}`)}
          </button>
        ))}
      </div>

      {load.kind === 'loading' && <SkeletonStack rows={5} label={t('tasks.states.loading')} />}

      {load.kind === 'failed' && (
        <div className="tk-state tk-state--card">
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn" onClick={() => void read()}>{t('tasks.retry')}</button>
        </div>
      )}

      {load.kind === 'ready' && load.rows.length === 0 && (
        <div className="tk-state tk-state--card">
          <ClipboardList size={20} aria-hidden="true" />
          <h2>{t('tasks.states.empty')}</h2>
          <p className="tk-state__note">{t('tasks.states.emptyHint')}</p>
        </div>
      )}

      {load.kind === 'ready' && load.rows.length > 0 && (
        <ul className="tk-rows">
          {load.rows.map((row) => (
            <li key={`${row.kind}-${row.itemId}`} className="tk-row">
              <div className="tk-row__main">
                <span className={`tk-kind tk-kind--${row.kind}`}>{t(`tasks.kind.${row.kind}`)}</span>
                <strong className="tk-row__title">{row.titleAr}</strong>
                {row.subtitleAr ? <span className="tk-row__sub">{row.subtitleAr}</span> : null}
                {row.scopeNameAr ? <span className="tk-row__scope">{row.scopeNameAr}</span> : null}
              </div>
              <div className="tk-row__side">
                <span className="tk-row__state">{row.state}</span>
                {row.occurredAt ? (
                  <span className="tk-row__when" dir="ltr">
                    {formatDateTime(row.occurredAt, arabic ? 'ar' : 'en')}
                  </span>
                ) : null}
                <Link className="as-btn as-btn--sm" to={taskHref(base, row)}>
                  <ArrowLeft size={14} aria-hidden="true" /> {t('tasks.open')}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
