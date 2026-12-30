/**
 * Development harness for the guardians screen: three families, one member with no guardian, one recorded exception.
 *
 * The counters are the fixture's own numbers and the lists are the same rows, so what the strip says and what the lists
 * hold cannot disagree on screen — the real screen has that property because both come from the server.
 */
import {
  setGuardiansRepository,
  type GuardianDetail,
  type GuardianRow,
  type GuardiansRepository,
  type MemberGuardianStatus,
} from '../../core/guardians';
import { Guardians } from './Guardians';

const guardians: GuardianRow[] = [
  { guardianId: 'g-1', fullName: 'حسن محمود', phone: '+201198765432', email: null, hasAccount: true, memberCount: 2, memberNames: 'حسن مريم، حسن يوسف' },
  { guardianId: 'g-2', fullName: 'سارة عبد الله', phone: '+201001112223', email: 'sara@example.test', hasAccount: false, memberCount: 1, memberNames: 'محمد سارة' },
  { guardianId: 'g-3', fullName: 'أحمد فتحي', phone: '+201223334445', email: null, hasAccount: false, memberCount: 1, memberNames: 'علي أحمد' },
];

const members: MemberGuardianStatus[] = [
  { memberId: 'm-1', scoutCode: 'AS-2026-0142', firstNameAr: 'مريم', lastNameAr: 'حسن', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم', status: 'active', guardianCount: 1, exemptionReason: null },
  { memberId: 'm-2', scoutCode: 'AS-2026-0143', firstNameAr: 'يوسف', lastNameAr: 'حسن', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم', status: 'active', guardianCount: 1, exemptionReason: null },
  { memberId: 'm-3', scoutCode: 'AS-2026-0151', firstNameAr: 'سارة', lastNameAr: 'محمد', unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال', status: 'active', guardianCount: 1, exemptionReason: null },
  { memberId: 'm-4', scoutCode: 'AS-2026-0160', firstNameAr: 'أحمد', lastNameAr: 'علي', unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال', status: 'active', guardianCount: 1, exemptionReason: null },
  { memberId: 'm-5', scoutCode: 'AS-2026-0171', firstNameAr: 'طه', lastNameAr: 'رمضان', unitNameAr: 'فرقة النيل ب', stageNameAr: 'البراعم', status: 'active', guardianCount: 0, exemptionReason: null },
  { memberId: 'm-6', scoutCode: 'AS-2026-0172', firstNameAr: 'نور', lastNameAr: 'سيد', unitNameAr: 'فرقة النيل ب', stageNameAr: 'البراعم', status: 'active', guardianCount: 0, exemptionReason: null },
  { memberId: 'm-7', scoutCode: 'AS-2026-0180', firstNameAr: 'خالد', lastNameAr: 'منير', unitNameAr: 'فرقة الجوالة', stageNameAr: 'الجوالة', status: 'active', guardianCount: 0, exemptionReason: 'مسجل مستقل بقرار اللجنة — فوق 18 سنة' },
];

const detail: GuardianDetail = {
  guardianId: 'g-1',
  fullName: 'حسن محمود',
  phone: '+201198765432',
  email: null,
  hasAccount: true,
  members: [
    { memberId: 'm-1', scoutCode: 'AS-2026-0142', firstNameAr: 'مريم', lastNameAr: 'حسن', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم', status: 'active', relation: 'father', isPrimary: true },
    { memberId: 'm-2', scoutCode: 'AS-2026-0143', firstNameAr: 'يوسف', lastNameAr: 'حسن', unitNameAr: 'فرقة النيل أ', stageNameAr: 'البراعم', status: 'active', relation: 'father', isPrimary: true },
  ],
};

const fixture: GuardiansRepository = {
  isConfigured: true,
  async loadTabs() {
    return { ok: true as const, data: [{ tabKey: 'guardians', visible: true }] };
  },
  async loadSummary() {
    return {
      ok: true as const,
      data: {
        summary: { members: 7, guardians: 3, links: 4, withoutGuardian: 2, exempt: 1 },
        canWrite: true,
      },
    };
  },
  async loadList() {
    return { ok: true as const, data: guardians };
  },
  async loadDetail() {
    return { ok: true as const, data: detail };
  },
  async loadMembers() {
    return { ok: true as const, data: members };
  },
  async link() {
    return { ok: true as const, data: { guardianId: 'g-4', memberId: 'm-5' } };
  },
  async register() {
    return { ok: true as const, data: { guardianId: 'g-4', memberId: 'm-5', code: 'ABCD2345', expiresAt: '2027-01-06T00:00:00Z' } };
  },
  async unlink() {
    return { ok: true as const, data: { memberId: 'm-1' } };
  },
  async setExemption() {
    return { ok: true as const, data: { memberId: 'm-5' } };
  },
  async clearExemption() {
    return { ok: true as const, data: { memberId: 'm-7' } };
  },
  async issueCode() {
    return { ok: true as const, data: { code: 'ABCD1234', expiresAt: '2027-01-06T00:00:00Z' } };
  },
};

export function GuardiansPreview() {
  setGuardiansRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Guardians />
    </div>
  );
}
