import { describe, expect, it } from 'vitest';
import {
  openBlockers,
  progressPercent,
  toLadderStep,
  toProgrammeState,
  type ProgrammeNext,
} from '../../src/core/programme';

/**
 * The progression model as the screens read it.
 *
 * The rules and the numbers are the database's (`app.programme_state`, 0080); what is tested here is that the answer is
 * carried through without being reinterpreted — a null stays null instead of becoming zero, and the one piece of
 * arithmetic in the module (a bar's width) never claims a condition is met.
 */

const state = {
  member: {
    id: 'm-1', scout_code: 'AS-0001', first_name_ar: 'ياسين', last_name_ar: 'سالم',
    first_name_en: null, last_name_en: null, birth_date: '2015-09-01', age: 11,
    unit_id: 'u-1', stage_code: 'kashafa', stage_name_ar: 'الكشافة', stage_name_en: null, status: 'active',
  },
  level: 2,
  ladder: {
    level: 2, min_age: 11, max_age: 14, from_age: 11, to_age: 15, stage_code: 'kashafa',
    name_ar: 'الفتيان (الكشافة)', name_en: null, unit_name_ar: 'فرقة الفتيان', small_group_ar: 'طليعة (6–8 أفراد)',
    slogan_ar: 'كن مستعدًا', colour_ar: 'الأخضر', leader_qualification_ar: 'الشارة الخشبية ومؤهل قائد فتيان',
    source_ref: 'منهج كشافة.pdf ص11', min_badges_per_stage: null, journey_kind: 'progress_card',
    journey_note_ar: 'مغامرتي', journey_ref: 'الدليل التربوى كشافة.pdf ص17',
  },
  placed_level: 2,
  rank: {
    order: 0, code: 'kashafa-acceptance', name_ar: 'القبول', name_en: null, since: '2026-10-01',
    since_source: 'rank', months_in_rank: 2, months_min: 1, months_max: 3, badges_required: 0, steps_count: null,
    source_ref: 'منهج كشافة.pdf ص56',
  },
  next: {
    id: 'r-2', order: 1, code: 'kashafa-beginner', name_ar: 'المبتدئ', name_en: null,
    months: { need_min: 1, need_max: 3, have: 2, missing: 0 },
    badges: { need: 3, have: 1, missing: 2, note_ar: null },
    steps: null,
    eligible: false,
    blockers: [{ code: 'badges', have: 1, need: 3, missing: 2 }],
  },
  badges_total: 1,
  steps_total: 0,
  stage_due: { next_level: 3, move_on_age: 15, due: false },
};

describe('progression state', () => {
  it('carries the server\'s numbers through, including a null where the source states nothing', () => {
    const parsed = toProgrammeState(state);
    expect(parsed.level).toBe(2);
    expect(parsed.rank?.order).toBe(0);
    expect(parsed.next?.badges).toMatchObject({ need: 3, have: 1, missing: 2 });
    expect(parsed.next?.steps).toBeNull();
    expect(parsed.ladder?.minBadgesPerStage).toBeNull();
    // The duration arrives as `need_min`; reading only `need` printed «مش مذكور في المنهج» beside a sentence that
    // said every condition was met, on a payload that carried the number all along.
    expect(parsed.next?.months).toMatchObject({ need: 1, have: 2, missing: 0 });
    expect(openBlockers(parsed.next)).toEqual([{ code: 'badges', missing: 2 }]);
    expect(parsed.stageDue).toEqual({ nextLevel: 3, moveOnAge: 15, due: false });
  });

  it('keeps a member with no programme out of a fake stage', () => {
    const bare = toProgrammeState({
      member: { id: 'm-2', scout_code: 'AS-0002', age: 5, stage_code: 'baraem', stage_name_ar: 'البراعم', status: 'active' },
      level: null, ladder: null, placed_level: null, rank: null, next: null,
      badges_total: 0, steps_total: 0, stage_due: { next_level: null, move_on_age: null, due: false },
    });
    expect(bare.level).toBeNull();
    expect(bare.rank).toBeNull();
    expect(bare.next).toBeNull();
    expect(bare.member.stageNameAr).toBe('البراعم');
  });

  it('reads the stage card\'s band from the ladder, not from the stored maximum', () => {
    const step = toLadderStep({
      level: 3, min_age: 15, max_age: 16, from_age: 15, to_age: 17, stage_code: 'kashaf-motaqadem',
      name_ar: 'الكشاف المتقدم', journey_kind: 'stations',
    });
    expect([step.fromAge, step.toAge]).toEqual([15, 17]);
    expect(step.minBadgesPerStage).toBeNull();
  });
});

describe('the one piece of arithmetic', () => {
  it('fills a bar without ever claiming a condition is met', () => {
    expect(progressPercent({ have: 1, need: 3, missing: 2 })).toBe(33);
    expect(progressPercent({ have: 5, need: 3, missing: 0 })).toBe(100);
    expect(progressPercent({ have: 0, need: 19, missing: 19 })).toBe(0);
  });

  it('draws nothing when the source states no number', () => {
    expect(progressPercent({ have: null, need: null, missing: null })).toBeNull();
    expect(progressPercent({ have: 4, need: 0, missing: 0 })).toBeNull();
  });

  it('derives what is open from the numbers the bar is drawn from, in the curriculum\'s order', () => {
    const next: ProgrammeNext = {
      id: 'r-3',
      order: 2, code: 'x', nameAr: 'الثاني', nameEn: null,
      months: { have: 1, need: 9, missing: 8 },
      badges: { have: 0, need: 4, missing: 4 },
      steps: { have: 3, need: 19, missing: 16 },
      eligible: false,
      blockers: [],
    };
    expect(openBlockers(next)).toEqual([
      { code: 'months', missing: 8 },
      { code: 'badges', missing: 4 },
      { code: 'steps', missing: 16 },
    ]);
    expect(openBlockers(null)).toEqual([]);
  });

  it('a condition that is met is not a chip: 3 of 3 is silence, 2 of 3 is one short', () => {
    const base: ProgrammeNext = {
      id: 'r-2', order: 1, code: 'k', nameAr: 'المبتدئ', nameEn: null,
      months: { have: 2, need: 1, missing: 0 },
      badges: { have: 3, need: 3, missing: 0 },
      steps: null, eligible: true, blockers: [],
    };
    expect(openBlockers(base)).toEqual([]);
    expect(openBlockers({ ...base, badges: { have: 2, need: 3, missing: 1, noteAr: null } }))
      .toEqual([{ code: 'badges', missing: 1 }]);
  });

  it('a duration with no start date is unknown, not zero of six', () => {
    const next: ProgrammeNext = {
      id: 'r-2', order: 1, code: 'k', nameAr: 'المبتدئ', nameEn: null,
      months: { have: null, need: 6, missing: null },
      badges: { have: 0, need: 3, missing: 3, noteAr: null },
      steps: null, eligible: false, blockers: [],
    };
    expect(openBlockers(next).map((b) => b.code)).toEqual(['rank_start_unknown', 'badges']);
  });

  it('ignores the server\'s own missing figure and recomputes it, so a chip cannot contradict its bar', () => {
    const next: ProgrammeNext = {
      id: 'r-2', order: 1, code: 'k', nameAr: 'المبتدئ', nameEn: null,
      months: { have: 2, need: 1, missing: 2 },
      badges: { have: 1, need: 3, missing: 7, noteAr: null },
      steps: null, eligible: false, blockers: [],
    };
    expect(openBlockers(next)).toEqual([{ code: 'badges', missing: 2 }]);
  });
});
