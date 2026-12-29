/** M03 one application: papers on file, and the decision panel a person with the permission sees. */
import { setAdmissionRepository, type AdmissionRepository } from '../../core/admission';
import { AdmissionDetail } from './AdmissionDetail';

const fixture: AdmissionRepository = {
  isConfigured: true,
  async capabilities() { return { ok: true, data: { view: true, create: true, decide: true, archive: false } }; },
  async structure() { return { ok: true, data: { stages: [{ id: 's-1', nameAr: 'الأشبال' }], units: [{ id: 'u-1', nameAr: 'فرقة النيل أ' }] } }; },
  async placement() { return { ok: true, data: { stageId: 's-1', unitId: 'u-1' } }; },
  async queue() {
    return { ok: true, data: [{ id: 'a-1', reference: 'APP-2026-0001', fullNameAr: 'يوسف أحمد محمود علي', gender: 'male', birthDate: '2016-03-11', stageAr: 'الأشبال', unitAr: 'فرقة النيل أ', guardianName: 'أحمد محمود', guardianPhone: '+201001234567', guardianRelation: 'الأب', status: 'under_review', receivedAt: '2026-12-27T10:15:00Z', documents: 2, documentsExpired: 1, decidedAt: null, decidedByName: null, decisionReason: null, membershipNumber: null, memberId: null }] };
  },
  async documents() {
    return { ok: true, data: [
      { id: 'd-1', kind: 'birth_certificate', description: 'شهادة ميلاد مميكنة', externalUrl: 'https://example.org/birth.pdf', documentDate: '2026-12-20', expiresOn: null },
      { id: 'd-2', kind: 'personal_photo', description: 'صورة شخصية', externalUrl: 'https://example.org/photo.jpg', documentDate: '2025-11-01', expiresOn: '2026-11-01' },
    ] };
  },
  async addDocument() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
  async record() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
  async decide() { return { ok: true, data: { memberId: 'm-9', membershipNumber: 'AS-2026-0151' } }; },
  async withdraw() { return { ok: true, data: true }; },
};

export function AdmissionDetailPreview() {
  setAdmissionRepository(fixture);
  return <div style={{ padding: 16, minHeight: '100vh' }}><AdmissionDetail previewApplicationId="a-1" /></div>;
}
