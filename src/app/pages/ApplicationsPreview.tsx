import { useEffect, useState } from 'react';
import { Applications } from './Applications';
import { setEnrollmentRepository, type EnrollmentRepository } from '../../core/enrollment';
import { NO_ORG_WRITES } from '../../core/org/stub';
import { setOrgRepository, type OrgRepository } from '../../core/org';

/**
 * Development harness for the applications screen. Fixture rows, not a live read: the screen needs
 * a signed-in session and a server. Every screenshot taken here is a harness screenshot.
 */
const ORG: OrgRepository = {
  isConfigured: true,
  ...NO_ORG_WRITES,
  async load() {
    return {
      ok: true,
      snapshot: {
        organization: { id: 'o1', code: 'alpha-scouts', nameAr: 'مجموعات ألفا الكشفية والإرشادية', nameEn: 'Alpha Scouts' },
        rows: [
          { sectionId: 's1', sectionCode: 's1', sectionNameAr: 'قطاع', sectionNameEn: 'Sector', sectionSynthetic: false,
            stageId: 'st1', stageCode: 'ashbal', stageNameAr: 'الأشبال', stageNameEn: 'Scouts junior', stageGender: 'male' as const,
            unitId: 'u1', unitCode: 'U-1', unitNameAr: 'فرقة النور', unitNameEn: 'Unit 1', unitGender: 'male' as const,
            capacity: 40, active: true, synthetic: false, parentUnitId: null, activeMembers: 30, subunits: 0, capacityLeft: 10 },
        ],
        positions: [],
      },
    };
  },
};

const row = (i: number, nameAr: string, status: 'submitted' | 'approved' | 'rejected', stage: string, unit: string) => ({
  applicationId: `ap${i}`, reference: `APP-2026-${100 + i}`, nameAr, gender: 'male' as const, birthDate: '2014-05-02',
  stageNameAr: stage, unitNameAr: unit, guardianName: 'أحمد سيد', guardianPhone: '0100 000 0000',
  status, submittedAt: '2026-12-20T10:00:00Z', synthetic: false,
  decision: status === 'approved' ? ('approved' as const) : status === 'rejected' ? ('rejected' as const) : null,
  decidedAt: status === 'submitted' ? null : '2026-12-22T09:00:00Z',
  decidedByName: status === 'submitted' ? null : 'مصطفى عاطف',
  decisionReason: status === 'rejected' ? 'السن أقل من شريحة الأشبال' : null,
});

const ENROLLMENT: EnrollmentRepository = {
  isConfigured: true,
  async list() {
    return {
      ok: true,
      rows: [
        row(1, 'يوسف أحمد سيد', 'submitted', 'الأشبال', 'فرقة النور'),
        row(2, 'ملك أحمد سيد', 'submitted', 'الزهرات', 'فرقة السلام'),
        row(3, 'عمر خالد فؤاد', 'approved', 'الكشافة', 'فرقة الفجر'),
      ],
    };
  },
  async decide() {
    return { ok: true, membershipNumber: 'AS-2026-0142', memberId: 'm1' };
  },
  async submit() {
    return { ok: true, reference: 'APP-2026-0142' };
  },
};

export function ApplicationsPreview() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setEnrollmentRepository(ENROLLMENT);
    setOrgRepository(ORG);
    setReady(true);
    return () => {
      setEnrollmentRepository(null);
      setOrgRepository(null);
    };
  }, []);
  return ready ? <Applications /> : null;
}
