/**
 * Fixed data for the scout's certificate screens: three certificates (one withdrawn), one ask still waiting, and the
 * design they were printed on.
 *
 * The design is the fixture the administrator's print preview already draws (`FIXTURE_TEMPLATE`), not a second copy of
 * it: a scout's paper and the office's paper are the same page, and a fixture that drifted would let the preview show a
 * page nobody prints. Every value here is synthetic and the preview strip says so.
 */
import { FIXTURE_TEMPLATE } from './certificateFixtures';
import type {
  MyCertificateAsk,
  MyCertificateFile,
  MyCertificatePaper,
  MyCertificateRepository,
} from '../../core/member/certificates';
import type { MemberPortalRead } from '../../core/member/portal';

export const FIXTURE_MY_CERTIFICATES: MyCertificateFile = {
  certificates: [
    {
      id: 'cert-1',
      serial: 'ASOS-2027-000042',
      verificationCode: 'K7M2QP4XZ9',
      kind: 'rank',
      subjectAr: 'شهادة ترقية إلى رتبة كشاف ثانٍ',
      issuedOn: '2027-03-01',
      state: 'issued',
      templateNameAr: 'شهادة ألفا المصوّرة',
      revokedOn: null,
    },
    {
      id: 'cert-2',
      serial: 'ASOS-2026-000187',
      verificationCode: 'B4TN8HR2WD',
      kind: 'badge',
      subjectAr: 'شارة الخدمة المجتمعية',
      issuedOn: '2026-11-14',
      state: 'issued',
      templateNameAr: 'شهادة ألفا المصوّرة',
      revokedOn: null,
    },
    {
      id: 'cert-3',
      serial: 'ASOS-2026-000093',
      verificationCode: 'Q9YS3LK6VB',
      kind: 'participation',
      subjectAr: 'شهادة مشاركة في معسكر الخريف',
      issuedOn: '2026-10-02',
      state: 'revoked',
      templateNameAr: 'شهادة ألفا المصوّرة',
      revokedOn: '2026-10-20',
    },
  ],
  pending: [
    {
      kind: 'activity',
      subjectAr: 'شهادة مشاركة في معسكر الشتاء',
      issuedOn: '2027-01-18',
      requestedAt: '2027-01-19',
    },
  ],
  designReady: true,
};

export const FIXTURE_MY_PAPER: MyCertificatePaper = {
  template: FIXTURE_TEMPLATE,
  certificate: {
    id: 'cert-1',
    serial: 'ASOS-2027-000042',
    verificationCode: 'K7M2QP4XZ9',
    state: 'issued',
    snapshot: {
      memberName: 'كريم فؤاد محمود',
      scoutCode: 'AS-2027-0142',
      stageNameAr: 'مرحلة الكشافة',
      unitNameAr: 'فرقة الفجر',
      rankNameAr: 'كشاف ثانٍ',
      badgeNameAr: null,
      activityTitleAr: null,
      orgNameAr: 'مجموعات ألفا الكشفية والإرشادية',
      templateNameAr: 'شهادة ألفا المصوّرة',
      subjectAr: 'شهادة ترقية إلى رتبة كشاف ثانٍ',
      issuedOn: '2027-03-01',
      memberGender: 'male',
      rankStageAr: 'كشاف',
      rankStageFemaleAr: 'كشافة',
      rankLevel: 2,
    },
  },
};

const answer = <T,>(data: T): MemberPortalRead<T> => ({ ok: true, data });

/** The repository the previews render over: the real screens, fixed answers, no backend and no session. */
export function makeMyCertificateFixture(overrides: Partial<MyCertificateFile> = {}): MyCertificateRepository {
  return {
    isConfigured: true,
    load: async () => answer({ ...FIXTURE_MY_CERTIFICATES, ...overrides }),
    paper: async () => answer(FIXTURE_MY_PAPER),
    backgroundUrl: async () => null,
  };
}
