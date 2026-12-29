import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Clock, FileWarning, RefreshCw, Send } from 'lucide-react';
import {
  ALL_CONTENT_CAPABILITIES,
  getContentRepository,
  type ContentStatus,
  type PromiseLawCapabilities,
  type ReviewQueueItem,
} from '../../core/content';
import './promise-law.css';

/**
 * The review queue: every version waiting for a human, oldest first.
 *
 * Two things it says on purpose. **Which step it is waiting for** — technical or educational — because the two are
 * different authorities and a person who holds one should not be asked about the other. And **whether it has a
 * source**, because a text without one cannot be approved at all, and a reviewer who discovers that after reading it
 * has wasted the reading. The approval button is drawn disabled in that case, with the reason beside it, rather than
 * failing on the click.
 */
type Load = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: ReviewQueueItem[] };

export function ContentReview() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getContentRepository();

  const [caps, setCaps] = useState<PromiseLawCapabilities>(ALL_CONTENT_CAPABILITIES);
  const [queue, setQueue] = useState<Load>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setQueue({ kind: 'loading' });
    const answers = await guard(
      () => Promise.all([repo.capabilities(), repo.queue()]),
      () => setQueue({ kind: 'failed', messageKey: 'content.states.failed' }),
    );
    if (!answers) return;
    const [capsAnswer, queueAnswer] = answers;
    if (capsAnswer.ok) setCaps(capsAnswer.data);
    setQueue(queueAnswer.ok ? { kind: 'ready', data: queueAnswer.data } : { kind: 'failed', messageKey: queueAnswer.messageKey });
  }, [repo]);

  useEffect(() => { void load(); }, [load]);

  const move = async (item: ReviewQueueItem, to: ContentStatus) => {
    setBusy(item.versionId);
    setError(null);
    const reason = to === 'draft' ? window.prompt(t('content.review.returnReason')) ?? '' : undefined;
    if (to === 'draft' && !(reason ?? '').trim()) {
      setBusy(null);
      setError('content.problem.content_reject_reason_required');
      return;
    }
    const answer = await repo.transition(item.versionId, to, reason);
    setBusy(null);
    if (!answer.ok) setError(answer.messageKey);
    await load();
  };

  const canPass = (item: ReviewQueueItem) =>
    item.status === 'technical_review' ? caps.review : item.status === 'educational_review' ? caps.approve : false;

  return (
    <section className="pl-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="pl-head">
        <div>
          <h1>{t('content.review.title')}</h1>
          <p className="pl-lede">{t('content.review.lede')}</p>
        </div>
        <button type="button" className="pl-ghost pl-btn" onClick={() => void load()} disabled={busy !== null}>
          <RefreshCw size={16} aria-hidden /> {t('content.board.refresh')}
        </button>
      </header>

      {error && <p className="pl-banner pl-bad" role="alert"><AlertTriangle size={16} aria-hidden /> {t(error)}</p>}
      {queue.kind === 'loading' && <p className="pl-state">{t('content.states.loading')}</p>}
      {queue.kind === 'failed' && (
        <p className="pl-banner pl-bad" role="alert"><AlertTriangle size={16} aria-hidden /> {t(queue.messageKey)}</p>
      )}

      {queue.kind === 'ready' && queue.data.length === 0 && (
        <p className="pl-empty"><CheckCircle2 size={18} aria-hidden /> {t('content.review.empty')}</p>
      )}

      {queue.kind === 'ready' && queue.data.length > 0 && (
        <ul className="pl-queue">
          {queue.data.map((item) => (
            <li key={item.versionId} className="pl-queue-row" data-status={item.status}>
              <div className="pl-queue-main">
                <h2>{item.titleAr}</h2>
                <p className="pl-meta">
                  {t(`content.status.${item.status}`)} · {t('content.board.revision', { revision: item.revision })}
                  {item.stageAr ? ` · ${item.stageAr}` : ''}
                  {item.author ? ` · ${t('content.review.by', { name: item.author })}` : ''}
                </p>
                {item.changeReason && <p className="pl-meta">{item.changeReason}</p>}
                <p className={`pl-flag ${item.hasReference ? 'pl-good-flag' : 'pl-bad-flag'}`}>
                  {item.hasReference ? <CheckCircle2 size={14} aria-hidden /> : <FileWarning size={14} aria-hidden />}
                  {item.hasReference ? t('content.review.hasSource') : t('content.review.noSource')}
                </p>
              </div>
              <div className="pl-queue-side">
                <span className="pl-wait"><Clock size={14} aria-hidden /> {t('content.review.waiting', { count: item.daysWaiting })}</span>
                <div className="pl-actions">
                  <button
                    type="button"
                    className="pl-btn"
                    disabled={busy !== null || !canPass(item) || !item.hasReference}
                    title={!item.hasReference ? t('content.review.noSource') : undefined}
                    onClick={() => void move(item, item.status === 'technical_review' ? 'educational_review' : 'approved')}
                  >
                    <Send size={15} aria-hidden />
                    {item.status === 'technical_review' ? t('content.board.move.educational_review') : t('content.board.move.approved')}
                  </button>
                  <button
                    type="button"
                    className="pl-ghost pl-btn"
                    disabled={busy !== null || !canPass(item)}
                    onClick={() => void move(item, 'draft')}
                  >
                    {t('content.board.move.draft')}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
