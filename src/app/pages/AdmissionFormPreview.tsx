/** M03 counter form: the fields the office fills, empty. */
import { setAdmissionRepository, type AdmissionRepository } from '../../core/admission';
import { AdmissionForm } from './AdmissionForm';

const fixture: AdmissionRepository = {
  isConfigured: true,
  async capabilities() { return { ok: true, data: { view: true, create: true, decide: true, archive: true } }; },
  async structure() { return { ok: true, data: { stages: [{ id: 's-1', nameAr: 'البراعم' }, { id: 's-2', nameAr: 'الأشبال' }], units: [{ id: 'u-1', nameAr: 'فرقة النيل أ' }, { id: 'u-2', nameAr: 'فرقة النيل ب' }] } }; },
  async placement() { return { ok: true, data: { stageId: 's-1', unitId: 'u-1' } }; },
  async queue() { return { ok: true, data: [] }; },
  async documents() { return { ok: true, data: [] }; },
  async addDocument() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
  async record() { return { ok: true, data: { applicationId: 'a-new', reference: 'APP-2026-0005' } }; },
  async decide() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
  async withdraw() { return { ok: false, reason: 'error', messageKey: 'admission.states.error' }; },
};

export function AdmissionFormPreview() {
  setAdmissionRepository(fixture);
  return <div style={{ padding: 16, minHeight: '100vh' }}><AdmissionForm /></div>;
}
