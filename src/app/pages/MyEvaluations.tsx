import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageSquareHeart } from 'lucide-react';
import { formatDate } from '../../core/format';
import {
  getEvaluationsRepository,
  SCALE,
  type PendingEvaluation,
} from '../../core/evaluations';
import { guard } from '../guard';
import './evaluations.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: PendingEvaluation[] };

/**
 * تقييم الاجتماعات — the member's own answer about a meeting he was at.
 *
 * The screen asks two things and one optional note, because that is what the database accepts: how satisfied he was,
 * and how much he gained (0359, both 1–5). It does not decide who may answer or until when — `my_pending_evaluations`
 * returns only what is still open for this account, and the closing date it carries is the one printed here.
 *
 * A meeting that was rated leaves the list on the spot: the read is the source of truth, so the answer is followed by a
 * fresh read rather than by the screen's own guess about what the database did.
 */
export function MyEvaluations() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getEvaluationsRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [drafts, setDrafts] = useState<Record<string, { satisfaction: number; gained: number; note: string }>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const read = useCallback(async () => {
    const result = await guard(
      () => repo.pending(),
      () => setState({ kind: 'failed', messageKey: 'evaluations.states.error' }),
    );
    if (!result) return;
    setState(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const draftFor = (meetingId: string) => drafts[meetingId] ?? { satisfaction: 4, gained: 4, note: '' };

  const submit = async (meetingId: string) => {
    const draft = draftFor(meetingId);
    setSaving(meetingId);
    setProblem(null);
    setNotice(null);
    const result = await guard(
      () => repo.submit(meetingId, draft.satisfaction, draft.gained, draft.note),
      () => setProblem('evaluations.states.error'),
    );
    if (result && !result.ok) setProblem(result.messageKey);
    if (result?.ok) {
      setNotice('evaluations.thanks');
      setDrafts((current) => {
        const next = { ...current };
        delete next[meetingId];
        return next;
      });
      await read();
    }
    setSaving(null);
  };

  return (
    <section className="ev-page" aria-labelledby="ev-title">
      <header className="ev-head">
        <h1 id="ev-title">
          <MessageSquareHeart size={20} aria-hidden="true" /> {t('evaluations.title')}
        </h1>
        <p className="ev-head__note">{t('evaluations.subtitle')}</p>
      </header>

      {notice && <p className="ev-notice" role="status">{t(notice)}</p>}
      {problem && <p className="ev-problem" role="alert">{t(problem)}</p>}

      {state.kind === 'loading' && <p className="ev-state">{t('evaluations.states.loading')}</p>}
      {state.kind === 'failed' && <p className="ev-state">{t(state.messageKey)}</p>}

      {state.kind === 'ready' && state.data.length === 0 && (
        <div className="ev-empty">
          <p>{t('evaluations.empty')}</p>
          <p className="ev-empty__note">{t('evaluations.emptyNote')}</p>
        </div>
      )}

      {state.kind === 'ready' && state.data.length > 0 && (
        <ul className="ev-list">
          {state.data.map((item) => {
            const draft = draftFor(item.meetingId);
            return (
              <li key={item.meetingId} className="ev-card">
                <div className="ev-card__head">
                  <h2>{item.titleAr}</h2>
                  <p className="ev-card__meta">
                    <span>{t('evaluations.meetingOn')}: <span dir="ltr">{formatDate(item.startsAt, arabic ? 'ar' : 'en')}</span></span>
                    <span>{t('evaluations.closesOn')}: <span dir="ltr">{formatDate(item.closesAt, arabic ? 'ar' : 'en')}</span></span>
                  </p>
                </div>

                <div className="ev-field">
                  <span className="ev-field__label">{t('evaluations.satisfaction')}</span>
                  <div className="ev-scale" role="group" aria-label={t('evaluations.satisfaction')}>
                    {SCALE.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`ev-scale__btn${draft.satisfaction === n ? ' is-picked' : ''}`}
                        aria-pressed={draft.satisfaction === n}
                        onClick={() => setDrafts({ ...drafts, [item.meetingId]: { ...draft, satisfaction: n } })}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <span className="ev-field__hint">{t('evaluations.scaleHint')}</span>
                </div>

                <div className="ev-field">
                  <span className="ev-field__label">{t('evaluations.gained')}</span>
                  <div className="ev-scale" role="group" aria-label={t('evaluations.gained')}>
                    {SCALE.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`ev-scale__btn${draft.gained === n ? ' is-picked' : ''}`}
                        aria-pressed={draft.gained === n}
                        onClick={() => setDrafts({ ...drafts, [item.meetingId]: { ...draft, gained: n } })}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="ev-field">
                  <span className="ev-field__label">{t('evaluations.note')}</span>
                  <textarea
                    className="ev-note"
                    rows={2}
                    maxLength={500}
                    placeholder={t('evaluations.noteHint')}
                    value={draft.note}
                    onChange={(event) => setDrafts({ ...drafts, [item.meetingId]: { ...draft, note: event.target.value } })}
                  />
                </label>

                <div className="ev-actions">
                  <button type="button" className="as-btn as-btn--sm" disabled={saving === item.meetingId} onClick={() => void submit(item.meetingId)}>
                    {saving === item.meetingId ? t('evaluations.submitting') : t('evaluations.submit')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
