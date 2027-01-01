import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { CalendarCheck, Check, ShieldCheck, X } from 'lucide-react';
import { formatDate } from '../../core/format';
import {
  getGuardianConsentsRepository,
  type GuardianCampConsent,
  type GuardianConsentAnswer,
} from '../../core/consents/guardian';
import './parent-consents.css';

/**
 * The parent's answers screen: what his children are registered on, and the one decision he owes each of them.
 *
 * Three things this screen refuses to do:
 *
 *  * it never shows "no answer" as "refused". `answer === null` means nobody asked yet and nobody answered; a refusal
 *    is a fact somebody recorded, and the two are drawn differently because a parent reading «مرفوض» about a trip he
 *    never saw would be a lie about his own decision.
 *  * it never hides who answered. An answer the administration recorded on paper says so (`answeredByStaff`), so a
 *    parent can tell «الولي وافق» from «الإدارة سجلت إن الولي وافق» — 0319 wrote that distinction into the row and this
 *    screen is where it is read.
 *  * it never sends the child or the camp from a place it was not given. The list comes from
 *    `guardian_camp_consents()` — no arguments, so no id to get wrong — and an answer names the pair the row carried.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; rows: GuardianCampConsent[] };

export function ParentConsents() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getGuardianConsentsRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'parentConsents.states.not_configured', reason: 'not_configured' });
      return;
    }
    setLoad({ kind: 'loading' });
    // A read that throws or never answers leaves a spinner, which tells the reader their answers are still coming.
    const result = await guard(
      () => repo.list(),
      () => setLoad({ kind: 'failed', messageKey: 'parentConsents.states.error', reason: 'error' }),
    );
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', rows: result.data });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const answer = useCallback(
    async (row: GuardianCampConsent, value: GuardianConsentAnswer) => {
      const key = `${row.memberId}:${row.activityId}`;
      setSaving(key);
      setSaveError(null);
      const result = await guard(
        () => repo.answer(row.memberId, row.activityId, value),
        () => setSaveError('parentConsents.states.error'),
      );
      setSaving(null);
      if (!result) return;
      if (!result.ok) {
        setSaveError(result.messageKey);
        return;
      }
      // The row is redrawn from what the server accepted, not from what was clicked.
      setLoad((current) =>
        current.kind === 'ready'
          ? {
              kind: 'ready',
              rows: current.rows.map((item) =>
                item.memberId === row.memberId && item.activityId === row.activityId
                  ? { ...item, answer: result.data, answeredAt: new Date().toISOString(), answeredByStaff: false }
                  : item,
              ),
            }
          : current,
      );
    },
    [repo],
  );

  const head = (
    <header className="pc-head">
      <h1>
        <ShieldCheck size={20} aria-hidden="true" />
        {t('parentConsents.title')}
      </h1>
      <p className="pc-hint">{t('parentConsents.hint')}</p>
    </header>
  );

  if (load.kind === 'loading') {
    return (
      <div className="pc-page">
        {head}
        <p className="pc-state">{t('parentConsents.states.loading')}</p>
      </div>
    );
  }

  if (load.kind === 'failed') {
    return (
      <div className="pc-page">
        {head}
        <div className="pc-state pc-state--card">
          <h2>{t(load.messageKey)}</h2>
          <p className="pc-state__note">{t('parentConsents.states.explain')}</p>
          {load.reason !== 'forbidden' && load.reason !== 'no_session' && (
            <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
              {t('parentConsents.states.retry')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (load.rows.length === 0) {
    return (
      <div className="pc-page">
        {head}
        <div className="pc-state pc-state--card">
          <CalendarCheck size={18} aria-hidden="true" />
          <h2>{t('parentConsents.empty.title')}</h2>
          <p className="pc-state__note">{t('parentConsents.empty.body')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pc-page">
      {head}
      {saveError && (
        <p className="pc-error" role="alert">
          {t(saveError)}
        </p>
      )}
      <ul className="pc-list">
        {load.rows.map((row) => {
          const key = `${row.memberId}:${row.activityId}`;
          const busy = saving === key;
          const tone = row.answer === 'granted' ? 'good' : row.answer === 'refused' ? 'bad' : 'muted';
          return (
            <li key={key} className="pc-card">
              <div className="pc-card__head">
                <span className="pc-card__title">{row.activityTitle}</span>
                <span className={`pc-tag pc-tag--${tone}`}>
                  {t(`parentConsents.answer.${row.answer ?? 'pending'}`)}
                </span>
              </div>
              <p className="pc-card__child" dir="auto">
                <span>{row.childName}</span>
                <span className="pc-code" dir="ltr">{row.scoutCode}</span>
              </p>
              <p className="pc-card__meta" dir="auto">
                <span>{formatDate(row.startsAt, arabic ? 'ar' : 'en')}</span>
                {row.location && <span>{row.location}</span>}
              </p>
              {row.answer && (
                <p className="pc-card__who">
                  {t(row.answeredByStaff ? 'parentConsents.recorded.staff' : 'parentConsents.recorded.portal')}
                  {row.answeredAt ? ` · ${formatDate(row.answeredAt, arabic ? 'ar' : 'en')}` : ''}
                </p>
              )}
              <div className="pc-card__actions">
                <button
                  type="button"
                  className="as-btn as-btn--primary pc-answer"
                  disabled={busy || row.answer === 'granted'}
                  onClick={() => void answer(row, 'granted')}
                >
                  <Check size={16} aria-hidden="true" />
                  {busy ? t('parentConsents.actions.saving') : t('parentConsents.actions.grant')}
                </button>
                <button
                  type="button"
                  className="as-btn pc-answer pc-answer--refuse"
                  disabled={busy || row.answer === 'refused'}
                  onClick={() => void answer(row, 'refused')}
                >
                  <X size={16} aria-hidden="true" />
                  {t('parentConsents.actions.refuse')}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
