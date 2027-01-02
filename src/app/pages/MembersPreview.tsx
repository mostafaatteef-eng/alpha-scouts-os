import { useEffect, useState } from 'react';
import { Members } from './Members';
import { setMembersRepository, type MembersRepository } from '../../core/members';
import { setDistributionRepository, type DistributionRepository } from '../../core/members/distribution';
import { setPeopleRepository, type PeopleRepository, type PersonRow } from '../../core/people';

/**
 * Development harness for the members registry.
 *
 * Fixture data, not a live read: the registry needs a signed-in session, and a build with no
 * backend cannot show it. Every screenshot taken from this page is a harness screenshot.
 */
const member = (i: number, nameAr: string, stageCode: string, stageNameAr: string, unitNameAr: string, status: 'active' | 'applicant' | 'suspended') => ({
  memberId: `m${i}`, scoutCode: `AS-${1000 + i}`, nameAr, nameEn: null,
  gender: 'male' as const, birthDate: '2012-04-01', status,
  stageCode, stageNameAr, stageNameEn: stageNameAr,
  unitCode: `U-${i % 4}`, unitNameAr, unitNameEn: unitNameAr, synthetic: false,
});

const STUB: MembersRepository = {
  isConfigured: true,
  async search() {
    const rows = [
      member(1, 'أحمد سيد إبراهيم', 'ashbal', 'الأشبال', 'فرقة النور', 'active'),
      member(2, 'أ. منى سعيد', 'kashafa', 'الكشافة', 'فرقة الفجر', 'active'),
      member(3, 'يوسف طارق عبد الله', 'kashafa', 'الكشافة', 'فرقة الفجر', 'active'),
      member(4, 'مريم خالد حسن', 'zahrat', 'الزهرات', 'فرقة السلام', 'active'),
      member(5, 'عمر مصطفى فؤاد', 'jawala', 'الجوالة', 'فرقة الجوالة', 'active'),
      member(6, 'سلمى عادل محمود', 'murshidat', 'المرشدات', 'فرقة الأمل', 'active'),
      member(7, 'كريم حسام الدين', 'baraem', 'البراعم', 'فرقة النيل', 'applicant'),
      member(8, 'نور الدين سامي', 'kashaf-motaqadem', 'الكشاف المتقدم', 'فرقة النيل', 'suspended'),
    ];
    return { ok: true, page: { rows, total: 92 } };
  },
};

/** `#/dev/members?empty=1` renders the registry against an empty page. */
const EMPTY: MembersRepository = {
  isConfigured: true,
  async search() {
    return { ok: true, page: { rows: [], total: 0 } };
  },
};

/**
 * The registry's unit filter reads the same read model as the distribution screen, so the harness answers it here: two
 * units of two stages, which is all the filter needs to be judged.
 */
const UNITS: DistributionRepository = {
  isConfigured: true,
  async load() {
    return {
      ok: true,
      snapshot: {
        stages: [
          {
            stageId: 'st-ashbal', code: 'ashbal', nameAr: 'الأشبال', nameEn: 'Cubs', sort: 10, intakeCode: 'INTAKE-ASHBAL',
            units: [
              {
                unitId: 'u-as-1', unitCode: 'A-AS-1', unitNameAr: 'أشبال أ 1', unitNameEn: 'Cubs A1',
                sectionId: 'sec-a', sectionNameAr: 'قطاع أ', capacity: 24, active: true, isIntake: false, intakeDesignated: false,
                members: 12, activeMembers: 12, capacityLeft: 12,
              },
              {
                unitId: 'u-as-intake', unitCode: 'INTAKE-ASHBAL', unitNameAr: 'غير موزعين — الأشبال', unitNameEn: 'Unplaced — Cubs',
                sectionId: 'sec-a', sectionNameAr: 'قطاع أ', capacity: 500, active: true, isIntake: true, intakeDesignated: false,
                members: 6, activeMembers: 6, capacityLeft: 494,
              },
            ],
          },
          {
            stageId: 'st-kashafa', code: 'kashafa', nameAr: 'الكشافة', nameEn: 'Scouts', sort: 20, intakeCode: 'INTAKE-KASHAFA',
            units: [
              {
                unitId: 'u-ka-1', unitCode: 'A-KA-1', unitNameAr: 'كشافة أ 1', unitNameEn: 'Scouts A1',
                sectionId: 'sec-a', sectionNameAr: 'قطاع أ', capacity: 32, active: true, isIntake: false, intakeDesignated: false,
                members: 20, activeMembers: 20, capacityLeft: 12,
              },
            ],
          },
        ],
      },
    };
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
 * Who has a login, for the filter the registry now draws: two members with an account, the rest without, and one
 * person who can sign in and has no member record — the row the old «الأشخاص» tab existed for.
 */
const PEOPLE: PersonRow[] = [
  { key: 'm1', memberId: 'm1', userId: 'u1', fullName: 'أحمد سيد إبراهيم', scoutCode: 'AS-1001', loginCode: 'L-4KQ8ZM', roleCode: 'member', hasRecord: true, hasAccount: true, accountState: 'active' },
  { key: 'm2', memberId: 'm2', userId: 'u2', fullName: 'أ. منى سعيد', scoutCode: 'AS-1002', loginCode: 'L-RHZ96R', roleCode: 'unit_leader', hasRecord: true, hasAccount: true, accountState: 'active' },
  { key: 'm3', memberId: 'm3', userId: null, fullName: 'يوسف طارق عبد الله', scoutCode: 'AS-1003', loginCode: null, roleCode: null, hasRecord: true, hasAccount: true, accountState: 'pending' },
  { key: 'm4', memberId: 'm4', userId: null, fullName: 'مريم خالد حسن', scoutCode: 'AS-1004', loginCode: null, roleCode: null, hasRecord: true, hasAccount: true, accountState: 'pending' },
  { key: 'u5', memberId: null, userId: 'u5', fullName: 'أ. هدى مصطفى', scoutCode: null, loginCode: 'L-PW38KD', roleCode: 'group_leader', hasRecord: false, hasAccount: true, accountState: 'active' },
];

const PEOPLE_REPO: PeopleRepository = {
  isConfigured: true,
  async list() { return { ok: true as const, rows: PEOPLE }; },
};

export function MembersPreview() {
  const [ready, setReady] = useState(false);
  const empty = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('empty') === '1';
  useEffect(() => {
    setMembersRepository(empty ? EMPTY : STUB);
    setDistributionRepository(UNITS);
    setPeopleRepository(PEOPLE_REPO);
    setReady(true);
    return () => {
      setMembersRepository(null);
      setDistributionRepository(null);
      setPeopleRepository(null);
    };
  }, [empty]);
  return ready ? <Members /> : null;
}
