import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ChangePassword } from '../../src/app/pages/ChangePassword';
import { setAuthProvider, type AuthProvider } from '../../src/core/auth';
import { setAccountsRepository, type AccountsRepository } from '../../src/core/accounts';

/**
 * The password screen.
 *
 * What it must never get wrong: a new password is not set for anyone who cannot type the current one. The screen is
 * reachable from the account menu, so an open session on a shared machine is one click away from it — and if the
 * current password were not checked, that click would be enough to take the account over.
 */

beforeAll(async () => {
  await initI18n('ar');
});

afterEach(() => {
  setAuthProvider(null);
  setAccountsRepository(null);
});

function fakeAuth(known: string) {
  const updatePassword = vi.fn(async () => ({ ok: true as const }));
  const verifyPassword = vi.fn(async (password: string) => password === known);
  const provider = {
    id: 'supabase' as const,
    isConfigured: true,
    updatePassword,
    verifyPassword,
    signOut: vi.fn(async () => undefined),
    getSession: vi.fn(async () => null),
  } as unknown as AuthProvider;
  setAuthProvider(provider);
  return { updatePassword, verifyPassword };
}

function fakeAccounts() {
  const markPasswordChanged = vi.fn(async () => ({ ok: true as const, data: true }));
  const repository = {
    isConfigured: true,
    markPasswordChanged,
  } as unknown as AccountsRepository;
  setAccountsRepository(repository);
  return { markPasswordChanged };
}

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/change-password']}>
      <ChangePassword />
    </MemoryRouter>,
  );
}

async function fill(current: string, next: string, confirm: string) {
  const user = userEvent.setup();
  if (current !== '') await user.type(screen.getByLabelText('كلمة المرور الحالية'), current);
  await user.type(screen.getByLabelText('كلمة المرور الجديدة'), next);
  await user.type(screen.getByLabelText('تأكيد كلمة المرور'), confirm);
  await user.click(screen.getByRole('button', { name: 'احفظ كلمة المرور' }));
}

describe('the password screen', () => {
  it('refuses a wrong current password and changes nothing', async () => {
    const { updatePassword } = fakeAuth('القديمة-الصحيحة');
    fakeAccounts();
    renderScreen();
    await fill('غلط-تمامًا', 'كلمة-مرور-جديدة-12', 'كلمة-مرور-جديدة-12');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('كلمة المرور الحالية غلط.'));
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it('asks for the current password before anything else', async () => {
    const { verifyPassword, updatePassword } = fakeAuth('القديمة-الصحيحة');
    fakeAccounts();
    renderScreen();
    await fill('', 'كلمة-مرور-جديدة-12', 'كلمة-مرور-جديدة-12');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('اكتب كلمة المرور الحالية.'));
    expect(verifyPassword).not.toHaveBeenCalled();
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it('replaces the password once the current one checks out', async () => {
    const { updatePassword, verifyPassword } = fakeAuth('القديمة-الصحيحة');
    const { markPasswordChanged } = fakeAccounts();
    renderScreen();
    await fill('القديمة-الصحيحة', 'كلمة-مرور-جديدة-12', 'كلمة-مرور-جديدة-12');
    await waitFor(() => expect(updatePassword).toHaveBeenCalledWith('كلمة-مرور-جديدة-12'));
    expect(verifyPassword).toHaveBeenCalledWith('القديمة-الصحيحة');
    await waitFor(() => expect(markPasswordChanged).toHaveBeenCalled());
  });

  it('does not ask the server about a new password that breaks the rules', async () => {
    const { verifyPassword, updatePassword } = fakeAuth('القديمة-الصحيحة');
    fakeAccounts();
    renderScreen();
    await fill('القديمة-الصحيحة', 'قصيرة', 'مختلفة');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('كلمة المرور لازم تكون 12 حرف على الأقل.'));
    expect(verifyPassword).not.toHaveBeenCalled();
    expect(updatePassword).not.toHaveBeenCalled();
  });
});
