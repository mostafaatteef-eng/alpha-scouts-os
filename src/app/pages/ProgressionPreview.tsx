/**
 * Development harness for progression: the real screen over a fixed repository.
 *
 * The rows are the curriculum's own numbers for a scout in الكشافة — قبول with two months behind him and one of three
 * badges — so the screen is judged on a state that exists: a condition met, a condition short, and a stage with no
 * step count at all (الكشافة states none).
 */
import { useMemo } from 'react';
import {
  setProgrammeRepository,
  type ProgrammeBadge,
  type ProgrammeLadderStep,
  type ProgrammeRepository,
  type ProgrammeState,
} from '../../core/programme';
import { Progression } from './Progression';

export const LADDER: ProgrammeLadderStep[] = [
  { level: 1, minAge: 7, maxAge: 10, fromAge: 7, toAge: 11, stageCode: 'ashbal', nameAr: 'الأشبال', nameEn: null,
    unitNameAr: 'فرقة الأشبال', smallGroupAr: 'سداسي (6 أفراد)', sloganAr: 'أبذل جهدي', colourAr: 'الأصفر',
    leaderQualificationAr: 'قائد الفرقة: 19 سنة على الأقل وحاصل على الشارة الخشبية', sourceRef: 'منهج اشبال.pdf ص9',
    minBadgesPerStage: null, journeyKind: 'stations', journeyNoteAr: null, journeyRef: null },
  { level: 2, minAge: 11, maxAge: 14, fromAge: 11, toAge: 15, stageCode: 'kashafa', nameAr: 'الفتيان (الكشافة)', nameEn: null,
    unitNameAr: 'فرقة الفتيان', smallGroupAr: 'طليعة (6–8 أفراد)', sloganAr: 'كن مستعدًا', colourAr: 'الأخضر',
    leaderQualificationAr: 'قائد الفرقة: حاصل على الشارة الخشبية ومؤهل قائد فتيان', sourceRef: 'منهج كشافة.pdf ص11',
    minBadgesPerStage: null, journeyKind: 'progress_card', journeyNoteAr: null, journeyRef: null },
  { level: 3, minAge: 15, maxAge: 16, fromAge: 15, toAge: 17, stageCode: 'kashaf-motaqadem', nameAr: 'الكشاف المتقدم', nameEn: null,
    unitNameAr: 'فرقة الكشاف المتقدم', smallGroupAr: 'طليعة (6–8 أفراد)', sloganAr: 'أفق واسع', colourAr: 'القرمزي (الأحمر القاتم)',
    leaderQualificationAr: 'قائد الفرقة: حاصل على الشارة الخشبية ومؤهل قائد كشاف متقدم', sourceRef: 'منهج المتقدم.pdf ص11',
    minBadgesPerStage: null, journeyKind: 'stations', journeyNoteAr: null, journeyRef: null },
  { level: 4, minAge: 17, maxAge: 26, fromAge: 17, toAge: 26, stageCode: 'jawala', nameAr: 'الجوالة', nameEn: null,
    unitNameAr: 'عشيرة', smallGroupAr: 'رهط (6–8 جوالين)', sloganAr: 'تنمية المجتمع', colourAr: 'الأحمر',
    leaderQualificationAr: 'قائد العشيرة: 21 سنة على الأقل ومؤهل لقيادة عشيرة جوالة', sourceRef: 'منهج الجوالة.pdf ص9',
    minBadgesPerStage: 9, journeyKind: 'tracks', journeyNoteAr: null, journeyRef: null },
];

type Pair = { have: number; need: number };

/**
 * One member's row. The numbers here are the ones the screen draws a bar from and derives its chip from, so the
 * fixture cannot state a requirement and a shortfall that disagree — which is exactly the defect it exists to catch.
 */
const member = (
  id: string, name: string, age: number, rankName: string, nextName: string | null,
  months: Pair, badges: Pair,
): ProgrammeState => {
  const eligible = months.have >= months.need && badges.have >= badges.need;
  return {
    member: { id, scoutCode: `AS-000${id.slice(-1)}`, firstNameAr: name, lastNameAr: 'سالم', firstNameEn: null, lastNameEn: null,
      birthDate: '2015-09-01', age, unitId: 'u-1', stageCode: 'kashafa', stageNameAr: 'الكشافة', stageNameEn: null, status: 'active' },
    level: 2, ladder: LADDER[1], placedLevel: 2,
    rank: { order: 0, code: 'kashafa-acceptance', nameAr: rankName, nameEn: null, since: '2026-10-01', sinceSource: 'rank',
      monthsInRank: months.have, monthsMin: months.need, monthsMax: 3, badgesRequired: 0, stepsCount: null, sourceRef: 'منهج كشافة.pdf ص56' },
    next: nextName
      ? { id: 'r-2', order: 1, code: 'kashafa-beginner', nameAr: nextName, nameEn: null,
          months: { have: months.have, need: months.need, missing: Math.max(months.need - months.have, 0) },
          badges: { have: badges.have, need: badges.need, missing: Math.max(badges.need - badges.have, 0), noteAr: null },
          steps: null, eligible, blockers: [] }
      : null,
    badgesTotal: badges.have, stepsTotal: 0,
    stageDue: { nextLevel: 3, moveOnAge: 15, due: false },
  };
};

const ROSTER: ProgrammeState[] = [
  member('m-1', 'ياسين', 11, 'القبول', 'المبتدئ', { have: 1, need: 1 }, { have: 1, need: 3 }),
  member('m-2', 'زياد', 12, 'القبول', 'المبتدئ', { have: 2, need: 1 }, { have: 3, need: 3 }),
  member('m-3', 'مروان', 13, 'المبتدئ', 'الثاني', { have: 3, need: 6 }, { have: 1, need: 2 }),
];

const CATALOGUE: ProgrammeBadge[] = [
  { id: 'b-1', code: 'kashafa-01', nameAr: 'شارة راكب الدراجة', page: 13, reviewState: 'verified', items: ['1. يذكر أجزاء الدراجة'], itemCount: 9 },
  { id: 'b-2', code: 'kashafa-02', nameAr: 'شارة السباح', page: 15, reviewState: 'verified', items: ['1. يسبح 50 مترًا'], itemCount: 7 },
  { id: 'b-3', code: 'kashafa-22', nameAr: 'شارة المطالع', page: 50, reviewState: 'verified', items: ['1. يقرأ كتابًا'], itemCount: 5 },
  { id: 'b-4', code: 'kashafa-26', nameAr: 'شارة المسامر', page: 57, reviewState: 'needs_visual_review', items: ['1. …'], itemCount: 8 },
];

export const PREVIEW_REPOSITORY: ProgrammeRepository = {
  isConfigured: true,
  ladder: async () => ({ ok: true, data: LADDER }),
  units: async () => ({ ok: true, data: [{ id: 'u-1', nameAr: 'فرقة الفتيان', scope: 'unit' }] }),
  roster: async () => ({ ok: true, data: ROSTER }),
  catalogue: async () => ({ ok: true, data: CATALOGUE }),
  awardRank: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.rank_not_eligible' }),
  awardBadge: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.badge_already_awarded' }),
  revokeBadge: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  recordStep: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.rank_has_no_steps' }),
  undoStep: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  myProgramme: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
};

export function ProgressionPreview() {
  useMemo(() => setProgrammeRepository(PREVIEW_REPOSITORY), []);
  return <Progression />;
}
