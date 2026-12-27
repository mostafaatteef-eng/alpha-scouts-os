import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoneyMinor, formatNumber } from '../../core/format';
import {
  getCancellationRepository,
  type CancelPreview,
  type CancelOutcome,
} from '../../core/activities/cancellation';
import './activities.css';

/**
 * Cancelling an activity.
 *
 * The dialog exists because a cancellation is not a status change: it cancels the roster, returns money and tells the
 * people who were coming. So it shows what it is about to do before it does it — how many are registered, how much was
 * charged, how much was actually paid and how much will be returned — and it refuses to run without a reason, because a
 * cancellation nobody can explain later is not a record.
 *
 * The numbers come from `activity_cancel_preview` (0128), the same function the transaction asks, so the confirmation
 * and the result cannot disagree. When the preview says this person may not cancel, the button is absent and the reason
 * is written out: a refusal the person reads, not a control that fails after being pressed.
 */
export function ActivityCancel({
  activityId,
  onDone,
  onClose,
}: {
  activityId: string;
  onDone?: () => void;
  onClose?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const repo = getCancellationRepository();
  const [preview, setPreview] = useState<CancelPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<CancelOutcome | null>(null);
  const dialog = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void repo.preview(activityId).then((result) => {
      if (!alive) return;
      setLoading(false);
      if (result.ok) setPreview(result.value);
      else setProblem(t(result.messageKey));
    });
    return () => {
      alive = false;
    };
  }, [activityId, repo, t]);

  const submit = async () => {
    setBusy(true);
    const result = await repo.cancel(activityId, reason.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.messageKey));
      return;
    }
    setProblem(null);
    setDone(result.value);
    onDone?.();
  };

  const blocked = preview ? !preview.canCancel : true;
  const canSubmit = !busy && !blocked && reason.trim().length > 0 && !done;

  return (
    <div className="atv-modal" role="dialog" aria-modal="true" aria-labelledby="atv-cancel-title" ref={dialog}>
      <div className="atv-modal__panel" dir={i18n.dir()}>
        <h2 className="atv-modal__title" id="atv-cancel-title">{t('activities.cancel.title')}</h2>
        <p className="atv-modal__body">{t('activities.cancel.intro')}</p>

        {loading ? <p className="as-sm as-muted">{t('activities.cancel.loading')}</p> : null}
        {problem ? <p className="atv-modal__problem" role="alert">{problem}</p> : null}

        {preview && !done ? (
          <dl className="atv-modal__facts">
            <div>
              <dt>{t('activities.cancel.facts.registered')}</dt>
              <dd><bdi>{formatNumber(preview.registered)}</bdi></dd>
            </div>
            <div>
              <dt>{t('activities.cancel.facts.charged')}</dt>
              <dd><bdi>{formatMoneyMinor(preview.chargedMinor)}</bdi></dd>
            </div>
            <div>
              <dt>{t('activities.cancel.facts.paid')}</dt>
              <dd><bdi>{formatMoneyMinor(preview.paidMinor)}</bdi></dd>
            </div>
            <div>
              <dt>{t('activities.cancel.facts.toReturn')}</dt>
              <dd><bdi>{formatMoneyMinor(preview.refundMinor)}</bdi></dd>
            </div>
          </dl>
        ) : null}

        {preview && preview.blockers.length > 0 && !done ? (
          <ul className="atv-modal__blockers">
            {preview.blockers.map((code) => (
              <li key={code}>{t(`activities.cancel.blockers.${code}`)}</li>
            ))}
          </ul>
        ) : null}

        {done ? (
          <div className="atv-modal__result" role="status">
            <p className="atv-modal__result-title">{t('activities.cancel.done.title')}</p>
            <p className="atv-modal__result-body">
              {t('activities.cancel.done.body', {
                registrations: done.registrationsCancelled,
                amount: formatMoneyMinor(done.refundedMinor),
                notified: done.notified,
              })}
            </p>
          </div>
        ) : (
          <>
            <label className="atv-modal__label" htmlFor="atv-cancel-reason">
              {t('activities.cancel.reasonLabel')}
            </label>
            <textarea
              id="atv-cancel-reason"
              className="atv-modal__textarea"
              rows={3}
              value={reason}
              disabled={blocked || busy}
              onChange={(event) => setReason(event.target.value)}
              placeholder={t('activities.cancel.reasonPlaceholder')}
            />
            <p className="atv-modal__hint">{t('activities.cancel.reasonHint')}</p>
          </>
        )}

        <div className="atv-modal__actions">
          <button
            type="button"
            className="as-btn as-btn--danger"
            disabled={!canSubmit}
            onClick={() => void submit()}
          >
            {busy ? t('activities.cancel.working') : t('activities.cancel.confirm')}
          </button>
          <button type="button" className="as-btn as-btn--sm" onClick={() => onClose?.()}>
            {t('activities.cancel.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
