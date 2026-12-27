/** Development harness for the member form: fixed structure and one member, so both modes can be seen without a server. */
import { setMemberRepository, type MemberRepository } from '../../core/members/form';
import { MemberForm } from './MemberForm';

const fixture: MemberRepository = {
  isConfigured: true,
  async read(memberId) {
    return {
      ok: true as const,
      data: {
        can: { create: true, update: true },
        member: memberId
          ? {
              member_id: memberId,
              scout_code: 'AS-2026-0142',
              first_name_ar: 'مريم',
              father_name_ar: 'محمود',
              grandfather_name_ar: 'إبراهيم',
              last_name_ar: 'حسن',
              first_name_en: 'Mariam',
              father_name_en: 'Mahmoud',
              grandfather_name_en: 'Ibrahim',
              last_name_en: 'Hassan',
              gender: 'female' as const,
              birth_date: '2015-11-03',
              stage_id: 'stage-baraem',
              unit_id: 'unit-n1-a',
              status: 'active',
              joined_on: '2026-09-01',
              school: 'مدرسة النيل',
              notes: '',
              guardian_name: 'حسن محمود',
              guardian_phone: '+201198765432',
              guardian_email: 'hassan@example.test',
              guardian_relation: 'أب',
            }
          : null,
        structure: {
          stages: [
            { id: 'stage-baraem', code: 'baraem', name_ar: 'البراعم', gender: 'mixed' },
            { id: 'stage-ashbal', code: 'ashbal', name_ar: 'الأشبال', gender: 'male' },
          ],
          units: [
            { id: 'unit-n1-a', code: 'n1-a', name_ar: 'فرقة النيل أ', stage_id: 'stage-baraem', section_name_ar: 'شمال', capacity: 24, active_members: 18 },
            { id: 'unit-n1-b', code: 'n1-b', name_ar: 'فرقة النيل ب', stage_id: 'stage-baraem', section_name_ar: 'شمال', capacity: 24, active_members: 24 },
            { id: 'unit-a1', code: 'a1', name_ar: 'فرقة الأشبال أ', stage_id: 'stage-ashbal', section_name_ar: 'شمال', capacity: 20, active_members: 11 },
          ],
        },
      },
    };
  },
  async save() {
    return { ok: true as const, data: { memberId: 'member-1', scoutCode: 'AS-2026-0143', created: true } };
  },
};

export function MemberFormPreview() {
  setMemberRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MemberForm />
    </div>
  );
}
