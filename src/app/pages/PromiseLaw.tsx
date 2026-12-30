import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, FileText, Globe2, Layers, RefreshCw, Save, Send } from 'lucide-react';
import {
  ALL_CONTENT_CAPABILITIES,
  getContentRepository,
  nextSteps,
  type ContentStatus,
  type PromiseLawBoard,
  type PromiseLawCapabilities,
  type PromiseLawText,
  type StageRef,
} from '../../core/content';
import './promise-law.css';

/**
 * The promise and the law, as a board the reviewer works from.
 *
 * The screen exists to make an absence visible. Four texts, none written, every stage uncovered: that is the state of
 * this phase until the owner sends the wording and a reviewer sources it, and a page that drew four empty text boxes
 * would say the same thing as a page that drew nothing at all. So the numbers are on the screen, and each text says
 * which of the three things it is missing — words, a source, or a stage to serve.
 *
 * Four rules it keeps:
 *  * **it draws no control the server would refuse.** Capabilities come from `app.promise_law_capabilities()`, which
 *    asks the same expressions the write functions ask.
 *  * **it never approves anything itself.** The buttons move a version one step; the approval gate is in the database
 *    and refuses without an approved source and without words.
 *  * **a refusal is a sentence from the locales**, keyed by the code the server sent.
 *  * **nothing is invented.** The counts and the uncovered list come from the server; the screen adds no arithmetic of
 *    its own beyond rendering them.
 */
type Load<T> = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: T };

const SUBKIND_ORDER: Record<string, number> = { promise: 1, law: 2, motto: 3, principles: 4 };

/** Long enough for a slow read on a phone, short enough that nobody sits in front of a spinner wondering. */
const LOAD_DEADLINE_MS = 15000;

export function PromiseLaw() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getContentRepository();

  const [caps, setCaps] = useState<PromiseLawCapabilities>(ALL_CONTENT_CAPABILITIES);
  const [board, setBoard] = useState<Load<PromiseLawBoard>>({ kind: 'loading' });
  const [drafts, setDrafts] = useState<Record<string, { text: string; note: string }>>({});
  const [stagePick, setStagePick] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * Loading always ends. `allSettled`, not `all`: one answer failing must not cancel the other, and a promise that never
   * settles at all is turned into a failure by the watchdog rather than left spinning.
   */
  const load = useCallback(async () => {
    setBoard({ kind: 'loading' });
    const watchdog = new Promise<'watchdog'>((resolve) => setTimeout(() => resolve('watchdog'), LOAD_DEADLINE_MS));
    // The race guards a read that never settles; it does not guard a read that throws before it becomes a promise
    // (`repo.capabilities()` is called while the array is being built, outside `allSettled`). Without this catch that
    // throw rejected `load()`, the effect's `void load()` swallowed it, and the screen kept «جارٍ تحميل السجل…».
    try {
      // guarded: try
      const answers = await Promise.race([
        Promise.allSettled([repo.capabilities(), repo.board()]),
        watchdog,
      ]);
      if (answers === 'watchdog') {
        setBoard({ kind: 'failed', messageKey: 'content.states.timeout' });
        return;
      }
      const [capsAnswer, boardAnswer] = answers;
      if (capsAnswer.status === 'fulfilled' && capsAnswer.value.ok) setCaps(capsAnswer.value.data);
      if (boardAnswer.status !== 'fulfilled') {
        setBoard({ kind: 'failed', messageKey: 'content.states.failed' });
      } else if (boardAnswer.value.ok) {
        setBoard({ kind: 'ready', data: boardAnswer.value.data });
      } else {
        setBoard({ kind: 'failed', messageKey: boardAnswer.value.messageKey });
      }
    } catch {
      setBoard({ kind: 'failed', messageKey: 'content.states.failed' });
    }
  }, [repo]);

  useEffect(() => { void load(); }, [load]);

  const texts = useMemo(() => {
    if (board.kind !== 'ready') return [];
    return [...board.data.texts].sort((a, b) => (SUBKIND_ORDER[a.subkind] ?? 9) - (SUBKIND_ORDER[b.subkind] ?? 9));
  }, [board]);

  const act = async (key: string, work: () => Promise<{ ok: boolean; messageKey?: string }>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    // A write that throws used to leave the row busy for ever: `setBusy(null)` sat on the success path only, so the
    // button stayed disabled and nothing said why. The finally is the point, not a tidy-up.
    try {
      const answer = await work();
      if (!answer.ok) {
        setError(answer.messageKey ?? 'content.states.failed');
        return false;
      }
      await load();
      return true;
    } catch {
      setError('content.states.failed');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const saveText = (text: PromiseLawText) =>
    act(`save-${text.itemId}`, async () => {
      const draft = drafts[text.itemId] ?? { text: '', note: '' };
      const answer = await repo.saveText(text.itemId, draft.text, draft.note, t('content.board.reasonEdit'));
      if (answer.ok) setNotice(t('content.board.saved'));
      return answer;
    });

  const assign = (text: PromiseLawText) =>
    act(`assign-${text.itemId}`, () => repo.assignStages(text.itemId, stagePick[text.itemId] ?? text.stages.map((s) => s.id)));

  const move = (text: PromiseLawText, to: ContentStatus) =>
    act(`move-${text.itemId}`, async () => {
      if (!text.versionId) return { ok: false, messageKey: 'content.problem.content_version_not_found' };
      const reason = to === 'draft' ? window.prompt(t('content.board.returnReason')) ?? '' : undefined;
      if (to === 'draft' && !(reason ?? '').trim()) return { ok: false, messageKey: 'content.problem.content_reject_reason_required' };
      const answer = await repo.transition(text.versionId, to, reason);
      if (answer.ok) setNotice(t(`content.board.moved.${to}`));
      return answer;
    });

  const steps = (text: PromiseLawText): ContentStatus[] =>
    nextSteps(text.status).filter((step) => {
      if (step === 'technical_review') return caps.submit;
      if (step === 'educational_review' || step === 'draft') return caps.review;
      return caps.approve;
    });

  const stageName = (stage: StageRef) => (arabic ? stage.nameAr : stage.nameAr);

  return (
    <section className="pl-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="pl-head">
        <div>
          <h1>{t('content.board.title')}</h1>
          <p className="pl-lede">{t('content.board.lede')}</p>
        </div>
        <button type="button" className="pl-ghost pl-btn" onClick={() => void load()} disabled={busy !== null}>
          <RefreshCw size={16} aria-hidden /> {t('content.board.refresh')}
        </button>
      </header>

      {board.kind === 'ready' && (
        <ul className="pl-counters" aria-label={t('content.board.counters')}>
          <li><span className="pl-num">{board.data.texts.length}</span><span>{t('content.board.counterTexts')}</span></li>
          <li><span className="pl-num">{board.data.written}</span><span>{t('content.board.counterWritten')}</span></li>
          <li><span className="pl-num">{board.data.published}</span><span>{t('content.board.counterPublished')}</span></li>
          <li className={board.data.uncoveredStages.length ? 'pl-warn' : ''}>
            <span className="pl-num">{board.data.uncoveredStages.length}</span><span>{t('content.board.counterUncovered')}</span>
          </li>
        </ul>
      )}

      {error && <p className="pl-banner pl-bad" role="alert"><AlertTriangle size={16} aria-hidden /> {t(error)}</p>}
      {notice && <p className="pl-banner pl-good" role="status"><CheckCircle2 size={16} aria-hidden /> {notice}</p>}

      {board.kind === 'loading' && <p className="pl-state">{t('content.states.loading')}</p>}
      {board.kind === 'failed' && (
        <p className="pl-banner pl-bad" role="alert"><AlertTriangle size={16} aria-hidden /> {t(board.messageKey)}
          <button type="button" className="pl-ghost pl-btn" onClick={() => void load()}>{t('content.states.retry')}</button>
        </p>
      )}

      {board.kind === 'ready' && (
        <>
          {board.data.uncoveredStages.length > 0 && (
            <section className="pl-uncovered" aria-label={t('content.board.uncoveredTitle')}>
              <h2><Globe2 size={16} aria-hidden /> {t('content.board.uncoveredTitle')}</h2>
              <p>{t('content.board.uncoveredBody')}</p>
              <ul className="pl-chips">
                {board.data.uncoveredStages.map((stage) => <li key={stage.id}>{stageName(stage)}</li>)}
              </ul>
            </section>
          )}

          {texts.length === 0 && (
            <div className="pl-empty">
              <h3>{t('content.board.emptyTitle')}</h3>
              <p>{t('content.board.emptyBody')}</p>
            </div>
          )}

          <div className="pl-grid">
            {texts.map((text) => {
              const draft = drafts[text.itemId] ?? { text: '', note: '' };
              const missing = [
                !text.hasText && t('content.board.missingText'),
                !text.hasReference && t('content.board.missingSource'),
                text.stages.length === 0 && t('content.board.missingStage'),
              ].filter(Boolean) as string[];
              return (
                <article key={text.itemId} className="pl-card" data-status={text.status}>
                  <header className="pl-card-head">
                    <h2><FileText size={18} aria-hidden /> {arabic ? text.titleAr : text.titleEn ?? text.titleAr}</h2>
                    <span className={`pl-chip pl-status-${text.status}`}>{t(`content.status.${text.status}`)}</span>
                  </header>

                  <p className="pl-meta">
                    {t('content.board.revision', { revision: text.revision })}
                    {text.reference ? ` · ${t('content.board.source')}: ${text.reference}` : ` · ${t('content.board.noSource')}`}
                  </p>

                  {missing.length > 0 && (
                    <ul className="pl-missing">
                      {missing.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  )}

                  <label className="pl-field">
                    <span>{t('content.board.textLabel')}</span>
                    <textarea
                      className="pl-input pl-textarea"
                      rows={4}
                      value={draft.text}
                      placeholder={t('content.board.textPlaceholder')}
                      disabled={!caps.manage || busy !== null}
                      onChange={(e) => setDrafts((prev) => ({ ...prev, [text.itemId]: { ...draft, text: e.target.value } }))}
                    />
                  </label>
                  <label className="pl-field">
                    <span>{t('content.board.noteLabel')}</span>
                    <input
                      className="pl-input"
                      type="text"
                      value={draft.note}
                      placeholder={t('content.board.notePlaceholder')}
                      disabled={!caps.manage || busy !== null}
                      onChange={(e) => setDrafts((prev) => ({ ...prev, [text.itemId]: { ...draft, note: e.target.value } }))}
                    />
                  </label>

                  {caps.manage && (
                    <div className="pl-actions">
                      <button type="button" className="pl-btn" onClick={() => void saveText(text)} disabled={busy !== null}>
                        <Save size={15} aria-hidden /> {t('content.board.save')}
                      </button>
                    </div>
                  )}

                  <fieldset className="pl-stages">
                    <legend><Layers size={15} aria-hidden /> {t('content.board.stagesTitle')}</legend>
                    <ul>
                      {board.data.stages.map((stage) => {
                        const picked = (stagePick[text.itemId] ?? text.stages.map((s) => s.id)).includes(stage.id);
                        return (
                          <li key={stage.id}>
                            <label>
                              <input
                                type="checkbox"
                                checked={picked}
                                disabled={!caps.manage || busy !== null}
                                onChange={(e) => {
                                  const current = stagePick[text.itemId] ?? text.stages.map((s) => s.id);
                                  const next = e.target.checked
                                    ? [...current, stage.id]
                                    : current.filter((id) => id !== stage.id);
                                  setStagePick((prev) => ({ ...prev, [text.itemId]: next }));
                                }}
                              />
                              {stageName(stage)}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    {caps.manage && (
                      <button type="button" className="pl-ghost pl-btn" onClick={() => void assign(text)} disabled={busy !== null}>
                        {t('content.board.assign')}
                      </button>
                    )}
                  </fieldset>

                  {steps(text).length > 0 && (
                    <div className="pl-actions">
                      {steps(text).map((step) => (
                        <button
                          key={step}
                          type="button"
                          className={step === 'draft' ? 'pl-ghost pl-btn' : 'pl-btn'}
                          onClick={() => void move(text, step)}
                          disabled={busy !== null}
                        >
                          <Send size={15} aria-hidden /> {t(`content.board.move.${step}`)}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
