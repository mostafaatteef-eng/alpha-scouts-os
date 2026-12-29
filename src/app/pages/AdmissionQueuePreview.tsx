/** M03 queue over fixed rows: two open applications, one accepted, one refused. */
import { setAdmissionRepository, type AdmissionRepository, type AdmissionRow } from '../../core/admission';
import { Admissions } from './Admissions';

const rows: AdmissionRow[] = [
  { id: 'a-1', reference: 'APP-2026-0001', fullNameAr: 'يوسف أحمد محمود علي', gender: 'male', birthDate: '2016-03-11', stageAr: 'الأشبال', unitAr: 'فرقة النيل أ', guardianName: 'أحمد محمود', guardianPhone: '+201001234567', guardianRelation: 'الأب', status: 'received', receivedAt: '2026-12-27T10:15:00Z', documents: 3, documentsExpired: 0, decidedAt: null, decidedByName: null, decisionReason: null, membershipNumber: null, memberId: null },
  { id: 'a-2', reference: 'APP-2026-0002', fullNameAr: 'ملك سمير فؤاد حسن', gender: 'female', birthDate: '2015-08-02', stageAr: 'الزهرات', unitAr: 'فرقة الزهرات ب', guardianName: 'سمير فؤاد', guardianPhone: '+201112223334', guardianRelation: 'الأب', status: 'under_review', receivedAt: '2026-12-26T16:40:00Z', documents: 2, documentsExpired: 1, decidedAt: null, decidedByName: null, decisionReason: null, membershipNumber: null, memberId: null },
  { id: 'a-3', reference: 'APP-2026-0003', fullNameAr: 'طه رمضان عبد الله', gender: 'male', birthDate: '2017-01-20', stageAr: 'البراعم', unitAr: 'فرقة البراعم أ', guardianName: 'رمضان عبد الله', guardianPhone: '+201223334455', guardianRelation: 'الأب', status: 'accepted', receivedAt: '2026-12-24T09:05:00Z', documents: 4, documentsExpired: 0, decidedAt: '2026-12-25T11:00:00Z', decidedByName: 'منى عبد الرحمن', decisionReason: 'استوفى الأوراق والمقابلة', membershipNumber: 'AS-2026-0151', memberId: 'm-9' },
  { id: 'a-4', reference: 'APP-2026-0004', fullNameAr: 'حسين عمرو سيد', gender: 'male', birthDate: '2012-05-30', stageAr: 'الكشافة', unitAr: 'فرقة الكشافة أ', guardianName: 'عمرو سيد', guardianPhone: '+201009988776', guardianRelation: 'الأب', status: 'rejected', receivedAt: '2026-12-23T13:20:00Z', documents: 1, documentsExpired: 0, decidedAt: '2026-12-23T15:00:00Z', decidedByName: 'منى عبد الرحمن', decisionReason: 'السن خارج نطاق المرحلة', membershipNumber: null, memberId: null },
];

const fixture: AdmissionRepository = {
  isConfigured: true,
  async capabilities() { return { ok: true, data: { view: true, create: true, decide: true, archive: true } }; },
  async structure() { return { ok: true, data: { stages: [], units: [] } }; },
  async placement() { return { ok: true, data: { stageId: 's-1', unitId: 'u-1' } }; },
  async queue() { return { ok: true, data: rows }; },
  async documents() { return { ok: true, data: [] }; },
  async addDocument() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
  async record() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
  async decide() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
  async withdraw() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
};

export function AdmissionQueuePreview() {
  setAdmissionRepository(fixture);
  return <div style={{ padding: 16, minHeight: '100vh' }}><Admissions /></div>;
}
