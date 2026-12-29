import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { UnitDistribution } from '../../src/app/pages/UnitDistribution';
import { NO_CAPABILITIES, setCapabilityRepository, type Capabilities } from '../../src/core/capabilities';
import { setAuthProvider, type AuthProvider } from '../../src/core/auth';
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
  intakeDesignated: false,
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
    async designateIntake() {
      return { ok: true, unitId: 'u-1' };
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
  setAuthProvider(null);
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
    expect(await screen.findByText('مفيش بيانات للعرض')).toBeInTheDocument();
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

  it('counts the members of a unit the owner named as the waiting room, not only a coded one', async () => {
    // The live case, which 0094 got wrong: the organisation's waiting rooms are units it named itself (`UN-KASHAFA`,
    // …). 0094 counted only units whose code was `INTAKE-<stage>`, so every stage said «مفيش حد مستني» while 38 members
    // sat in exactly those units. The counter has to follow the designation, and the members have to be visible.
    const named: DistributionStage = {
      stageId: 'st-kashafa',
      code: 'kashafa',
      nameAr: 'الكشافة',
      nameEn: 'Scouts',
      sort: 20,
      intakeCode: 'INTAKE-KASHAFA',
      units: [
        unit({
          unitId: 'u-named', unitCode: 'UN-KASHAFA', unitNameAr: 'غير موزعين — كشافة',
          isIntake: true, intakeDesignated: true, capacity: 500, members: 12, activeMembers: 12, capacityLeft: 488,
        }),
        unit({ unitId: 'u-k-1', unitCode: 'UN-KASHAFA-1', unitNameAr: 'كشافة 1' }),
      ],
    };
    const waiting = Array.from({ length: 12 }, (_, index) =>
      member(`k-${index}`, `كشاف ${index + 1}`, `AS-20${index}`, 'u-named', 'غير موزعين — كشافة'));

    const { repo } = distribution({ stages: [named] });
    setDistributionRepository(repo);
    setMembersRepository(members(waiting).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    expect(await screen.findByText('الكشافة')).toBeInTheDocument();
    // Twelve, not zero: the number the person opens the screen to see.
    // 12 takes the Arabic `many` form, so the sentence is «12 مستني التوزيع».
    expect(await screen.findByText(/12\s*مستني/)).toBeInTheDocument();
    expect(await screen.findByText('كشاف 1')).toBeInTheDocument();
    expect(screen.getByText('كشاف 12')).toBeInTheDocument();
    // And it says the waiting room is the one he named, not one a code named for him.
    expect(screen.getByText('فرقة الاستقبال اللي حددتها: غير موزعين — كشافة')).toBeInTheDocument();
  });

  it('never says nobody is waiting for a stage that has no waiting room at all', async () => {
    // The live state before anybody designates: members sit in units the organisation named itself, no unit is the
    // waiting room, so the stage cannot count them. «مفيش حد مستني» would read as an answer and hide 11 people. The head
    // asks for the room instead.
    const undesignated: DistributionStage = {
      stageId: 'st-murshidat',
      code: 'murshidat',
      nameAr: 'المرشدات',
      nameEn: 'Rangers',
      sort: 25,
      intakeCode: 'INTAKE-MURSHIDAT',
      units: [
        unit({ unitId: 'u-m-1', unitCode: 'UN-MURSHIDAT', unitNameAr: 'غير موزعين — مرشدات', members: 11, activeMembers: 11 }),
      ],
    };
    const { repo } = distribution({ stages: [undesignated] });
    setDistributionRepository(repo);
    setMembersRepository(members([]).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    const stage = await screen.findByRole('button', { name: /المرشدات/ });
    expect(within(stage).getByText('محتاجة فرقة استقبال')).toBeInTheDocument();
    expect(within(stage).queryByText(/مفيش حد مستني/)).toBeNull();
  });

  it('lets the owner name the waiting room when the stage has none', async () => {
    const user = userEvent.setup();
    const named: DistributionStage = {
      stageId: 'st-zahrat',
      code: 'zahrat',
      nameAr: 'الزهرات',
      nameEn: 'Guides',
      sort: 30,
      intakeCode: 'INTAKE-ZAHRAT',
      units: [unit({ unitId: 'u-z-1', unitCode: 'UN-ZAHRAT', unitNameAr: 'غير موزعين — زهرات', members: 10, activeMembers: 10 })],
    };
    const calls: { stageId: string; unitId: string | null }[] = [];
    const { repo } = distribution({ stages: [named] });
    setDistributionRepository({
      ...repo,
      async designateIntake(stageId, unitId) {
        calls.push({ stageId, unitId });
        return { ok: true, unitId: unitId ?? '' };
      },
    });
    setMembersRepository(members([]).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true, configuration: true }));
    renderScreen();

    await user.click(await screen.findByRole('button', { name: /الزهرات/ }));
    await user.click(await screen.findByRole('button', { name: 'دي فرقة الاستقبال' }));
    expect(calls).toEqual([{ stageId: 'st-zahrat', unitId: 'u-z-1' }]);
    expect(await screen.findByText(/بقت فرقة استقبال مرحلة «الزهرات»/)).toBeInTheDocument();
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

  it('turns a refused read into a way forward, not a dead end', async () => {
    const user = userEvent.setup();
    // The live case: the session that read the screen held nothing, so the function refused with 42501. That answer is
    // about the moment, not about the person — the screen has to say which account is wrong and let them try again.
    let calls = 0;
    const { repo } = distribution();
    const refusing: DistributionRepository = {
      ...repo,
      async load() {
        calls += 1;
        if (calls === 1) return { ok: false, reason: 'forbidden', messageKey: 'members.distribution.states.forbidden' };
        return repo.load();
      },
    };
    setDistributionRepository(refusing);
    setMembersRepository(members(WAITING).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    expect(await screen.findByText('مالكش صلاحية')).toBeInTheDocument();
    expect(screen.getByText(/الحساب اللي داخل دلوقتي مش عليه صلاحية عرض الأعضاء/)).toBeInTheDocument();
    // Both ways out are on the screen: the account that holds the area, and another try with this one.
    expect(screen.getByRole('link', { name: 'الذهاب إلى تسجيل الدخول' })).toHaveAttribute('href', '/login');

    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('الأشبال')).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('reads again by itself when the session changes, so a sign-in is enough and a reload is not needed', async () => {
    // A session that starts holding nothing and then changes: the first read is refused, and nobody clicks anything.
    const listeners: (() => void)[] = [];
    setAuthProvider({
      id: 'supabase',
      isConfigured: true,
      onSessionChange(listener: () => void) {
        listeners.push(listener);
        return () => {
          const at = listeners.indexOf(listener);
          if (at >= 0) listeners.splice(at, 1);
        };
      },
    } as unknown as AuthProvider);

    let calls = 0;
    const { repo } = distribution();
    setDistributionRepository({
      ...repo,
      async load() {
        calls += 1;
        if (calls === 1) return { ok: false, reason: 'forbidden', messageKey: 'members.distribution.states.forbidden' };
        return repo.load();
      },
    });
    setMembersRepository(members(WAITING).repo);
    setCapabilityRepository(capabilities({ members: true, membersUpdate: true }));
    renderScreen();

    expect(await screen.findByText('مالكش صلاحية')).toBeInTheDocument();
    expect(listeners).toHaveLength(1);

    // The provider reports the session the person just opened; the screen asks the database again on its own.
    await act(async () => {
      for (const listener of listeners) listener();
    });
    expect(await screen.findByText('الأشبال')).toBeInTheDocument();
    expect(calls).toBe(2);
  });
});
