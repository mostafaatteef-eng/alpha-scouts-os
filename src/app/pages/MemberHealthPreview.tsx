/**
 * Development harness for one member's medical record: a full record, and a second harness state for the empty one.
 *
 * The record's values are fixed, so the screen can be judged at 320, 390 and 1440 without a database and without a real
 * child's data — the whole reason the preview surface exists.
 */
import { setHealthRepository, type HealthRecord, type HealthRepository, type IncidentRow } from '../../core/health';
import { MemberHealth } from './MemberHealth';

const record: HealthRecord = {
  memberId: 'm-1',
  recorded: true,
  member: {
    scoutCode: 'AS-2026-0142', firstNameAr: 'مريم', lastNameAr: 'حسن', firstNameEn: 'Mariam', lastNameEn: 'Hassan',
    unitNameAr: 'فرقة النيل أ', unitNameEn: 'Nile A', stageNameAr: 'البراعم', stageNameEn: 'Cubs',
  },
  bloodType: 'O+',
  allergies: 'حساسية من البنسلين، وحساسية موسمية من حبوب اللقاح.',
  conditions: 'ربو شعبي خفيف — بخاخ عند اللزوم.',
  medication: 'فنتولين 100 ميكروجرام عند ضيق النفس.',
  emergencyContactName: 'حسن محمود (الأب)',
  emergencyContactPhone: '+201000000002',
  updatedAt: '2026-12-22T09:30:00Z',
};

const incidents: IncidentRow[] = [
  {
    id: 'i-1', memberId: 'm-1', scoutCode: 'AS-2026-0142', firstNameAr: 'مريم', lastNameAr: 'حسن',
    firstNameEn: 'Mariam', lastNameEn: 'Hassan', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم',
    kindCode: 'injury', kindNameAr: 'إصابة', kindNameEn: 'Injury', occurredOn: '2026-12-24',
    description: 'سقطت على السلم أثناء النشاط، جرح سطحي في الركبة اليمنى.',
    actionTaken: 'تطهير الجرح ورباط، وإبلاغ ولي الأمر.',
    reportedByName: 'هالة محمود', reportedAt: '2026-12-24T16:40:00Z',
  },
  {
    id: 'i-4', memberId: 'm-1', scoutCode: 'AS-2026-0142', firstNameAr: 'مريم', lastNameAr: 'حسن',
    firstNameEn: 'Mariam', lastNameEn: 'Hassan', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم',
    kindCode: 'illness', kindNameAr: 'مرض طارئ', kindNameEn: 'Sudden illness', occurredOn: '2026-11-30',
    description: 'نوبة ضيق نفس خفيفة بعد مجهود، استخدمت البخاخ واستقرت.',
    actionTaken: 'راحة عشر دقائق، ومتابعة مع ولي الأمر هاتفيًا.',
    reportedByName: 'هالة محمود', reportedAt: '2026-11-30T17:20:00Z',
  },
];

const fixture: HealthRepository = {
  isConfigured: true,
  async capabilities() { return { ok: true as const, data: { view: true, write: true, report: true } }; },
  async record() { return { ok: true as const, data: record }; },
  async saveRecord() { return { ok: true as const, data: record }; },
  async incidents() { return { ok: true as const, data: incidents }; },
  async recordIncident() { return { ok: true as const, data: { id: 'i-new' } }; },
  async coverage() { return { ok: false as const, reason: 'error' as const, messageKey: 'health.states.error' }; },
  async members() { return { ok: true as const, data: [] }; },
  async kinds() { return { ok: true as const, data: [] }; },
};

export function MemberHealthPreview() {
  setHealthRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MemberHealth />
    </div>
  );
}
