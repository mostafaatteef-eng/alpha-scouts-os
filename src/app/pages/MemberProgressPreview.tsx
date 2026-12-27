/**
 * Development harness for the scout's progression page: the real screen over a fixed repository.
 *
 * The scout is in الجوالة — the one stage whose curriculum states a minimum across the whole stage (nine badges) and
 * the one with three tracks — so the page is judged on the fullest state the source produces.
 */
import { useMemo } from 'react';
import { setProgrammeRepository, type MyProgramme, type ProgrammeRepository } from '../../core/programme';
import { MemberProgress } from './MemberProgress';

const DATA: MyProgramme = {
  member: { id: 'm-1', scoutCode: 'AS-0007', firstNameAr: 'يوسف', lastNameAr: 'سالم', firstNameEn: null, lastNameEn: null,
    birthDate: '2005-04-12', age: 21, unitId: 'u-1', stageCode: 'jawala', stageNameAr: 'الجوالة', stageNameEn: null, status: 'active' },
  level: 4,
  ladder: { level: 4, minAge: 17, maxAge: 26, fromAge: 17, toAge: 26, stageCode: 'jawala', nameAr: 'الجوالة', nameEn: null,
    unitNameAr: 'عشيرة', smallGroupAr: 'رهط (6–8 جوالين)', sloganAr: 'تنمية المجتمع', colourAr: 'الأحمر',
    leaderQualificationAr: 'قائد العشيرة: 21 سنة على الأقل ومؤهل لقيادة عشيرة جوالة', sourceRef: 'منهج الجوالة.pdf ص9',
    minBadgesPerStage: 9, journeyKind: 'tracks', journeyNoteAr: null, journeyRef: null },
  placedLevel: 4,
  rank: { order: 1, code: 'jawala-beginner', nameAr: 'المبتدئ', nameEn: null, since: '2026-08-01', sinceSource: 'rank',
    monthsInRank: 4, monthsMin: 6, monthsMax: 9, badgesRequired: 2, stepsCount: null, sourceRef: 'منهج الجوالة.pdf ص52' },
  next: { id: 'r-3', order: 2, code: 'jawala-second', nameAr: 'الثاني', nameEn: null,
    months: { have: 4, need: 6, missing: 2 },
    badges: { have: 2, need: 3, missing: 1, noteAr: null },
    steps: null, eligible: false,
    blockers: [{ code: 'months', have: 4, need: 6, missing: 2 }, { code: 'badges', have: 2, need: 3, missing: 1 }] },
  badgesTotal: 2, stepsTotal: 0,
  stageDue: { nextLevel: null, moveOnAge: null, due: false },
  badges: [
    { id: 'b1', code: 'jawala-06', nameAr: 'شارة تنمية المجتمع', page: 13, earned: true, awardedOn: '2026-09-20' },
    { id: 'b2', code: 'jawala-09', nameAr: 'شارة البحاثة', page: 17, earned: true, awardedOn: '2026-10-02' },
    { id: 'b3', code: 'jawala-12', nameAr: 'شارة المبرمج', page: 20, earned: false, awardedOn: null },
    { id: 'b4', code: 'jawala-14', nameAr: 'شارة المصمم', page: 22, earned: false, awardedOn: null },
    { id: 'b5', code: 'jawala-20', nameAr: 'شارة المسعف', page: 27, earned: false, awardedOn: null },
  ],
  stageBadgesMin: 9,
  tracks: [
    { code: 'jawala-scientific', nameAr: 'المسار العلمي' },
    { code: 'jawala-innovative', nameAr: 'المسار الابتكاري' },
    { code: 'jawala-humanitarian', nameAr: 'المسار الإنساني' },
  ],
};

const repository: ProgrammeRepository = {
  isConfigured: true,
  ladder: async () => ({ ok: true, data: [] }),
  units: async () => ({ ok: true, data: [] }),
  roster: async () => ({ ok: true, data: [] }),
  catalogue: async () => ({ ok: true, data: [] }),
  awardRank: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  awardBadge: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  revokeBadge: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  recordStep: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  undoStep: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  myProgramme: async () => ({ ok: true, data: DATA }),
};

export function MemberProgressPreview() {
  useMemo(() => setProgrammeRepository(repository), []);
  return <MemberProgress />;
}
