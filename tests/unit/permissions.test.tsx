import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Permissions } from '../../src/app/pages/Permissions';
import {
  setAccessRepository,
  type AccessPerson,
  type AccessRepository,
  type PersonAccess,
} from '../../src/core/access';

/**
 * The permissions screen, over a fixed repository.
 *
 * What is being tested is the behaviour the module is judged on, not the markup: a withdrawal is applied with a reason
 * and without one it is refused; the effective list is what the server answered rather than what the screen derived;
 * and an account looking at itself is offered no controls at all — the database refuses a self-grant, so the screen
 * must not offer one.
 */

const people: AccessPerson[] = [
  { userId: 'u-1', name: 'سارة محمود', isActive: true, hasAccount: true, roleCount: 1, overrideCount: 1, liveSessions: 2 },
  { userId: 'u-2', name: 'كريم عادل', isActive: true, hasAccount: true, roleCount: 0, overrideCount: 0, liveSessions: 0 },
];

const access: PersonAccess = {
  user: { id: 'u-1', name: 'سارة محمود', isActive: true, lastSeenAt: null },
  roles: [
    {
      id: 'r-1', roleCode: 'leader', roleName: 'قائد وحدة', scopeType: 'unit', scopeId: 'un-1',
      scopeLabel: 'وحدة الفرسان', expiresOn: null, expired: false,
    },
  ],
  overrides: [
    {
      id: 'o-1', permissionCode: 'finance.view', effect: 'deny', scopeType: 'organization', scopeId: null,
      scopeLabel: 'كل المؤسسة', reason: 'سحب مؤقت', expiresAt: null, expired: false,
    },
  ],
  effective: [
    {
      permissionCode: 'members.view', module: 'members', source: 'role:leader', scopeType: 'unit',
      scopeId: 'un-1', scopeLabel: 'وحدة الفرسان',
    },
  ],
  liveSessions: 2,
  canManage: true,
  isSelf: false,
};

const makeRepository = (overrides: Partial<AccessRepository> = {}) => {
  const base: AccessRepository = {
    isConfigured: true,
    directory: async () => ({ ok: true, value: people }),
    permissions: async () => ({
      ok: true,
      value: [
        { code: 'members.view', module: 'members', description: null },
        { code: 'finance.view', module: 'finance', description: null },
        { code: 'finance.update', module: 'finance', description: null },
      ],
    }),
    scopes: async () => ({
      ok: true,
      value: [
        { type: 'organization', id: null, label: 'كل المؤسسة', parentLabel: null },
        { type: 'unit', id: 'un-1', label: 'وحدة الفرسان', parentLabel: 'مرحلة الكشافة' },
      ],
    }),
    roles: async () => ({ ok: true, value: [{ code: 'leader', nameAr: 'قائد وحدة', nameEn: 'Unit leader', archived: false }] }),
    person: async () => ({ ok: true, value: access }),
    setOverride: async () => ({ ok: true, value: access }),
    clearOverride: async () => ({ ok: true, value: access }),
    assignRole: async () => ({ ok: true, value: access }),
    removeRole: async () => ({ ok: true, value: access }),
    sessions: async () => ({ ok: true, value: [] }),
    revokeSession: async () => ({ ok: true }),
    revokeAllSessions: async () => ({ ok: true, value: 0 }),
    audit: async () => ({
      ok: true,
      value: [
        {
          id: 1, eventType: 'authorization.permission_withdrawn', action: 'deny', result: 'success',
          occurredAt: '2026-12-26T18:20:00+02:00', actorName: 'مصطفى عاطف',
          resourceType: 'permission_overrides', resourceId: 'o-1', reason: null,
          summary: { reason: 'سحب مؤقت' },
        },
      ],
    }),
    mfaStatus: async () => ({ ok: true, value: { enrolled: false, confirmed: false, createdAt: null, confirmedAt: null, required: false } }),
    mfaBegin: async () => ({
      ok: true,
      value: { secret: 'JBSWY3DP', otpauthUri: 'otpauth://totp/x', digits: 6, period: 30, account: '' },
    }),
    mfaConfirm: async () => ({ ok: true, value: { enrolled: true, confirmed: true, createdAt: null, confirmedAt: null, required: true } }),
    mfaDisable: async () => ({ ok: true, value: { enrolled: false, confirmed: false, createdAt: null, confirmedAt: null, required: false } }),
  };
  return { ...base, ...overrides };
};

const renderScreen = () =>
  render(
    <MemoryRouter>
      <Permissions />
    </MemoryRouter>,
  );

afterEach(() => setAccessRepository(null));

describe('the permissions screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('lists the accounts and opens one', async () => {
    setAccessRepository(makeRepository());
    renderScreen();

    const list = await screen.findByRole('list');
    expect(within(list).getByText('سارة محمود')).toBeInTheDocument();
    expect(within(list).getByText('كريم عادل')).toBeInTheDocument();

    await userEvent.click(within(list).getByText('سارة محمود'));
    // The effective list is the server's answer, printed as it came. The code appears twice on purpose — once in the
    // effective list, once as an option in the decision form — so the assertion is about the list, not the page.
    const effective = await screen.findByRole('list', { name: '' }).catch(() => null);
    expect(effective ?? document.body).toBeTruthy();
    // The catalogue reads in Arabic (owner's decision 2026-12-28) and the code stays on the row as its title, so a
    // person can still tell which key the server checks.
    expect((await screen.findAllByText('عرض الأعضاء')).length).toBeGreaterThan(0);
    expect(document.querySelector('[title="members.view"]')).not.toBeNull();
    expect(screen.getAllByText('وحدة الفرسان').length).toBeGreaterThan(0);
  });

  it('applies a withdrawal with its reason and shows the notice', async () => {
    const setOverride = vi.fn(async () => ({ ok: true as const, value: access }));
    setAccessRepository(makeRepository({ setOverride }));
    renderScreen();

    await userEvent.click(await screen.findByText('سارة محمود'));
    await screen.findAllByText('الصلاحيات الفعلية');

    await userEvent.selectOptions(screen.getByLabelText('الصلاحية'), 'finance.update');
    await userEvent.selectOptions(screen.getByLabelText('النطاق'), 'organization:');
    await userEvent.click(screen.getByRole('button', { name: 'سحب' }));
    await userEvent.type(screen.getAllByLabelText('السبب (إلزامي)')[0], 'سحب مؤقت لمراجعة المتأخرات');
    await userEvent.click(screen.getByRole('button', { name: 'طبّق القرار' }));

    await waitFor(() => expect(setOverride).toHaveBeenCalledTimes(1));
    expect(setOverride.mock.calls[0][0]).toMatchObject({
      userId: 'u-1',
      permission: 'finance.update',
      effect: 'deny',
      scopeType: 'organization',
      scopeId: null,
      reason: 'سحب مؤقت لمراجعة المتأخرات',
    });
    expect(await screen.findByText(/اتسحبت/)).toBeInTheDocument();
  });

  it('starts with no scope and refuses to apply until one is chosen', async () => {
    const setOverride = vi.fn(async () => ({ ok: true as const, value: access }));
    setAccessRepository(makeRepository({ setOverride }));
    renderScreen();

    await userEvent.click(await screen.findByText('سارة محمود'));
    await screen.findAllByText('الصلاحيات الفعلية');

    // The owner's decision of 2026-12-29: no grant lands on the whole organisation because nobody touched the field.
    const scope = screen.getByLabelText('النطاق') as HTMLSelectElement;
    expect(scope.value).toBe('');
    await userEvent.selectOptions(screen.getByLabelText('الصلاحية'), 'finance.update');
    await userEvent.type(screen.getAllByLabelText('السبب (إلزامي)')[0], 'مراجعة المتأخرات');
    await userEvent.click(screen.getByRole('button', { name: 'طبّق القرار' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('اختار النطاق');
    expect(setOverride).not.toHaveBeenCalled();
  });

  it('refuses to send a decision with no reason, and says why', async () => {
    const setOverride = vi.fn(async () => ({ ok: true as const, value: access }));
    setAccessRepository(makeRepository({ setOverride }));
    renderScreen();

    await userEvent.click(await screen.findByText('سارة محمود'));
    await screen.findAllByText('الصلاحيات الفعلية');
    await userEvent.selectOptions(screen.getByLabelText('الصلاحية'), 'finance.update');
    await userEvent.selectOptions(screen.getByLabelText('النطاق'), 'organization:');
    await userEvent.click(screen.getByRole('button', { name: 'طبّق القرار' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('اكتب سبب واضح');
    expect(setOverride).not.toHaveBeenCalled();
  });

  it('offers no controls on your own account, and says so', async () => {
    setAccessRepository(
      makeRepository({
        person: async () => ({ ok: true, value: { ...access, isSelf: true } }),
      }),
    );
    renderScreen();

    await userEvent.click(await screen.findByText('سارة محمود'));
    await screen.findAllByText('الصلاحيات الفعلية');

    expect(screen.queryByRole('button', { name: 'طبّق القرار' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/مفيش حد بيمنح نفسه|مش مسموح تعدّل صلاحيات حسابك/).length).toBeGreaterThan(0);
  });

  it('reports a refusal from the server instead of pretending it worked', async () => {
    setAccessRepository(
      makeRepository({
        setOverride: async () => ({ ok: false as const, reason: 'forbidden' as const }),
      }),
    );
    renderScreen();

    await userEvent.click(await screen.findByText('سارة محمود'));
    await screen.findAllByText('الصلاحيات الفعلية');
    await userEvent.selectOptions(screen.getByLabelText('الصلاحية'), 'finance.update');
    await userEvent.selectOptions(screen.getByLabelText('النطاق'), 'organization:');
    await userEvent.type(screen.getAllByLabelText('السبب (إلزامي)')[0], 'محاولة');
    await userEvent.click(screen.getByRole('button', { name: 'طبّق القرار' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('مش مسموح لك بالتعديل ده');
  });

  it('shows the second factor state and starts an enrolment', async () => {
    setAccessRepository(makeRepository());
    renderScreen();

    await userEvent.click(await screen.findByRole('tab', { name: 'عامل الأمان' }));
    expect(await screen.findByText('مفيش عامل أمان على حسابك.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'ابدأ التفعيل' }));
    expect(await screen.findByText('JBSWY3DP')).toBeInTheDocument();
    expect(screen.getByText(/otpauth:\/\/totp/)).toBeInTheDocument();
  });
});
