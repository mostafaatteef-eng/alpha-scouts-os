/**
 * Development harness for the promotion panel: the real component over fixed rows.
 *
 * The fixture is a scout whose birthday has carried them past their stage — twelve years old, placed in الأشبال — with
 * one unit that has a place and one that is full, one live move and one that was reversed. That is the state the panel
 * has to survive: a form that can be filled, a unit that cannot be chosen, and a history with both a current record and
 * a corrected one.
 *
 * `promote` answers with a refusal, so the sentence path is inspectable from the harness rather than only in production.
 */
import { useMemo } from 'react';
import {
  setAdvancementRepository,
  type AdvancementRepository,
  type MemberAdvancement,
} from '../../core/advancement';
import { StageAdvance } from './StageAdvance';

const FIXTURE: MemberAdvancement = {
  memberId: 'm-1',
  placedLevel: 1,
  placedStageAr: 'الأشبال',
  ageLevel: 2,
  due: true,
  canPromote: true,
  target: {
    level: 2,
    stageCode: 'kashafa',
    stageNameAr: 'الفتيان (الكشافة)',
    stageNameEn: null,
    unitNameAr: 'فرقة الفتيان',
    journeyKind: 'progress_card',
    minAge: 11,
    maxAge: 14,
  },
  units: [
    { id: 'u-1', code: 'K1', nameAr: 'فرقة الفتيان الأولى', capacity: 40, taken: 12, fits: true },
    { id: 'u-2', code: 'K2', nameAr: 'فرقة الفتيان الثانية', capacity: 40, taken: 40, fits: false },
  ],
  history: [
    {
      id: 'h-1',
      fromStageAr: 'البراعم',
      toStageAr: 'الأشبال',
      fromUnitAr: 'فرقة البراعم',
      toUnitAr: 'فرقة الأشبال الأولى',
      effectiveOn: '2024-10-01',
      reason: 'إتمام السابعة ودخول مرحلة الأشبال مع بداية العام',
      recordedByName: 'مصطفى عاطف',
      recordedAt: '2024-10-02',
      reversedOn: null,
      reversedReason: null,
      live: true,
    },
    {
      id: 'h-2',
      fromStageAr: 'فرقة الأشبال الأولى',
      toStageAr: 'فرقة الأشبال الثانية',
      fromUnitAr: 'فرقة الأشبال الأولى',
      toUnitAr: 'فرقة الأشبال الثانية',
      effectiveOn: '2025-02-15',
      reason: 'توزيع داخلي — سُجّل بالخطأ كترقية مرحلة',
      recordedByName: 'مصطفى عاطف',
      recordedAt: '2025-02-16',
      reversedOn: '2025-02-17',
      reversedReason: 'الحركة كانت نقل فرقة داخل المرحلة نفسها',
      live: false,
    },
  ],
};

const repository: AdvancementRepository = {
  isConfigured: true,
  read: async () => ({ ok: true, data: FIXTURE }),
  promote: async () => ({
    ok: false,
    problem: { code: 'effective_on_future', params: { today: '2026-12-27' } },
  }),
  reverse: async () => ({ ok: false, problem: { code: 'reason_required', params: {} } }),
};

export function StageAdvancePreview() {
  useMemo(() => setAdvancementRepository(repository), []);
  return (
    <div className="pg-page">
      <div className="pg-card">
        <h2 className="pg-card__title">ياسين سالم</h2>
        <p className="pg-panel__meta">
          <span dir="ltr">AS-0001</span> · الأشبال · 12 سنة
        </p>
        <StageAdvance memberId="m-1" />
      </div>
    </div>
  );
}
