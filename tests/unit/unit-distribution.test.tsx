import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { UnitDistribution } from '../../src/app/pages/UnitDistribution';
import { NO_CAPABILITIES, setCapabilityRepository, type Capabilities } from '../../src/core/capabilities';
import { setMembersRepository, type MemberRow, type MembersQuery, type MembersRepository } from '../../src/core/members';
import {
  setDistributionRepository,
  type DistributionRepository,
  type DistributionStage,
  type MoveRecord,
  type MoveResult,
} from '../../src/core/members/distribution';

/**
 * The distribution screen: who is waiting to be placed, moving a selection in one act, and the record of what moved.
 *
 * The fixtures below are the shape the database returns — one stage with an intake unit, three real units and six
 * members waiting — and the repository records what the screen asked it to do, so the assertions are about the request
 * as well as the sentence.
 */

const unit = (over: Partial<DistributionStage['units'][number]> & { unitId: string; unitCode: string; unitNameAr: string }) => ({
  unitNameEn: over.unitNameAr,
  sectionId: 'sec-a',
  sectionNameAr: 'قطاع أ',
  capacity: 24,
  active: true,
  isIntake: false,
  members: 0,
  activeMembers: 0,
  capacityLeft: 24,
  ...over,
});

const STAGE: DistributionStage = {
  stageId: 'st-ashbal',
  code: 'ashbal',
  nameAr: 'الأشبال',
  nameEn: 'Cubs',
  sort: 10,
  intakeCode: 'INTAKE-ASHBAL',
  units: [
    unit({ unitId: 'u-1', unitCode: 'A-AS-1', unitNameAr: 'أشبال أ ١', activeMembers: 22, members: 22, capacityLeft: 2 }),
    unit({ unitId: 'u-2', unitCode: 'A-AS-2', unitNameAr: 'أشبال أ ٢' }),
    unit({
      unitId: 'u-intake',
      unitCode: 'INTAKE-ASHBAL',
      unitNameAr: 'غير موزعين — الأشبال',
      isIntake: true,
      capacity: 500,
      members: 2,
      activeMembers: 2,
      capacityLeft: 498,
    }),
  ],
};

const NO_INTAKE: DistributionStage = {
  stageId: 'st-zahrat',
  code: 'zahrat',
  nameAr: 'الزهرات',
  nameEn: 'Guides',
  sort: 20,
  intakeCode: 'INTAKE-ZAHRAT',
  units: [unit({ unitId: 'u-z-1', unitCode: 'A-ZH-1', unitNameAr: 'زهرات أ ١' })],
};

const member = (id: string, nameAr: string, code: string, unitId: string, unitNameAr: string): MemberRow => ({
  memberId: id,
  scoutCode: code,
  nameAr,
  nameEn: null,
  gender: 'male',
  birthDate: '2014-04-01',
  status: 'active',
  stageCode: 'ashbal',
  stageNameAr: 'الأشبال',
  stageNameEn: 'Cubs',
  unitCode: unitId,
  unitNameAr,
  unitNameEn: unitNameAr,
  synthetic: false,
});

const WAITING = [
  member('m-1', 'أحمد سيد إبراهيم', 'AS-1001', 'u-intake', 'غير موزعين — الأشبال'),
  member('m-2', 'يوسف طارق عبد الله', 'AS-1002', 'u-intake', 'غير موزعين — الأشبال'),
];

const MOVES: MoveRecord[] = [
  {
    occurredAt: '2026-12-26T18:20:00Z',
    actorName: 'مصطفى عاطف',
    batch: 'batch-1',
    memberId: 'm-9',
    memberName: 'مالك أشرف',
    scoutCode: 'AS-1007',
    fromUnit: 'غير موزعين — الأشبال',
    fromUnitCode: 'INTAKE-ASHBAL',
    toUnit: 'أشبال أ 1',
    toUnitCode: 'A-AS-1',
  },
];

interface Recorded {
  moves: { ids: string[]; unitId: string }[];
}

const distribution = (options: { stages?: DistributionStage[]; move?: () => Promise<MoveResult>; moves?: MoveRecord[] } = {}) => {
  const recorded: Recorded = { moves: [] };
  const repo: DistributionRepository = {
    isConfigured: true,
    async load() {
      return { ok: true, snapshot: { stages: options.stages ?? [STAGE] } };
    },
    async move(ids, unitId) {
      recorded.moves.push({ ids, unitId });
      if (options.move) return options.move();
      return { ok: true, outcome: { moved: ids.length, unchanged: 0, batch: 'batch-2', toUnit: 'A-AS-2', from: { 'INTAKE-ASHBAL': ids.length } } };
    },
    async moves() {
      return { ok: true, moves: options.moves ?? MOVES };
    },
    async createIntakeUnit() {
      return { ok: true, unitId: 'u-new-intake' };
    },
  };
  return { repo, recorded };
};

const members = (rows: MemberRow[]) => {
  const asked: MembersQuery[] = [];
  const repo: MembersRepository = {
    isConfigured: true,
    async search(query) {
      asked.push(query);
      const page = rows.filter((row) => !query.unitId || row.unitCode === query.unitId);
      return { ok: true, page: { rows: page, total: page.length } };
    },
  };
  return { repo, asked };
};

const capabilities = (granted: Partial<Capabilities>) => ({
  isConfigured: true,
  load: async () => ({ ...NO_CAPABILITIES, ...granted }),
});

const renderScreen = () =>
  render(
    <MemoryRouter>
      <UnitDistribution />
    </MemoryRouter>,
  );

afterEach(() => {
  setDistributionRepository(null);
  setMembersRepository(null);
  setCapabilityRepository(null);
});

describe('the distribution screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says the backend is not connected and shows no names', async () => {
    setDistributionRepository({
      isConfigured: false,
      async load() {
        return { ok: false, reason: 'not_configured', messageKey: 'members.distribution.states.not_configured' };
      },
      async move() {
        return { ok: false, problem: { code: 'not_configured', params: {} } };
      },
      async moves() {
        return { ok: false, reason: 'not_configured', messageKey: 'members.distribution.states.not_configured' };
      },
      async createIntakeUnit() {
        return { ok: false, problem: { code: 'not_configured', params: {} } };
      },
    });
    setMembersRepository(members([]).repo);
    renderScreen();
    expect(await screen.findByText('الخادم غير موصول')).toBeInTheDocument();
    expect(screen.queryByText('أحمد سيد إبراهيم')).toBeNull();
  });

  it('lists the stage with its waiting count, and opens the members waiting in its intake unit', async () => {
    const { repo, recorded } = distribution();
    const memberRepo = members(WAITING);
    setDistributionRepository(repo);
    setMembersRepository(memberRepo.repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    expect(await screen.findByText('الأشبال')).toBeInTheDocument();
    // Two waiting, counted from the intake unit — the number the owner opens the screen for.
    expect(await screen.findByText('اتنين مستنيين التوزيع')).toBeInTheDocument();
    // The stage with waiting members opens itself, and the list is read by the intake unit only.
    expect(await screen.findByText('أحمد سيد إبراهيم')).toBeInTheDocument();
    expect(memberRepo.asked.map((query) => query.unitId)).toEqual(['u-intake']);
    expect(recorded.moves).toEqual([]);
  });

  it('moves a selection after a confirmation that states the number and the destination', async () => {
    const user = userEvent.setup();
    const { repo, recorded } = distribution();
    setDistributionRepository(repo);
    setMembersRepository(members(WAITING).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    const first = await screen.findByLabelText('اختار أحمد سيد إبراهيم');
    const second = await screen.findByLabelText('اختار يوسف طارق عبد الله');
    await user.click(first);
    await user.click(second);

    expect(screen.getByText('المحدد: 2')).toBeInTheDocument();
    // Nothing has moved yet: the button opens the confirmation, it does not act.
    await user.selectOptions(screen.getByLabelText('انقل إلى'), 'u-2');
    await user.click(screen.getByRole('button', { name: 'انقل المحدد' }));
    expect(recorded.moves).toEqual([]);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/اتنين|عضوين/)).toBeInTheDocument();
    expect(within(dialog).getByText(/أشبال أ ٢/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'تأكيد النقل' }));
    expect(recorded.moves).toEqual([{ ids: ['m-1', 'm-2'], unitId: 'u-2' }]);
    expect(await screen.findByText(/اتنقل عضوين إلى «أشبال أ ٢»\./)).toBeInTheDocument();
  });

  it('turns a refusal into the sentence the database meant', async () => {
    const user = userEvent.setup();
    const { repo } = distribution({
      move: async () => ({ ok: false, problem: { code: 'unit_full', params: { unit: 'A-AS-1', capacity: '24' } } }),
    });
    setDistributionRepository(repo);
    setMembersRepository(members(WAITING).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    await user.click(await screen.findByLabelText('اختار أحمد سيد إبراهيم'));
    await user.selectOptions(screen.getByLabelText('انقل إلى'), 'u-1');
    await user.click(screen.getByRole('button', { name: 'انقل المحدد' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'تأكيد النقل' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('الفرقة «A-AS-1» كاملة (24 أعضاء).');
  });

  it('offers the intake unit where a stage has none, and only to an account that may create one', async () => {
    const { repo } = distribution({ stages: [NO_INTAKE] });
    setDistributionRepository(repo);
    setMembersRepository(members([]).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    // The stage with no waiting members does not open itself; opening it is the person's click.
    const stage = await screen.findByRole('button', { name: /الزهرات/ });
    await userEvent.setup().click(stage);
    expect(await screen.findByText('مفيش فرقة استقبال للمرحلة دي')).toBeInTheDocument();
    expect(screen.getByText(/INTAKE-ZAHRAT/)).toBeInTheDocument();
    // The organisation area is not held by this account, so the create control is absent from the document.
    expect(screen.queryByRole('button', { name: 'اعمل فرقة استقبال' })).toBeNull();
  });

  it('shows the record of moves with who, when, from and to', async () => {
    const user = userEvent.setup();
    const { repo } = distribution();
    setDistributionRepository(repo);
    setMembersRepository(members(WAITING).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    await screen.findByText('الأشبال');
    await user.click(screen.getByRole('button', { name: 'سجل النقل' }));

    expect(await screen.findByText('مالك أشرف')).toBeInTheDocument();
    expect(screen.getByText('مصطفى عاطف')).toBeInTheDocument();
    // The log names the units a person knows; the code travels beside the name, not instead of it.
    expect(screen.getByText('غير موزعين — الأشبال')).toBeInTheDocument();
    expect(screen.getByText('أشبال أ 1')).toBeInTheDocument();
    expect(screen.getByText('INTAKE-ASHBAL')).toBeInTheDocument();
  });

  it('does not offer a selection to an account that may read the distribution but not move anybody', async () => {
    const { repo } = distribution();
    setDistributionRepository(repo);
    setMembersRepository(members(WAITING).repo);
    setCapabilityRepository(capabilities({ members: true }));
    renderScreen();

    expect(await screen.findByText('أحمد سيد إبراهيم')).toBeInTheDocument();
    expect(screen.queryByLabelText('اختار أحمد سيد إبراهيم')).toBeNull();
    expect(screen.queryByRole('button', { name: 'انقل المحدد' })).toBeNull();
  });
});
