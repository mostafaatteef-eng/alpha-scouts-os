import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberForm } from '../../src/app/pages/MemberForm';
import { setMemberRepository, type MemberRepository, type MemberFormValues } from '../../src/core/members/form';

/**
 * Adding a member and editing one.
 *
 * The rules live in the database; this screen's job is to show them. So the tests are about the two things that can go
 * wrong here: the form not sending what the person typed, and a refusal coming back as a code that never becomes a
 * sentence under the right field.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const structure = {
  stages: [
    { id: 'stage-baraem', code: 'baraem', name_ar: 'البراعم', gender: 'mixed' },
    { id: 'stage-ashbal', code: 'ashbal', name_ar: 'الأشبال', gender: 'male' },
  ],
  units: [
    { id: 'unit-n1-a', code: 'n1-a', name_ar: 'فرقة النيل أ', stage_id: 'stage-baraem', section_name_ar: 'شمال', capacity: 24, active_members: 18 },
    { id: 'unit-a1', code: 'a1', name_ar: 'فرقة الأشبال أ', stage_id: 'stage-ashbal', section_name_ar: 'شمال', capacity: 20, active_members: 11 },
  ],
};

const member = {
  member_id: 'm-1',
  scout_code: 'AS-2026-0142',
  first_name_ar: 'مريم',
  father_name_ar: 'أحمد',
  grandfather_name_ar: 'حسن',
  last_name_ar: 'محمود',
  first_name_en: '',
  father_name_en: '',
  grandfather_name_en: '',
  last_name_en: '',
  gender: 'female' as const,
  birth_date: '2015-11-03',
  stage_id: 'stage-baraem',
  unit_id: 'unit-n1-a',
  status: 'active',
  joined_on: '2026-09-01',
  school: '',
  notes: '',
  guardian_name: 'حسن محمود',
  guardian_phone: '+201198765432',
  guardian_email: '',
  guardian_relation: 'أب',
};

function fake(overrides: Partial<MemberRepository> = {}): MemberRepository {
  return {
    isConfigured: true,
    read: async (memberId) => ({ ok: true, data: { member: memberId ? member : null, structure, can: { create: true, update: true } } }),
    save: async () => ({ ok: true, data: { memberId: 'm-2', scoutCode: 'AS-2026-0143', created: true } }),
    ...overrides,
  };
}

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/members/new" element={<MemberForm />} />
        <Route path="/admin/members/:memberId/edit" element={<MemberForm />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('the member form', () => {
  // Creation is not this screen's any more: `public.members_save` refuses it (`member_creation_via_admission`), so the
  // administration portal's create screen draws the leader's form and nothing else. A scout starts from the admission
  // form, which is its own tab beside it.
  it('the create screen in the administration portal is the leader\'s, not a scout\'s', async () => {
    setMemberRepository(fake());
    open('/admin/members/new');

    expect(await screen.findByLabelText('الاسم الكامل')).toBeInTheDocument();
    // No scout fields, and no kind to choose: the two shapes are two tabs here, not one screen with a switch.
    expect(screen.queryByLabelText('الاسم الأول')).toBeNull();
    expect(screen.queryByRole('radio', { name: /عضو/ })).toBeNull();
  });

  it('sends what the person typed on an edit, with the stage and the unit they are in', async () => {
    const save = vi.fn(async () => ({ ok: true as const, data: { memberId: 'm-1', scoutCode: 'AS-2026-0142', created: false } }));
    setMemberRepository(fake({ save }));
    open('/admin/members/m-1/edit');

    const first = await screen.findByLabelText('الاسم الأول');
    await userEvent.clear(first);
    await userEvent.type(first, 'أحمد');
    // The date is typed into the product's own boxes: day, month, year — never a browser control in its own locale.
    const birth = within(screen.getByRole('group', { name: /تاريخ الميلاد/ }));
    await userEvent.clear(birth.getByLabelText('اليوم'));
    await userEvent.type(birth.getByLabelText('اليوم'), '12');
    await userEvent.clear(birth.getByLabelText('الشهر'));
    await userEvent.type(birth.getByLabelText('الشهر'), '04');
    await userEvent.clear(birth.getByLabelText('السنة'));
    await userEvent.type(birth.getByLabelText('السنة'), '2016');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ التعديل' }));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [values, id] = save.mock.calls[0] as unknown as [MemberFormValues, string | null];
    expect(values.first_name_ar).toBe('أحمد');
    expect(values.birth_date).toBe('2016-04-12');
    expect(values.stage_id).toBe('stage-baraem');
    expect(values.unit_id).toBe('unit-n1-a');
    // The edit carries the member's own id: an edit that sent no id would be a creation, and creation is refused.
    expect(id).toBe('m-1');
  });

  it('offers only the units of the chosen stage', async () => {
    setMemberRepository(fake());
    open('/admin/members/m-1/edit');
    const unit = await screen.findByLabelText('الفرقة');
    expect(unit.textContent).toContain('فرقة النيل أ');
    expect(unit.textContent).not.toContain('فرقة الأشبال أ');
    await userEvent.selectOptions(screen.getByLabelText('المرحلة'), 'stage-ashbal');
    await waitFor(() => expect(screen.getByLabelText('الفرقة').textContent).toContain('فرقة الأشبال أ'));
    expect(screen.getByLabelText('الفرقة').textContent).not.toContain('فرقة النيل أ');
  });

  it('writes the refusal under the field the database named', async () => {
    setMemberRepository(
      fake({
        save: async () => ({ ok: false as const, problem: { code: 'unit_full', params: { unit: 'n1-a', capacity: '24' } } }),
      }),
    );
    open('/admin/members/m-1/edit');
    await userEvent.type(await screen.findByLabelText('الاسم الأول'), 'أحمد');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ التعديل' }));

    // The sentence is the screen's, built from the code and the parameters the server sent back.
    expect(await screen.findByText('الفرقة «n1-a» كاملة (24 أعضاء)')).toBeInTheDocument();
  });

  it('refuses before the form when the person may not edit this member', async () => {
    setMemberRepository(
      fake({
        read: async (memberId) => ({
          ok: true,
          data: { member: memberId ? member : null, structure, can: { create: false, update: false } },
        }),
      }),
    );
    open('/admin/members/m-1/edit');
    expect(await screen.findByText(/مالكش صلاحية تعدّل عضو/)).toBeInTheDocument();
    // The form is not drawn at all: no field to fill, no save to press.
    expect(screen.queryByLabelText('الاسم الأول')).toBeNull();
  });

  it('starts an edit from the member as they are, and shows the number that will not change', async () => {
    setMemberRepository(fake());
    open('/admin/members/m-1/edit');
    expect(await screen.findByDisplayValue('مريم')).toBeInTheDocument();
    expect(screen.getByDisplayValue('حسن محمود')).toBeInTheDocument();
    expect(screen.getAllByText(/AS-2026-0142/).length).toBeGreaterThan(0);
  });
});
