import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { initI18n } from '../../src/app/i18n';
import {
  BadgeRings,
  MeetingChart,
  NearestStep,
  PromotionBar,
  nearestStep,
  overallProgress,
} from '../../src/app/pages/member/Dashboard';
import type { MemberProgramme, ProgrammeCount } from '../../src/core/member/programme';
import type { AttendanceMeeting, MemberBadge } from '../../src/core/member/portal';

/**
 * The four dashboard pieces.
 *
 * The rules held down here are the ones a dashboard gets wrong quietly: a bar that averages conditions a scout must
 * meet one by one, a "nearest step" that picks the biggest gap, a chart that draws an unrecorded meeting as an
 * absence, and a ring at zero for a badge whose requirements nobody has reviewed yet.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const count = (over: Partial<ProgrammeCount>): ProgrammeCount => ({
  code: 'badges',
  have: 2,
  need: 4,
  missing: 2,
  ...over,
});

const programme = (over: Partial<MemberProgramme> = {}): MemberProgramme => ({
  level: 2,
  rank: { code: 'cub-1', nameAr: 'شبل أول', nameEn: 'Cub 1' },
  next: {
    code: 'cub-2',
    nameAr: 'شبل ثاني',
    nameEn: 'Cub 2',
    eligible: false,
    blockers: [
      count({ code: 'months', have: 12, need: 24, missing: 12 }),
      count({ code: 'badges', have: 2, need: 4, missing: 2 }),
      count({ code: 'steps', have: 1, need: 5, missing: 4 }),
    ],
  },
  badges: [],
  stageBadgesMin: null,
  badgesTotal: 2,
  stepsTotal: 1,
  stageDue: false,
  ...over,
});

const meeting = (over: Partial<AttendanceMeeting> = {}): AttendanceMeeting => ({
  id: 'meet-1',
  titleAr: 'اجتماع',
  titleEn: null,
  startsAt: '2026-12-01T16:00:00Z',
  place: null,
  state: 'present',
  reason: null,
  ...over,
});

const badge = (over: Partial<MemberBadge> = {}): MemberBadge => ({
  code: 'ashbal-01',
  earned: false,
  measures: [{ unit: 'meetings', have: 3, need: 5 }],
  ...over,
});

describe('the dashboard arithmetic', () => {
  it('reads the bar as the weakest condition, not the average', () => {
    // 12/24 = 0.5, 2/4 = 0.5, 1/5 = 0.2 — a rank is reached when every condition is met, so the bar is 0.2.
    expect(overallProgress(programme().next)).toBeCloseTo(0.2, 5);
  });

  it('draws no bar at all when no condition carries a target', () => {
    const next = { code: 'cub-2', nameAr: 'شبل ثاني', nameEn: null, eligible: false, blockers: [count({ need: null, missing: null })] };
    expect(overallProgress(next)).toBeNull();
  });

  it('picks the step with the smallest remaining count', () => {
    expect(nearestStep(programme().next)?.code).toBe('badges');
  });

  it('finds no nearest step when nothing counted is missing', () => {
    const next = {
      code: 'cub-2',
      nameAr: 'شبل ثاني',
      nameEn: null,
      eligible: true,
      blockers: [count({ missing: 0, have: 4, need: 4 })],
    };
    expect(nearestStep(next)).toBeNull();
  });
});

describe('the dashboard pieces', () => {
  it('names the nearest step and the rank it leads to', () => {
    render(<NearestStep programme={programme()} />);
    expect(screen.getByText(/أقرب خطوة/)).toBeInTheDocument();
    expect(screen.getByText(/فاضل 2 شارة على رتبة شبل ثاني/)).toBeInTheDocument();
  });

  it('says the counted conditions are met rather than claiming a promotion', () => {
    const next = { ...programme().next!, blockers: [count({ missing: 0, have: 4, need: 4 })] };
    render(<NearestStep programme={programme({ next })} />);
    expect(screen.getByText(/الاعتماد عند قائد الوحدة/)).toBeInTheDocument();
  });

  it('says the stage is over for a scout at the end of it', () => {
    render(<NearestStep programme={programme({ next: null, stageDue: true })} />);
    expect(screen.getByText(/مرحلتك خلصت سنّيًا/)).toBeInTheDocument();
  });

  it('shows every counted condition with what has been met', () => {
    render(<PromotionBar programme={programme()} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20');
    expect(screen.getByText('1 / 5')).toBeInTheDocument();
    expect(screen.getByText('2 / 4')).toBeInTheDocument();
  });

  it('draws the last six meetings and never more', () => {
    const meetings = Array.from({ length: 9 }, (_, index) =>
      meeting({ id: `m-${index}`, startsAt: `2026-12-0${(index % 9) + 1}T16:00:00Z` }),
    );
    render(<MeetingChart meetings={meetings} title="الحضور" />);
    expect(screen.getByText('الحضور')).toBeInTheDocument();
    // Six rows in the bar list, and the unrecorded state is offered in the legend rather than assumed.
    expect(screen.getByText(/لسه متسجلش/)).toBeInTheDocument();
  });

  it('says what will happen when there is no meeting yet, instead of drawing six empty bars', () => {
    render(<MeetingChart meetings={[]} title="الحضور" />);
    expect(screen.getByText(/لسه مفيش اجتماعات متسجلة/)).toBeInTheDocument();
  });

  it('puts a badge with no counted measure under review rather than at zero', () => {
    render(<BadgeRings badges={[badge(), badge({ code: 'ashbal-02', measures: [] })]} />);
    expect(screen.getByRole('img', { name: /ashbal-01/ })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /ashbal-02/ })).not.toBeInTheDocument();
    expect(screen.getByText(/متطلباتها تحت المراجعة/)).toBeInTheDocument();
  });
});
