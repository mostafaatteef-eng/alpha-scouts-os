/**
 * Development harness for the incident register: three incidents over three types, four kinds, and a coverage number
 * that is not zero — so the alert and the list can be judged on one screen, at 390 and at 1440, with no backend.
 *
 * The rows are the fixture's, and the coverage is the fixture's own count, because on the real screen both come from
 * the server: what the strip says and what the list holds cannot disagree here either.
 */
import {
  setHealthRepository,
  type Coverage,
  type IncidentKind,
  type IncidentRow,
  type HealthRepository,
} from '../../core/health';
import { HealthIncidents } from './HealthIncidents';

const kinds: IncidentKind[] = [
  { code: 'injury', nameAr: 'إصابة', nameEn: 'Injury' },
  { code: 'illness', nameAr: 'مرض طارئ', nameEn: 'Sudden illness' },
  { code: 'allergy', nameAr: 'تفاعل حساسية', nameEn: 'Allergic reaction' },
  { code: 'other', nameAr: 'أخرى', nameEn: 'Other' },
];

const incidents: IncidentRow[] = [
  {
    id: 'i-1', memberId: 'm-1', scoutCode: 'AS-2026-0142', firstNameAr: 'مريم', lastNameAr: 'حسن',
    firstNameEn: 'Mariam', lastNameEn: 'Hassan', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم',
    kindCode: 'injury', kindNameAr: 'إصابة', kindNameEn: 'Injury', occurredOn: '2026-12-24',
    description: 'سقطت على السلم أثناء النشاط، جرح سطحي في الركبة اليمنى.',
    actionTaken: 'تطهير الجرح ورباط، وإبلاغ ولي الأمر، ومتابعة في نهاية الاجتماع.',
    reportedByName: 'هالة محمود', reportedAt: '2026-12-24T16:40:00Z',
  },
  {
    id: 'i-2', memberId: 'm-3', scoutCode: 'AS-2026-0151', firstNameAr: 'سارة', lastNameAr: 'محمد',
    firstNameEn: 'Sara', lastNameEn: 'Mohamed', unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال',
    kindCode: 'allergy', kindNameAr: 'تفاعل حساسية', kindNameEn: 'Allergic reaction', occurredOn: '2026-12-21',
    description: 'طفح جلدي بعد تناوب وجبة تحتوي على مكسرات.',
    actionTaken: 'أوقفنا النشاط، أعطيناها مضاد الهيستامين من حقيبة الإسعاف، واتصلنا بولي الأمر.',
    reportedByName: 'أحمد فتحي', reportedAt: '2026-12-21T15:10:00Z',
  },
  {
    id: 'i-3', memberId: 'm-2', scoutCode: 'AS-2026-0143', firstNameAr: 'يوسف', lastNameAr: 'حسن',
    firstNameEn: 'Youssef', lastNameEn: 'Hassan', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم',
    kindCode: 'illness', kindNameAr: 'مرض طارئ', kindNameEn: 'Sudden illness', occurredOn: '2026-12-18',
    description: 'دوخة وإجهاد أثناء التمرين في الشمس.', actionTaken: null,
    reportedByName: null, reportedAt: '2026-12-18T12:05:00Z',
  },
];

const coverage: Coverage = { members: 40, withRecord: 31, missing: 9, rows: [], truncated: false };

const fixture: HealthRepository = {
  isConfigured: true,
  async capabilities() { return { ok: true as const, data: { view: true, write: true, report: true } }; },
  async record() { return { ok: false as const, reason: 'error' as const, messageKey: 'health.states.error' }; },
  async saveRecord() { return { ok: false as const, problem: { code: 'error', params: {} } }; },
  async incidents() { return { ok: true as const, data: incidents }; },
  async recordIncident() { return { ok: true as const, data: { id: 'i-new' } }; },
  async coverage() { return { ok: true as const, data: coverage }; },
  async members() { return { ok: true as const, data: [] }; },
  async kinds() { return { ok: true as const, data: kinds }; },
};

export function HealthIncidentsPreview() {
  setHealthRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <HealthIncidents />
    </div>
  );
}
