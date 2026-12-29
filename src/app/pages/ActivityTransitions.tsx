import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { getWorkflowRepository, type ActivityStatusName, type Move } from '../../core/workflow';
import { ActivityCancel } from './ActivityCancel';

/**
 * The moves this person may actually make on this activity.
 *
 * The list comes from `activity_workflow_for`, which asks the same functions the transition itself asks — so a button
 * that appears is a button that will work, and a move the workflow does not allow is not drawn at all rather than
 * drawn and refused. If the move is refused anyway (someone changed the configuration a second ago), the server's
 * message is shown as it came.
 */
export function ActivityTransitions({ activityId, onDone }: { activityId: string; onDone?: () => void }) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getWorkflowRepository();
  const [moves, setMoves] = useState<Move[]>([]);
  const [from, setFrom] = useState<ActivityStatusName | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    if (!repo.isConfigured) return;
    const result = await guard(() => repo.read(activityId), () => setProblem(t('activities.states.error')));
    if (!result) return;
    if (!result.ok) return;
    setMoves(result.moves);
    setFrom(result.from);
  }, [activityId, repo]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (move: Move) => {
    setBusy(true);
    const result = await repo.move(activityId, move.to, t('workflow.moveReason'));
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'workflow.errors.error'));
      return;
    }
    setProblem(null);
    await load();
    onDone?.();
  };

  if (moves.length === 0 && !problem) return null;

  return (
    <span className="atv-moves">
      {moves.map((move) => (
        <button
          key={`${move.to}-${move.permission}`}
          type="button"
          className={move.to === 'cancelled' ? 'as-btn as-btn--sm as-btn--danger' : 'as-btn as-btn--sm'}
          disabled={busy}
          // Cancelling is not a status move: it cancels the roster, returns money and tells the registrants, so it
          // opens the dialog that says so instead of calling the generic transition (0129 refuses that door).
          onClick={() => (move.to === 'cancelled' ? setCancelling(true) : void run(move))}
          title={move.permission}
        >
          {move.labelAr && arabic ? move.labelAr : t(`workflow.status.${move.to}`)}
        </button>
      ))}
      {cancelling ? (
        <ActivityCancel
          activityId={activityId}
          onClose={() => setCancelling(false)}
          onDone={() => {
            void load();
            onDone?.();
          }}
        />
      ) : null}
      {problem && <span className="atv-moves__problem">{problem}</span>}
      {from && <span className="atv-moves__from">{t(`workflow.status.${from}`)}</span>}
    </span>
  );
}
