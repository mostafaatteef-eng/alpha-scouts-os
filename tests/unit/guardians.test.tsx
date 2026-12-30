import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Guardians } from '../../src/app/pages/Guardians';
import { MembersTabs } from '../../src/app/pages/MembersTabs';
import { NO_CAPABILITIES, setCapabilityRepository, type Capabilities } from '../../src/core/capabilities';

const capabilities = (granted: Partial<Capabilities>) => ({
  isConfigured: true,
  load: async () => ({ ...NO_CAPABILITIES, ...granted }),
});
import {
  setGuardiansRepository,
  type GuardianLinkInput,
  type GuardianRow,
  type GuardiansRepository,
  type MemberGuardianStatus,
} from '../../src/core/guardians';

/**
 * The guardians screen.
 *
 * What it must not do: decide who is in scope, or invent a number. So the tests hold the two things it can get wrong —
 * showing a control it should not, and sending a link that is not the one the person asked for — plus the shape of a
 * refusal, which arrives as a code and becomes a sentence under the field it names.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const guardian = (over: Partial<GuardianRow> = {}): GuardianRow => ({
  guardianId: 'g-1',
  fullName: 'حسن محمود',
  phone: '+201198765432',
  email: null,
  hasAccount: false,
  memberCount: 2,
  memberNames: 'حسن مريم، حسن يوسف',
  ...over,
});

const member = (over: Partial<MemberGuardianStatus> = {}): MemberGuardianStatus => ({
  memberId: 'm-5',
  scoutCode: 'AS-2026-0171',
  firstNameAr: 'طه',
  lastNameAr: 'رمضان',
  unitNameAr: 'فرقة النيل ب',
  stageNameAr: 'البراعم',
  status: 'active',
  guardianCount: 0,
  exemptionReason: null,
  ...over,
});

function fake(over: Partial<GuardiansRepository> = {}): GuardiansRepository {
  return {
    isConfigured: true,
    loadTabs: async () => ({ ok: true as const, data: [{ tabKey: 'guardians', visible: true }] }),
    loadSummary: async () => ({
      ok: true,
      data: { summary: { members: 7, guardians: 3, links: 4, withoutGuardian: 2, exempt: 1 }, canWrite: true },
    }),
    loadList: async () => ({ ok: true, data: [guardian()] }),
    loadDetail: async () => ({
      ok: true,
      data: {
        guardianId: 'g-1',
        fullName: 'حسن محمود',
        phone: '+201198765432',
        email: null,
        hasAccount: false,
        members: [
          {
            memberId: 'm-1',
            scoutCode: 'AS-2026-0142',
            firstNameAr: 'مريم',
            lastNameAr: 'حسن',
            unitNameAr: 'فرقة النيل أ',
            stageNameAr: 'البراعم',
            status: 'active',
            relation: 'father',
            isPrimary: true,
          },
        ],
      },
    }),
    loadMembers: async () => ({
      ok: true,
      data: [member(), member({ memberId: 'm-7', firstNameAr: 'خالد', lastNameAr: 'منير', exemptionReason: 'مستقل بقرار اللجنة' })],
    }),
    link: async () => ({ ok: true, data: { guardianId: 'g-1', memberId: 'm-5' } }),
    register: async () => ({ ok: true, data: { guardianId: 'g-1', memberId: 'm-5', code: 'ABCD2345', expiresAt: '2027-01-06T00:00:00Z' } }),
    unlink: async () => ({ ok: true, data: { memberId: 'm-1' } }),
    setExemption: async () => ({ ok: true, data: { memberId: 'm-5' } }),
    clearExemption: async () => ({ ok: true, data: { memberId: 'm-7' } }),
    ...over,
  };
}

const open = () =>
  render(
    <MemoryRouter>
      <Guardians />
    </MemoryRouter>,
  );

describe('the guardians screen', () => {
  it('shows the counters the server sent, including the members with nobody', async () => {
    setGuardiansRepository(fake());
    open();
    expect(await screen.findByText('بدون ولي أمر')).toBeInTheDocument();
    // The strip's numbers are the server's, not a count of the rows that happen to be loaded: the fixture loads one
    // guardian row and the strip still says three.
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('shows how many members a guardian carries, and their names', async () => {
    setGuardiansRepository(fake());
    open();
    expect(await screen.findByText('عضوان')).toBeInTheDocument();
    expect(screen.getByText('حسن مريم، حسن يوسف')).toBeInTheDocument();
  });

  it('opens one guardian to every member they are linked to, with the relation and the primary flag', async () => {
    setGuardiansRepository(fake());
    open();
    await userEvent.click(await screen.findByRole('button', { name: /حسن محمود/ }));
    const row = (await screen.findByText('AS-2026-0142')).closest('tr') as HTMLElement;
    expect(within(row).getByText('أب')).toBeInTheDocument();
    expect(within(row).getByText('أساسي')).toBeInTheDocument();
  });

  it('registers a new guardian for the member whose row was used, and shows the code it answered, once', async () => {
    const register = vi.fn(async () => ({
      ok: true as const,
      data: { guardianId: 'g-9', memberId: 'm-5', code: 'ABCD2345', expiresAt: '2027-01-06T00:00:00Z' },
    }));
    const link = vi.fn(async () => ({ ok: true as const, data: { guardianId: 'g-9', memberId: 'm-5' } }));
    setGuardiansRepository(fake({ register, link }));
    open();

    await userEvent.click(await screen.findByRole('button', { name: /اربط ولي أمر/ }));
    await userEvent.type(screen.getByLabelText('اسم ولي الأمر'), 'سيد رمضان');
    await userEvent.type(screen.getByLabelText('رقم الموبايل'), '01000000001');
    await userEvent.selectOptions(screen.getByLabelText('نوع العلاقة'), 'father');
    await userEvent.click(screen.getByRole('button', { name: 'اربط' }));

    // One call, not two: the link and the code are the same fact (0312).
    expect(register).toHaveBeenCalledTimes(1);
    expect(link).not.toHaveBeenCalled();
    const [input] = register.mock.calls[0] as unknown as [GuardianLinkInput];
    expect(input.memberId).toBe('m-5');
    expect(input.fullName).toBe('سيد رمضان');
    expect(input.relation).toBe('father');
    expect(input.guardianId ?? null).toBeNull();

    // The code is on the screen, and dismissing it takes it away.
    expect(await screen.findByText('ABCD-2345')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /قفلته/ }));
    expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument();
  });

  it('links an existing guardian to a second member, which is how siblings are made', async () => {
    const link = vi.fn(async () => ({ ok: true as const, data: { guardianId: 'g-1', memberId: 'm-7' } }));
    setGuardiansRepository(fake({ link }));
    open();

    await userEvent.click(await screen.findByRole('button', { name: /حسن محمود/ }));
    await userEvent.click(await screen.findByRole('button', { name: /أضف عضوًا لولي الأمر ده/ }));
    await userEvent.selectOptions(screen.getByLabelText('العضو'), 'm-7');
    await userEvent.click(screen.getByRole('button', { name: 'أضف' }));

    const [input] = link.mock.calls[0] as unknown as [GuardianLinkInput];
    expect(input.guardianId).toBe('g-1');
    expect(input.memberId).toBe('m-7');
  });

  it('writes a refusal under the field the server named, with its value', async () => {
    setGuardiansRepository(
      fake({ register: async () => ({ ok: false, problem: { code: 'guardian_phone_taken', params: { name: 'حسن محمود' } } }) }),
    );
    open();

    await userEvent.click(await screen.findByRole('button', { name: /اربط ولي أمر/ }));
    await userEvent.type(screen.getByLabelText('اسم ولي الأمر'), 'حسن محمود');
    await userEvent.type(screen.getByLabelText('رقم الموبايل'), '01000000001');
    await userEvent.click(screen.getByRole('button', { name: 'اربط' }));

    expect(await screen.findByText(/الرقم ده مسجّل باسم «حسن محمود»/)).toBeInTheDocument();
  });

  it('asks for a reason before recording an exception', async () => {
    const setExemption = vi.fn(async () => ({ ok: true as const, data: { memberId: 'm-5' } }));
    setGuardiansRepository(fake({ setExemption }));
    open();

    await userEvent.click(await screen.findByRole('button', { name: /سجّل استثناء/ }));
    await userEvent.type(screen.getByLabelText('سبب الاستثناء'), 'مستقل بقرار اللجنة');
    await userEvent.click(screen.getByRole('button', { name: 'سجّل الاستثناء' }));

    expect(setExemption).toHaveBeenCalledWith('m-5', 'مستقل بقرار اللجنة');
  });

  it('lists an exempt member apart from the members who have nobody', async () => {
    setGuardiansRepository(fake());
    open();
    expect(await screen.findByText('أعضاء مستقلون باستثناء')).toBeInTheDocument();
    expect(screen.getByText(/مستقل بقرار اللجنة/)).toBeInTheDocument();
  });

  it('gives a reader without guardians.update no way in to write', async () => {
    setGuardiansRepository(
      fake({
        loadSummary: async () => ({
          ok: true,
          data: { summary: { members: 7, guardians: 3, links: 4, withoutGuardian: 2, exempt: 1 }, canWrite: false },
        }),
      }),
    );
    open();
    await screen.findByText('حسن محمود');
    expect(screen.queryByRole('button', { name: /اربط ولي أمر/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /سجّل استثناء/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /شيل الاستثناء/ })).not.toBeInTheDocument();
  });
});

describe('the tab bar', () => {
  const bar = () =>
    render(
      <MemoryRouter initialEntries={['/admin/members']}>
        <MembersTabs />
      </MemoryRouter>,
    );

  // The tab's visibility comes from `app.my_capabilities` (0075/0076), the same answer the navigation and every other
  // bar reads — one source, not a second function per module. These two tests pin that: absent for an account without
  // the area, present and opening for one with it.
  it('does not draw the guardians tab for an account without the area — absent, not hidden', async () => {
    setCapabilityRepository(capabilities({ members: true }));
    bar();
    expect(await screen.findByRole('link', { name: 'الأعضاء' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'أولياء الأمور' })).not.toBeInTheDocument();
  });

  it('draws it, and it opens, for an account the server allows', async () => {
    setCapabilityRepository(capabilities({ members: true, guardians: true }));
    bar();
    const link = await screen.findByRole('link', { name: 'أولياء الأمور' });
    expect(link).toHaveAttribute('href', '/admin/guardians');
  });
});
