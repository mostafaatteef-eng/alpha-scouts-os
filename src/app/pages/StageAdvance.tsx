import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, TriangleAlert, UserRoundCheck } from 'lucide-react';
import {
  getAdvancementRepository,
  todayInCairoForPromotion,
  type AdvanceProblem,
  type MemberAdvancement,
} from '../../core/advancement';
import type { ProgrammeState } from '../../core/programme';
import { formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './stage-advance.css';

/**
 * The promotion act, beside the rank panel: move the scout to the stage their birthday puts them in, and read every
 * move ever made.
 *
 * Four rules this panel keeps, and why:
 *
 *  * **the target is not a choice.** It is the stage the age ladder names, answered by the server
 *    (`app.member_advancement`, 0126). The leader chooses the unit inside that stage and nothing else — a stage the
 *    scout's age does not put them in cannot be reached from here, because it is not offered.
 *  * **the day is an input.** A move agreed on Sunday for the first of the month is recorded with the first. It may not
 *    be in the future: a promotion is recorded, not scheduled.
 *  * **the reason is required, and the refusal is the server's.** The panel will not send an empty reason, and if the
 *    server refuses anyway the sentence it produces is the one shown — the rule is not written twice.
 *  * **a double press is impossible to hide.** The button is disabled while a write is in flight, and the server
 *    refuses the second press with `stage_not_due` if it arrives anyway. Nothing here relies on the disabled state for
 *    correctness.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: MemberAdvancement };

export function StageAdvance({
  memberId,
  onPromoted,
}: {
  memberId: string;
  /** The state the write returned, so the roster beside this panel shows the new stage at once. */
  onPromoted?: (state: ProgrammeState) => void;
}) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  // `getAdvancementRepository()` builds a fresh object on every call when Supabase is not configured, so calling it in
  // render made `read` a new function on every render, the effect below ran again, and the panel looped for ever. The
  // repository is asked for once per mount instead.
  const repo = useMemo(() => getAdvancementRepository(), []);

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [unitId, setUnitId] = useState('');
  const [effectiveOn, setEffectiveOn] = useState(() => todayInCairoForPromotion());
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reversing, setReversing] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'advancement.states.notConfigured' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.read(memberId), () => setLoad({ kind: 'failed', messageKey: 'advancement.states.failed' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', data: result.data });
    // The unit the server would pick is the one already offered, so the form opens on a real answer rather than on an
    // empty box the person has to fill in before they can press anything.
    setUnitId((current) => {
      if (current !== '') return current;
      return result.data.units.find((unit) => unit.fits)?.id ?? '';
    });
  }, [repo, memberId]);

  useEffect(() => {
    void read();
  }, [read]);

  // A refusal belongs to the member it was made about: selecting somebody else must not carry it over.
  useEffect(() => {
    setProblem(null);
    setNotice(null);
    setReason('');
    setReversing(null);
    setReverseReason('');
    setEffectiveOn(todayInCairoForPromotion());
    setUnitId('');
  }, [memberId]);

  const sentence = (refusal: AdvanceProblem) =>
    t(`advancement.problem.${refusal.code}`, {
      ...refusal.params,
      defaultValue: t('advancement.problem.failed'),
    });

  const run = async (action: () => Promise<{ ok: boolean; data?: ProgrammeState; problem?: AdvanceProblem }>) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await action();
    setBusy(false);
    if (result.ok && result.data) {
      if (onPromoted) onPromoted(result.data);
      setReason('');
      setNotice(t('advancement.notice.saved'));
      await read();
      return;
    }
    setProblem(sentence(result.problem ?? { code: 'failed', params: {} }));
  };

  const ready = load.kind === 'ready' ? load.data : null;
  const target = ready?.target ?? null;
  const chosen = ready?.units.find((unit) => unit.id === unitId) ?? null;
  const canSubmit = ready !== null && ready.due && ready.canPromote && target !== null
    && chosen !== null && chosen.fits && reason.trim() !== '' && !busy;
  const liveMove = ready?.history.find((move) => move.live) ?? null;

  return (
    <section className="sa" aria-label={t('advancement.title')}>
      <header className="sa__head">
        <h3 className="sa__title">{t('advancement.title')}</h3>
        <p className="sa__sub">{t('advancement.subtitle')}</p>
      </header>

      {load.kind === 'loading' && <p className="sa__state">{t('advancement.states.loading')}</p>}
      {load.kind === 'failed' && <p className="sa__state">{t(load.messageKey)}</p>}

      {ready && (
        <>
          <dl className="sa__facts">
            <div className="sa__fact">
              <dt>{t('advancement.fact.placed')}</dt>
              <dd>{ready.placedStageAr ?? t('advancement.fact.noStage')}</dd>
            </div>
            <div className="sa__fact">
              <dt>{t('advancement.fact.byAge')}</dt>
              <dd>
                {target
                  ? `${arabic ? target.stageNameAr : (target.stageNameEn ?? target.stageNameAr)} · ${t('advancement.fact.band', {
                      from: formatNumber(target.minAge),
                      to: formatNumber(target.maxAge),
                    })}`
                  : t('advancement.fact.noStage')}
              </dd>
            </div>
            <div className="sa__fact">
              <dt>{t('advancement.fact.state')}</dt>
              <dd className={ready.due ? 'sa__due' : undefined}>
                {ready.due ? t('advancement.fact.due') : t('advancement.fact.notDue')}
              </dd>
            </div>
          </dl>

          {!ready.due && (
            <p className="sa__calm">
              {ready.placedLevel === null ? t('advancement.calm.outsideProgramme') : t('advancement.calm.agree')}
            </p>
          )}

          {ready.due && !ready.canPromote && (
            <p className="sa__warn">
              <TriangleAlert size={15} aria-hidden="true" /> {t('advancement.warn.noPermission')}
            </p>
          )}

          {ready.due && ready.canPromote && target && (
            <div className="sa__form">
              <label className="sa__field">
                <span>{t('advancement.form.unit')}</span>
                <select
                  className="sa__input"
                  value={unitId}
                  onChange={(event) => setUnitId(event.target.value)}
                  disabled={busy}
                >
                  {ready.units.length === 0 && <option value="">{t('advancement.form.noUnits')}</option>}
                  {ready.units.map((unit) => (
                    <option key={unit.id} value={unit.id} disabled={!unit.fits}>
                      {t('advancement.form.unitOption', {
                        unit: unit.nameAr,
                        taken: formatNumber(unit.taken),
                        capacity: formatNumber(unit.capacity),
                      })}
                    </option>
                  ))}
                </select>
                {chosen && !chosen.fits && <span className="sa__hint">{t('advancement.form.unitFull')}</span>}
              </label>

              <DateField
                mode="date"
                label={t('advancement.form.effectiveOn')}
                value={effectiveOn}
                onChange={setEffectiveOn}
                hint={t('advancement.form.effectiveHint')}
              />

              <label className="sa__field sa__field--wide">
                <span>{t('advancement.form.reason')}</span>
                <textarea
                  className="sa__input sa__textarea"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={2}
                  disabled={busy}
                  placeholder={t('advancement.form.reasonPlaceholder')}
                />
              </label>

              <div className="sa__actions">
                <button
                  type="button"
                  className="as-btn as-btn--primary"
                  disabled={!canSubmit}
                  onClick={() =>
                    void run(() => repo.promote(memberId, { toUnit: unitId, effectiveOn, reason: reason.trim() }))
                  }
                >
                  <UserRoundCheck size={15} aria-hidden="true" />
                  {t('advancement.form.submit', {
                    stage: arabic ? target.stageNameAr : (target.stageNameEn ?? target.stageNameAr),
                  })}
                </button>
              </div>
            </div>
          )}

          {problem && <p className="sa__problem" role="status">{problem}</p>}
          {notice && <p className="sa__notice" role="status">{notice}</p>}

          <div className="sa__history">
            <h4 className="sa__historyTitle">{t('advancement.history.title')}</h4>
            {ready.history.length === 0 && <p className="sa__state">{t('advancement.history.empty')}</p>}
            {ready.history.length > 0 && (
              <ul className="sa__moves">
                {ready.history.map((move) => (
                  <li key={move.id} className={`sa__move${move.live ? '' : ' is-reversed'}`}>
                    <p className="sa__movePath">
                      {t('advancement.history.path', {
                        from: move.fromStageAr ?? t('advancement.fact.noStage'),
                        to: move.toStageAr ?? t('advancement.fact.noStage'),
                      })}
                    </p>
                    <p className="sa__moveMeta">
                      {t('advancement.history.when', { date: move.effectiveOn })}
                      {move.toUnitAr ? ` · ${t('advancement.history.unit', { unit: move.toUnitAr })}` : ''}
                      {move.recordedByName ? ` · ${t('advancement.history.by', { name: move.recordedByName })}` : ''}
                    </p>
                    <p className="sa__moveReason">{move.reason}</p>
                    {move.reversedOn && (
                      <p className="sa__moveReversed">
                        {t('advancement.history.reversed', { date: move.reversedOn, reason: move.reversedReason ?? '' })}
                      </p>
                    )}
                    {move.live && ready.canPromote && liveMove?.id === move.id && (
                      <div className="sa__reverse">
                        {reversing === move.id ? (
                          <>
                            <input
                              className="sa__input"
                              value={reverseReason}
                              onChange={(event) => setReverseReason(event.target.value)}
                              placeholder={t('advancement.history.reverseReason')}
                              aria-label={t('advancement.history.reverseReason')}
                              disabled={busy}
                            />
                            <button
                              type="button"
                              className="as-btn"
                              disabled={busy || reverseReason.trim() === ''}
                              onClick={() =>
                                void run(async () => {
                                  const result = await repo.reverse(memberId, reverseReason.trim());
                                  if (result.ok) {
                                    setReversing(null);
                                    setReverseReason('');
                                  }
                                  return result;
                                })
                              }
                            >
                              {t('advancement.history.reverseConfirm')}
                            </button>
                            <button type="button" className="as-btn" onClick={() => setReversing(null)} disabled={busy}>
                              {t('advancement.history.reverseCancel')}
                            </button>
                          </>
                        ) : (
                          <button type="button" className="as-btn" onClick={() => setReversing(move.id)} disabled={busy}>
                            <ArrowLeftRight size={14} aria-hidden="true" /> {t('advancement.history.reverse')}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
