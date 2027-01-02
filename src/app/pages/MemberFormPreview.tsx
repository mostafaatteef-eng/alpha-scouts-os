/** Development harness for the member form: fixed structure and one member, so both modes can be seen without a server. */
import { setMemberRepository, type MemberRepository } from '../../core/members/form';
import { setAppointmentsRepository, type AppointmentsRepository } from '../../core/appointments';
import { setLeadersRepository, type LeadersRepository } from '../../core/appointments/leader';
import { setOrgRepository, type OrgRepository } from '../../core/org';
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
              father_name_ar: 'أحمد',
              grandfather_name_ar: 'حسن',
              last_name_ar: 'محمود',
              first_name_en: 'Mariam',
              father_name_en: 'Ahmed',
              grandfather_name_en: 'Hassan',
              last_name_en: 'Mahmoud',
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

// The leader half of the add screen reads the same post catalogue and the same chart the appointments screen does, so
// the harness supplies both: without them the post list is honestly empty and the screen looks broken for a reason that
// belongs to the harness, not to the screen.
const posts: AppointmentsRepository = {
  isConfigured: true,
  async load() {
    return {
      ok: true as const,
      appointments: [],
      people: [],
      positions: [
        { code: 'UL', titleAr: 'قائد الفريق الكشفي', titleEn: 'Unit Leader', roleCode: 'unit_leader', level: 'unit' },
        { code: 'DGSL', titleAr: 'نائب قائد المجموعة', titleEn: 'Deputy Group Leader', roleCode: 'dgsl', level: 'organization' },
      ],
      canAssign: true,
      canAssignAt: () => true,
    };
  },
  async create() {
    return { ok: true as const };
  },
  async end() {
    return { ok: true as const };
  },
};

const leaders: LeadersRepository = {
  isConfigured: true,
  async create() {
    return { ok: true as const, userId: 'member-1', loginCode: 'L-QF972M', password: 'Temporary-Pass-1', appointmentId: 'appointment-1' };
  },
};

const chart: OrgRepository = {
  isConfigured: true,
  async chart() {
    return {
      ok: true as const,
      chart: {
        sections: [
          {
            sectionId: 'sec-north',
            nameAr: 'شمال',
            nameEn: 'North',
            active: true,
            units: [{ unitId: 'unit-a1', nameAr: 'فرقة الأشبال أ', nameEn: 'Ashbal A', active: true }],
          },
        ],
      },
    } as unknown as Awaited<ReturnType<OrgRepository['chart']>>;
  },
} as unknown as OrgRepository;

export function MemberFormPreview() {
  setMemberRepository(fixture);
  setAppointmentsRepository(posts);
  setLeadersRepository(leaders);
  setOrgRepository(chart);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MemberForm />
    </div>
  );
}
