import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Progression } from '../../src/app/pages/Progression';
import {
  setProgrammeRepository,
  type ProgrammeLadderStep,
  type ProgrammeRepository,
  type ProgrammeState,
} from '../../src/core/programme';

/**
 * The leader's progression screen: a chip appears only when the number behind it is short, and it is the number the
 * bar draws.
 *
 * The defect this guards against was on screen: a bar reading «2 / 1» with «ناقصك شهران» beside it, because the chip
 * took its figure from one answer and the bar from another. The chips are now derived from the bar's own numbers
 * (`openBlockers`), and this test walks the roster the way a leader does: the eligible member shows no chip at all,
 * the short one shows exactly the conditions that are short.
 */

const LADDER: ProgrammeLadderStep[] = [
  { level: 2, minAge: 11, maxAge: 14, fromAge: 11, toAge: 15, stageCode: 'kashafa', nameAr: 'الفتيان (الكشافة)', nameEn: null,
    unitNameAr: 'فرقة الفتيان', smallGroupAr: 'طليعة (6–8 أفراد)', sloganAr: 'كن مستعدًا', colourAr: 'الأخضر',
    leaderQualificationAr: 'الشارة الخشبية ومؤهل قائد فتيان', sourceRef: 'منهج كشافة.pdf ص11',
    minBadgesPerStage: null, journeyKind: 'progress_card', journeyNoteAr: null, journeyRef: null },
];

const build = (id: string, name: string, months: { have: number; need: number }, badges: { have: number; need: number }): ProgrammeState => ({
  member: { id, scoutCode: `AS-${id}`, firstNameAr: name, lastNameAr: 'سالم', firstNameEn: null, lastNameEn: null,
    birthDate: '2015-09-01', age: 11, unitId: 'u-1', stageCode: 'kashafa', stageNameAr: 'الكشافة', stageNameEn: null, status: 'active' },
  level: 2, ladder: LADDER[0], placedLevel: 2,
  rank: { order: 0, code: 'kashafa-acceptance', nameAr: 'القبول', nameEn: null, since: '2026-10-01', sinceSource: 'rank',
    monthsInRank: months.have, monthsMin: months.need, monthsMax: 3, badgesRequired: 0, stepsCount: null, sourceRef: 'منهج كشافة.pdf ص56' },
  next: { id: 'r-2', order: 1, code: 'kashafa-beginner', nameAr: 'المبتدئ', nameEn: null,
    months: { ...months, missing: Math.max(months.need - months.have, 0) },
    badges: { ...badges, missing: Math.max(badges.need - badges.have, 0), noteAr: null },
    steps: null,
    eligible: months.have >= months.need && badges.have >= badges.need,
    blockers: [] },
  badgesTotal: badges.have, stepsTotal: 0,
  stageDue: { nextLevel: 3, moveOnAge: 15, due: false },
});

const ROSTER = [
  build('m-1', 'ياسين', { have: 1, need: 1 }, { have: 1, need: 3 }),
  build('m-2', 'زياد', { have: 2, need: 1 }, { have: 3, need: 3 }),
];

const repository: ProgrammeRepository = {
  isConfigured: true,
  ladder: async () => ({ ok: true, data: LADDER }),
  units: async () => ({ ok: true, data: [{ id: 'u-1', nameAr: 'فرقة الفتيان', scope: 'unit' }] }),
  roster: async () => ({ ok: true, data: ROSTER }),
  catalogue: async () => ({ ok: true, data: [] }),
  awardRank: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.rank_not_eligible' }),
  awardBadge: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.badge_already_awarded' }),
  revokeBadge: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  recordStep: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  undoStep: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
  myProgramme: async () => ({ ok: false, reason: 'error', messageKey: 'progression.problem.failed' }),
};

beforeAll(async () => {
  await initI18n('ar');
  setProgrammeRepository(repository);
});

describe('the leader progression screen', () => {
  it('shows one chip per condition that is short, and none for a condition that is met', async () => {
    render(<MemoryRouter><Progression /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText(/ياسين/).length).toBeGreaterThan(0));

    // ياسين: المدة 1 من 1 (مستوفاة)، الشارات 1 من 3 (ناقصة اثنتين) — شريحة واحدة فقط، في ملف العضو.
    const panel = () => document.querySelector('.pg-panel') as HTMLElement;
    await waitFor(() => expect(panel()).not.toBeNull());
    const chips = await within(panel()).findAllByText(/متبقي/);
    expect(chips).toHaveLength(1);
    expect(chips[0].textContent).toBe('متبقي: شارتان');

    // زياد: 2 من 1 و3 من 3 — ولا شرط ناقص، فمافيش شريحة في ملفه.
    await userEvent.click(screen.getAllByText(/زياد/)[0]);
    await waitFor(() => expect(within(panel()).queryAllByText(/متبقي/)).toHaveLength(0));
    expect(within(panel()).getByText(/كل شروط المنهج اتحققت/)).toBeInTheDocument();
  });
});
