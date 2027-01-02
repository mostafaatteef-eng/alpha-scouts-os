import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberForm } from '../../src/app/pages/MemberForm';
import { setMemberRepository, type MemberRepository } from '../../src/core/members/form';
import { setAppointmentsRepository, type AppointmentsRepository } from '../../src/core/appointments';
import { setLeadersRepository, type LeaderCreation, type LeaderCreationInput, type LeadersRepository } from '../../src/core/appointments/leader';
import { setOrgRepository, type OrgRepository } from '../../src/core/org';
import { setAdmissionRepository, type AdmissionInput, type AdmissionRepository } from '../../src/core/admission';

/**
 * One add screen, two kinds of person.
 *
 * A scout fills the member fields. A leader fills his name and phone, picks the post that gives him authority, and one
 * submit writes the account and the post together — the database composes them (0409) so neither half can exist alone.
 * What these tests hold: the choice swaps the fields, the leader submit carries the post's own role rather than one the
 * screen invented, and a refusal from the database reaches the person as its own sentence.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const structure = {
  stages: [{ id: 'stage-ashbal', code: 'ashbal', name_ar: 'الأشبال', gender: 'male' }],
  units: [{ id: 'unit-a1', code: 'a1', name_ar: 'فرقة الأشبال أ', stage_id: 'stage-ashbal', section_name_ar: 'شمال', capacity: 20, active_members: 11 }],
};

const memberRepository = (): MemberRepository => ({
  isConfigured: true,
  read: async () => ({ ok: true, data: { member: null, structure, can: { create: true, update: true } } }),
  save: async () => ({ ok: true, data: { memberId: 'm-2', scoutCode: 'AS-2026-0143', created: true } }),
});

const appointmentsRepository = (): AppointmentsRepository => ({
  isConfigured: true,
  load: async () => ({
    ok: true,
    appointments: [],
    people: [],
    positions: [{ code: 'UL', titleAr: 'قائد الفريق الكشفي', titleEn: 'Unit Leader', roleCode: 'unit_leader', level: 'unit' }],
    canAssign: true,
    canAssignAt: () => true,
  }),
  create: async () => ({ ok: true }),
  end: async () => ({ ok: true }),
});

const orgRepository = (): OrgRepository =>
  ({
    isConfigured: true,
    chart: async () => ({
      ok: true,
      chart: {
        sections: [
          {
            sectionId: 'sec-1',
            nameAr: 'شمال',
            nameEn: 'North',
            active: true,
            units: [{ unitId: 'unit-a1', nameAr: 'فرقة الأشبال أ', nameEn: 'Ashbal A', active: true }],
          },
        ],
      },
    }),
  }) as unknown as OrgRepository;

const admissionRepository = (recorded: AdmissionInput[]): AdmissionRepository => ({
  isConfigured: true,
  capabilities: async () => ({ ok: true, data: { view: false, create: true, decide: false, archive: false } }),
  structure: async () => ({ ok: true, data: { stages: [{ id: 'stage-ashbal', nameAr: 'الأشبال' }], units: [{ id: 'unit-a1', nameAr: 'فرقة الأشبال أ', stageId: 'stage-ashbal' }] } }),
  queue: async () => ({ ok: true, data: [] }),
  placement: async () => ({ ok: true, data: { stageId: null, unitId: null } }),
  documents: async () => ({ ok: true, data: [] }),
  addDocument: async () => ({ ok: false, reason: 'error', messageKey: 'admission.states.error' }),
  record: async (input: AdmissionInput) => { recorded.push(input); return { ok: true, data: { applicationId: 'app-1', reference: 'AD-2027-0001' } }; },
  decide: async () => ({ ok: false, reason: 'forbidden', messageKey: 'admission.states.forbidden' }),
  withdraw: async () => ({ ok: false, reason: 'forbidden', messageKey: 'admission.states.forbidden' }),
} as unknown as AdmissionRepository);

afterEach(() => {
  setMemberRepository(null);
  setAdmissionRepository(null);
  setAppointmentsRepository(null);
  setLeadersRepository(null);
  setOrgRepository(null);
});

const screenAt = () =>
  render(
    <MemoryRouter initialEntries={['/leader/members/new']}>
      <Routes>
        <Route path="/leader/members/new" element={<MemberForm />} />
      </Routes>
    </MemoryRouter>,
  );

describe('the add screen', () => {
  // The scout's shape is the admission form, not a member form: `public.members_save` refuses creation since 0283, so a
  // scout who was typed into this screen would be refused at submit. He starts from the same form the office uses, and
  // his application lands in the same queue.
  it('offers the two kinds, and a scout opens the admission form', async () => {
    setMemberRepository(memberRepository());
    setAppointmentsRepository(appointmentsRepository());
    setOrgRepository(orgRepository());
    setAdmissionRepository(admissionRepository([]));
    screenAt();

    expect(await screen.findByRole('radio', { name: /عضو/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /قائد/ })).not.toBeChecked();
    expect(await screen.findByText('تقديم جديد')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /حفظ الطلب/ })).toBeInTheDocument();
    // Not the registry's own create form: that path no longer exists.
    expect(screen.queryByRole('button', { name: 'أضف العضو' })).toBeNull();
  });

  it('records the scout as an application, not as a member', async () => {
    const recorded: AdmissionInput[] = [];
    const save = vi.fn();
    setMemberRepository({ ...memberRepository(), save });
    setAppointmentsRepository(appointmentsRepository());
    setOrgRepository(orgRepository());
    setAdmissionRepository(admissionRepository(recorded));
    screenAt();

    await userEvent.type(await screen.findByLabelText('الاسم الأول'), 'يوسف');
    await userEvent.type(screen.getByLabelText('اسم الأب'), 'سامي');
    await userEvent.type(screen.getByLabelText('اسم العائلة'), 'حسن');
    const birth = within(screen.getByRole('group', { name: /تاريخ الميلاد/ }));
    await userEvent.type(birth.getByLabelText('اليوم'), '12');
    await userEvent.type(birth.getByLabelText('الشهر'), '04');
    await userEvent.type(birth.getByLabelText('السنة'), '2015');
    await userEvent.type(screen.getByLabelText('اسم ولي الأمر'), 'سامي حسن');
    await userEvent.type(screen.getByLabelText('صلة القرابة'), 'أب');
    await userEvent.type(screen.getByLabelText('هاتف ولي الأمر'), '01099887766');
    await userEvent.click(screen.getByRole('button', { name: /حفظ الطلب/ }));

    await waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]).toMatchObject({ firstNameAr: 'يوسف', fatherNameAr: 'سامي', lastNameAr: 'حسن', guardianPhone: '01099887766' });
    // The registry's write was never asked to create anybody.
    expect(save).not.toHaveBeenCalled();
    // The leader gets the reference his office can quote — not a link into the approver's queue.
    expect(await screen.findByText(/AD-2027-0001/)).toBeInTheDocument();
  });

  it('reveals the post and its scope when the kind is a leader, in the same form', async () => {
    setMemberRepository(memberRepository());
    setAppointmentsRepository(appointmentsRepository());
    setOrgRepository(orgRepository());
    screenAt();

    await userEvent.click(await screen.findByRole('radio', { name: /قائد/ }));

    expect(await screen.findByText('المنصب')).toBeInTheDocument();
    expect(screen.getByText('نطاق المنصب')).toBeInTheDocument();
    // The scout's structure fields are gone: a leader is appointed to a scope, not placed in a stage.
    expect(screen.queryByText('المرحلة')).not.toBeInTheDocument();
    // The post comes from the same catalogue the appointments screen reads.
    await waitFor(() => expect(screen.getByRole('option', { name: 'قائد الفريق الكشفي' })).toBeInTheDocument());
  });

  it('sends one leader creation carrying the post\'s own role, and shows the code and password once', async () => {
    const calls: LeaderCreationInput[] = [];
    const leaders: LeadersRepository = {
      isConfigured: true,
      create: async (input): Promise<LeaderCreation> => {
        calls.push(input);
        return { ok: true, userId: 'u-9', loginCode: 'L-QF972M', password: 'temp-password-1', appointmentId: 'a-9' };
      },
    };
    setMemberRepository(memberRepository());
    setAppointmentsRepository(appointmentsRepository());
    setLeadersRepository(leaders);
    setOrgRepository(orgRepository());
    screenAt();

    await userEvent.click(await screen.findByRole('radio', { name: /قائد/ }));
    await userEvent.type(screen.getByLabelText('الاسم الكامل'), 'أحمد سامي');
    await userEvent.selectOptions(await screen.findByLabelText('المنصب'), 'UL');
    await userEvent.selectOptions(screen.getByLabelText('نطاق المنصب'), 'unit');
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'فرقة الأشبال أ' }).length).toBeGreaterThan(0));
    await userEvent.selectOptions(screen.getByLabelText('الفرقة'), 'unit-a1');
    await userEvent.click(screen.getByRole('button', { name: 'اعمل الحساب والمنصب' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      fullName: 'أحمد سامي',
      // The role is the post's, not a value the screen chose: an account whose role and post disagree would grant two
      // different things.
      role: 'unit_leader',
      positionCode: 'UL',
      scopeType: 'unit',
      scopeId: 'unit-a1',
    });
    expect(await screen.findByText('L-QF972M')).toBeInTheDocument();
    expect(screen.getByText('temp-password-1')).toBeInTheDocument();
  });

  it('shows the database\'s own refusal instead of a generic failure', async () => {
    setMemberRepository(memberRepository());
    setAppointmentsRepository(appointmentsRepository());
    setLeadersRepository({
      isConfigured: true,
      create: async () => ({ ok: false, reason: 'error', message: 'this post already has a holder in this scope for an overlapping period' }),
    });
    setOrgRepository(orgRepository());
    screenAt();

    await userEvent.click(await screen.findByRole('radio', { name: /قائد/ }));
    await userEvent.type(screen.getByLabelText('الاسم الكامل'), 'أحمد سامي');
    await userEvent.selectOptions(await screen.findByLabelText('المنصب'), 'UL');
    await userEvent.click(screen.getByRole('button', { name: 'اعمل الحساب والمنصب' }));

    expect(await screen.findByText('this post already has a holder in this scope for an overlapping period')).toBeInTheDocument();
  });
});
