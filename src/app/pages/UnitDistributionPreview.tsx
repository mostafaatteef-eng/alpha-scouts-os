import { useEffect, useState } from 'react';
import { UnitDistribution } from './UnitDistribution';
import { setMembersRepository, type MemberRow, type MembersRepository, type MembersResult } from '../../core/members';
import {
  setDistributionRepository,
  type DistributionRepository,
  type DistributionSnapshot,
  type DistributionStage,
  type IntakeResult,
  type MoveRecord,
  type MoveResult,
  type MovesResult,
} from '../../core/members/distribution';

/**
 * Development harness for the distribution screen.
 *
 * Fixed fixtures, not a live read: the screen needs a session, a structure and members, and a build with no backend has
 * none of them. The fixtures behave like the server in the one way that matters here — a move really moves the fixture
 * rows, so the counts after a move are the counts the screen would show.
 */

interface FixtureUnit {
  unitId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  sectionId: string;
  sectionName: string;
  capacity: number;
  isIntake: boolean;
  /** The owner named this unit as the stage's waiting room, whatever its code says. */
  designated?: boolean;
}

interface FixtureStage {
  stageId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  sort: number;
  intakeCode: string;
  units: FixtureUnit[];
}

interface FixtureMember {
  memberId: string;
  scoutCode: string;
  nameAr: string;
  unitId: string;
  status: 'active' | 'applicant';
}

const STAGES: FixtureStage[] = [
  {
    stageId: 'st-ashbal', code: 'ashbal', nameAr: 'الأشبال', nameEn: 'Cubs', sort: 10, intakeCode: 'INTAKE-ASHBAL',
    units: [
      { unitId: 'u-as-1', code: 'A-AS-1', nameAr: 'أشبال أ 1', nameEn: 'Cubs A1', sectionId: 'sec-a', sectionName: 'قطاع أ', capacity: 24, isIntake: false },
      { unitId: 'u-as-2', code: 'A-AS-2', nameAr: 'أشبال أ 2', nameEn: 'Cubs A2', sectionId: 'sec-a', sectionName: 'قطاع أ', capacity: 24, isIntake: false },
      { unitId: 'u-as-3', code: 'A-AS-3', nameAr: 'أشبال أ 3', nameEn: 'Cubs A3', sectionId: 'sec-a', sectionName: 'قطاع أ', capacity: 24, isIntake: false },
      { unitId: 'u-as-intake', code: 'INTAKE-ASHBAL', nameAr: 'غير موزعين — الأشبال', nameEn: 'Unplaced — Cubs', sectionId: 'sec-a', sectionName: 'قطاع أ', capacity: 500, isIntake: true },
    ],
  },
  {
    stageId: 'st-kashafa', code: 'kashafa', nameAr: 'الكشافة', nameEn: 'Scouts', sort: 20, intakeCode: 'INTAKE-KASHAFA',
    units: [
      { unitId: 'u-ka-1', code: 'A-KA-1', nameAr: 'كشافة أ 1', nameEn: 'Scouts A1', sectionId: 'sec-a', sectionName: 'قطاع أ', capacity: 32, isIntake: false },
      { unitId: 'u-ka-2', code: 'A-KA-2', nameAr: 'كشافة أ 2', nameEn: 'Scouts A2', sectionId: 'sec-a', sectionName: 'قطاع أ', capacity: 32, isIntake: false },
      // The live case: the organisation named its own waiting room (`UN-KASHAFA`), so nothing about the code
      // identifies it. The owner designated it, and that designation is what the count follows.
      { unitId: 'u-ka-intake', code: 'UN-KASHAFA', nameAr: 'غير موزعين — الكشافة', nameEn: 'Unplaced — Scouts', sectionId: 'sec-a', sectionName: 'قطاع أ', capacity: 500, isIntake: false, designated: true },
    ],
  },
  {
    stageId: 'st-zahrat', code: 'zahrat', nameAr: 'الزهرات', nameEn: 'Guides', sort: 30, intakeCode: 'INTAKE-ZAHRAT',
    units: [
      { unitId: 'u-zh-1', code: 'A-ZH-1', nameAr: 'زهرات أ 1', nameEn: 'Guides A1', sectionId: 'sec-b', sectionName: 'قطاع ب', capacity: 24, isIntake: false },
      // No intake unit yet: this stage draws the "create the intake unit" control.
    ],
  },
];

const MEMBERS: FixtureMember[] = [
  { memberId: 'm-01', scoutCode: 'AS-1001', nameAr: 'أحمد سيد إبراهيم', unitId: 'u-as-intake', status: 'active' },
  { memberId: 'm-02', scoutCode: 'AS-1002', nameAr: 'يوسف طارق عبد الله', unitId: 'u-as-intake', status: 'active' },
  { memberId: 'm-03', scoutCode: 'AS-1003', nameAr: 'كريم حسام الدين', unitId: 'u-as-intake', status: 'active' },
  { memberId: 'm-04', scoutCode: 'AS-1004', nameAr: 'عمر مصطفى فؤاد', unitId: 'u-as-intake', status: 'active' },
  { memberId: 'm-05', scoutCode: 'AS-1005', nameAr: 'نور الدين سامي', unitId: 'u-as-intake', status: 'active' },
  { memberId: 'm-06', scoutCode: 'AS-1006', nameAr: 'زياد محمد فتحي', unitId: 'u-as-intake', status: 'applicant' },
  { memberId: 'm-07', scoutCode: 'AS-1007', nameAr: 'مالك أشرف', unitId: 'u-as-1', status: 'active' },
  { memberId: 'm-08', scoutCode: 'AS-1008', nameAr: 'حسن عمرو', unitId: 'u-as-1', status: 'active' },
  { memberId: 'm-09', scoutCode: 'AS-1009', nameAr: 'مريم خالد حسن', unitId: 'u-zh-1', status: 'active' },
  { memberId: 'm-10', scoutCode: 'AS-1010', nameAr: 'سيف الدين عادل', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-11', scoutCode: 'AS-1011', nameAr: 'طه محمود شريف', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-12', scoutCode: 'AS-1012', nameAr: 'أنس خالد فؤاد', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-13', scoutCode: 'AS-1013', nameAr: 'يحيى سامي رشاد', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-14', scoutCode: 'AS-1014', nameAr: 'عبد الرحمن عمرو', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-15', scoutCode: 'AS-1015', nameAr: 'مروان أحمد صابر', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-16', scoutCode: 'AS-1016', nameAr: 'حمزة إبراهيم', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-17', scoutCode: 'AS-1017', nameAr: 'زياد مصطفى كامل', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-18', scoutCode: 'AS-1018', nameAr: 'علي حسام', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-19', scoutCode: 'AS-1019', nameAr: 'كريم وليد سمير', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-20', scoutCode: 'AS-1020', nameAr: 'محمد أشرف نبيل', unitId: 'u-ka-intake', status: 'active' },
  { memberId: 'm-21', scoutCode: 'AS-1021', nameAr: 'إياد طارق', unitId: 'u-ka-intake', status: 'active' },
];

const MOVES: MoveRecord[] = [
  {
    occurredAt: '2026-12-26T18:20:00Z', actorName: 'مصطفى عاطف', batch: 'fx-batch-1',
    memberId: 'm-07', memberName: 'مالك أشرف', scoutCode: 'AS-1007',
    fromUnit: 'غير موزعين — الأشبال', fromUnitCode: 'INTAKE-ASHBAL', toUnit: 'أشبال أ 1', toUnitCode: 'A-AS-1',
  },
  {
    occurredAt: '2026-12-26T18:20:00Z', actorName: 'مصطفى عاطف', batch: 'fx-batch-1',
    memberId: 'm-08', memberName: 'حسن عمرو', scoutCode: 'AS-1008',
    fromUnit: 'غير موزعين — الأشبال', fromUnitCode: 'INTAKE-ASHBAL', toUnit: 'أشبال أ 1', toUnitCode: 'A-AS-1',
  },
];

const allUnits = () => STAGES.flatMap((stage) => stage.units.map((unit) => ({ stage, unit })));

const snapshot = (): DistributionSnapshot => ({
  stages: STAGES.map<DistributionStage>((stage) => ({
    stageId: stage.stageId,
    code: stage.code,
    nameAr: stage.nameAr,
    nameEn: stage.nameEn,
    sort: stage.sort,
    intakeCode: stage.intakeCode,
    units: stage.units.map((unit) => {
      const rows = MEMBERS.filter((member) => member.unitId === unit.unitId);
      const active = rows.filter((member) => member.status === 'active').length;
      return {
        unitId: unit.unitId,
        unitCode: unit.code,
        unitNameAr: unit.nameAr,
        unitNameEn: unit.nameEn,
        sectionId: unit.sectionId,
        sectionNameAr: unit.sectionName,
        capacity: unit.capacity,
        active: true,
        isIntake: unit.isIntake || unit.designated === true,
        intakeDesignated: unit.designated === true,
        members: rows.length,
        activeMembers: active,
        capacityLeft: unit.capacity - active,
      };
    }),
  })),
});

const row = (member: FixtureMember): MemberRow => {
  const found = allUnits().find(({ unit }) => unit.unitId === member.unitId);
  return {
    memberId: member.memberId,
    scoutCode: member.scoutCode,
    nameAr: member.nameAr,
    nameEn: null,
    gender: 'male',
    birthDate: '2014-04-01',
    status: member.status,
    stageCode: found?.stage.code ?? '',
    stageNameAr: found?.stage.nameAr ?? '',
    stageNameEn: found?.stage.nameEn ?? '',
    unitCode: found?.unit.code ?? '',
    unitNameAr: found?.unit.nameAr ?? '',
    unitNameEn: found?.unit.nameEn ?? '',
    synthetic: true,
  };
};

const members: MembersRepository = {
  isConfigured: true,
  async search(query): Promise<MembersResult> {
    const rows = MEMBERS.filter((member) => !query.unitId || member.unitId === query.unitId).map(row);
    return { ok: true, page: { rows, total: rows.length } };
  },
};

const distribution: DistributionRepository = {
  isConfigured: true,
  async load() {
    return { ok: true, snapshot: snapshot() };
  },
  async move(ids, unitId): Promise<MoveResult> {
    const unit = allUnits().find(({ unit: candidate }) => candidate.unitId === unitId)?.unit;
    const from: Record<string, number> = {};
    let moved = 0;
    let unchanged = 0;
    for (const member of MEMBERS) {
      if (!ids.includes(member.memberId)) continue;
      if (member.unitId === unitId) {
        unchanged += 1;
        continue;
      }
      const previous = allUnits().find(({ unit: candidate }) => candidate.unitId === member.unitId)?.unit.code ?? '—';
      from[previous] = (from[previous] ?? 0) + 1;
      member.unitId = unitId;
      moved += 1;
    }
    return { ok: true, outcome: { moved, unchanged, batch: 'fx-batch-2', toUnit: unit?.code ?? '', from } };
  },
  async moves(): Promise<MovesResult> {
    return { ok: true, moves: MOVES };
  },
  async designateIntake(stageId, unitId): Promise<IntakeResult> {
    const stage = STAGES.find((candidate) => candidate.stageId === stageId);
    if (!stage) return { ok: false, problem: { code: 'unknown', params: {} } };
    for (const unit of stage.units) unit.designated = unit.unitId === unitId;
    return { ok: true, unitId: unitId ?? '' };
  },
  async createIntakeUnit(input): Promise<IntakeResult> {
    const stage = STAGES.find((candidate) => candidate.stageId === input.stageId);
    if (!stage) return { ok: false, problem: { code: 'unknown', params: {} } };
    stage.units.push({
      unitId: `u-${stage.code}-intake`,
      code: input.code,
      nameAr: input.nameAr,
      nameEn: input.nameEn,
      sectionId: input.sectionId,
      sectionName: stage.units[0]?.sectionName ?? '',
      capacity: 500,
      isIntake: true,
    });
    return { ok: true, unitId: `u-${stage.code}-intake` };
  },
};

/** `#/dev/preview/distribution?empty=1` draws the state a build with no structure shows. */
const EMPTY: DistributionRepository = {
  isConfigured: true,
  async load() {
    return { ok: true, snapshot: { stages: [] } };
  },
  async move() {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  },
  async moves() {
    return { ok: true, moves: [] };
  },
  async createIntakeUnit() {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  },
  async designateIntake() {
    return { ok: false, problem: { code: 'not_configured', params: {} } };
  },
};

/**
 * `#/dev/preview/distribution?refused=1` draws the refusal an account without the members area gets. The harness can
 * show the sentence and the two ways out; only a real session can produce the 42501 behind it.
 */
const REFUSED: DistributionRepository = {
  ...EMPTY,
  async load() {
    return { ok: false, reason: 'forbidden', messageKey: 'members.distribution.states.forbidden' };
  },
};

export function UnitDistributionPreview() {
  const [ready, setReady] = useState(false);
  const query = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const empty = query.get('empty') === '1';
  const refused = query.get('refused') === '1';

  useEffect(() => {
    setMembersRepository(members);
    setDistributionRepository(refused ? REFUSED : empty ? EMPTY : distribution);
    setReady(true);
    return () => {
      setMembersRepository(null);
      setDistributionRepository(null);
    };
  }, [empty, refused]);

  return ready ? <UnitDistribution /> : null;
}
