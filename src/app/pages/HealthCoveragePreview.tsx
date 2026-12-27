/**
 * Development harness for the coverage alert: four members with no medical data, and the counts that go above them.
 *
 * The numbers are the fixture's, and the list is the same rows the number counts — the property the real screen has
 * because one server function answers both.
 */
import { setHealthRepository, type Coverage, type HealthRepository } from '../../core/health';
import { HealthCoverage } from './HealthCoverage';

const coverage: Coverage = {
  members: 40,
  withRecord: 36,
  missing: 4,
  truncated: false,
  rows: [
    { memberId: 'm-3', scoutCode: 'AS-2026-0151', firstNameAr: 'سارة', lastNameAr: 'محمد', firstNameEn: 'Sara', lastNameEn: 'Mohamed', unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال' },
    { memberId: 'm-4', scoutCode: 'AS-2026-0160', firstNameAr: 'أحمد', lastNameAr: 'علي', firstNameEn: 'Ahmed', lastNameEn: 'Ali', unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال' },
    { memberId: 'm-5', scoutCode: 'AS-2026-0171', firstNameAr: 'طه', lastNameAr: 'رمضان', firstNameEn: 'Taha', lastNameEn: 'Ramadan', unitNameAr: 'فرقة النيل ب', stageNameAr: 'البراعم' },
    { memberId: 'm-6', scoutCode: 'AS-2026-0180', firstNameAr: 'ملك', lastNameAr: 'سمير', firstNameEn: 'Malak', lastNameEn: 'Samir', unitNameAr: 'فرقة النيل ب', stageNameAr: 'البراعم' },
  ],
};

const fixture: HealthRepository = {
  isConfigured: true,
  async capabilities() { return { ok: true as const, data: { view: true, write: true, report: true } }; },
  async record() { return { ok: false as const, reason: 'error' as const, messageKey: 'health.states.error' }; },
  async saveRecord() { return { ok: false as const, problem: { code: 'error', params: {} } }; },
  async incidents() { return { ok: true as const, data: [] }; },
  async recordIncident() { return { ok: true as const, data: { id: 'i-new' } }; },
  async coverage() { return { ok: true as const, data: coverage }; },
  async members() { return { ok: true as const, data: [] }; },
  async kinds() { return { ok: true as const, data: [] }; },
};

export function HealthCoveragePreview() {
  setHealthRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <HealthCoverage />
    </div>
  );
}
