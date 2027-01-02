import { useEffect, useState } from 'react';
import { ActivationCodes } from './ActivationCodes';
import { setActivationRepository, type ActivationCandidate, type ActivationRepository } from '../../core/activation';
import { NO_ORG_WRITES } from '../../core/org/stub';
import { setOrgRepository, type OrgRepository, type OrgUnitRow } from '../../core/org';

/**
 * Development harness for the activation-code screen.
 *
 * Fixture data, not a live read: issuing a code needs a signed-in session and a deployed function.
 * Every screenshot taken from this page is a harness screenshot, and the codes it shows are fixtures.
 */
const unit = (i: number, stageId: string, stageAr: string, unitAr: string, capacity = 24): OrgUnitRow => ({
  sectionId: `s${i}`,
  sectionCode: `SEC-${i}`,
  sectionNameAr: `قسم ${stageAr}`,
  sectionNameEn: `Section ${i}`,
  sectionSynthetic: false,
  stageId,
  stageCode: stageId,
  stageNameAr: stageAr,
  stageNameEn: stageAr,
  stageGender: 'mixed',
  unitId: `u${i}`,
  unitCode: `U-${i}`,
  unitNameAr: unitAr,
  unitNameEn: unitAr,
  unitGender: null,
  capacity,
  active: true,
  synthetic: false,
  parentUnitId: null,
  activeMembers: 12,
  subunits: 0,
  capacityLeft: capacity - 12,
});

const ORG_STUB: OrgRepository = {
  isConfigured: true,
  ...NO_ORG_WRITES,
  async load() {
    return {
      ok: true,
      snapshot: {
        organization: { id: 'org', code: 'AS', nameAr: 'كشافة ألفا', nameEn: 'Alpha Scouts' },
        rows: [
          unit(1, 'ashbal', 'الأشبال', 'فرقة النور'),
          unit(2, 'kashafa', 'الكشافة', 'فرقة الفجر'),
          unit(3, 'kashafa', 'الكشافة', 'فرقة النيل'),
          unit(4, 'zahrat', 'الزهرات', 'فرقة السلام'),
          unit(5, 'jawala', 'الجوالة', 'فرقة الجوالة'),
          unit(6, 'baraem', 'البراعم', 'فرقة البراعم'),
        ],
        positions: [],
      },
    };
  },
};

const candidate = (
  i: number,
  nameAr: string,
  unitAr: string,
  extra: Partial<ActivationCandidate> = {},
): ActivationCandidate => ({
  memberId: `m${i}`,
  scoutCode: `AS-${1000 + i}`,
  nameAr,
  nameEn: null,
  status: 'active',
  stageId: 'kashafa',
  stageNameAr: 'الكشافة',
  stageNameEn: 'Scouts',
  unitId: 'u2',
  unitNameAr: unitAr,
  unitNameEn: unitAr,
  eligible: true,
  reason: 'ok',
  liveCodeExpiresAt: null,
  birthDate: '2013-03-14',
  ageYears: 13,
  stageMinAge: 11,
  guardianLinked: false,
  ...extra,
});

const ROWS: ActivationCandidate[] = [
  candidate(1, 'أحمد سيد إبراهيم', 'فرقة الفجر'),
  candidate(2, 'يوسف طارق عبد الله', 'فرقة الفجر', { liveCodeExpiresAt: '2027-01-02T20:00:00Z', guardianLinked: true }),
  candidate(3, 'مريم خالد حسن', 'فرقة السلام', { unitId: 'u4' }),
  candidate(4, 'عمر مصطفى فؤاد', 'فرقة الجوالة', { unitId: 'u5', stageId: 'jawala' }),
  // The age is unknown: the row says so instead of guessing from the stage, and the row is still eligible.
  candidate(5, 'سلمى عادل محمود', 'فرقة الفجر', { birthDate: null, ageYears: null }),
  // The case that used to be refused: seven years old, in a stage whose floor is seven. He gets a code now, and his
  // own age is what the row reports.
  candidate(6, 'كريم حسام الدين', 'فرقة البراعم', {
    status: 'applicant',
    unitId: 'u6',
    stageId: 'baraem',
    birthDate: '2019-05-01',
    ageYears: 7,
    stageMinAge: 7,
    guardianLinked: true,
  }),
  candidate(7, 'نور الدين سامي', 'فرقة النيل', { eligible: false, reason: 'has_account', unitId: 'u3' }),
  candidate(8, 'حسام الدين فتحي', 'فرقة النيل', { eligible: false, reason: 'status', status: 'suspended', unitId: 'u3' }),
];

const STUB: ActivationRepository = {
  isConfigured: true,
  async candidates() {
    return { ok: true, page: { rows: ROWS, total: ROWS.length } };
  },
  async issue(memberIds) {
    return {
      ok: true,
      codes: memberIds.map((memberId, i) => ({
        memberId,
        // Distinct per row on purpose: identical fixture codes would hide a real collision.
        code: `K7M2Q9X${'ABCDEFGH'[i % 8]}`,
        expiresAt: '2027-01-02T20:00:00Z',
      })),
    };
  },
  async activate() {
    return { ok: true };
  },
};

/** `#/dev/activation?empty=1` renders the screen against an empty scope. */
const EMPTY: ActivationRepository = {
  isConfigured: true,
  async candidates() {
    return { ok: true, page: { rows: [], total: 0 } };
  },
  async issue() {
    return { ok: true, codes: [] };
  },
  async activate() {
    return { ok: false, reason: 'invalid' };
  },
};

export function ActivationCodesPreview() {
  const [ready, setReady] = useState(false);
  const empty = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('empty') === '1';
  useEffect(() => {
    setOrgRepository(ORG_STUB);
    setActivationRepository(empty ? EMPTY : STUB);
    setReady(true);
    return () => {
      setOrgRepository(null);
      setActivationRepository(null);
    };
  }, [empty]);
  return ready ? <ActivationCodes /> : null;
}
