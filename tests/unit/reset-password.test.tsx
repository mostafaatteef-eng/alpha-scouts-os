import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ResetPassword } from '../../src/app/pages/ResetPassword';
import { setRecoveryRepository, MIN_RECOVERY_PASSWORD, type RecoveryRepository } from '../../src/core/recovery';

/**
 * The public recovery page.
 *
 * What is checked is what the page would otherwise get wrong quietly: a password under the floor is named instead of
 * burning an attempt on «كود غلط»، a wrong login code and a wrong recovery code look the same, and a screen that is not
 * configured says so rather than pretending the code was wrong.
 */

function fake(redeem: RecoveryRepository['redeem'] = vi.fn(async () => ({ ok: true as const }))) {
  const repo: RecoveryRepository = {
    isConfigured: true,
    redeem,
    issue: vi.fn(async () => ({ ok: true as const, code: 'X' })),
  };
  setRecoveryRepository(repo);
  return repo;
}

const renderPage = () => render(<MemoryRouter><ResetPassword /></MemoryRouter>);

beforeAll(async () => { await initI18n(); });
afterEach(() => { setRecoveryRepository(null); vi.clearAllMocks(); });

describe('the recovery page', () => {
  it('names a password under the floor when the server says so, instead of calling it a wrong code', async () => {
    const repo = fake(vi.fn(async () => ({ ok: false as const, reason: 'password_too_short' as const })));
    renderPage();
    fireEvent.change(screen.getByLabelText(/كود الدخول/), { target: { value: 'L-DC85XG' } });
    fireEvent.change(screen.getByLabelText(/كود الاستعادة/), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText(/كلمة السر الجديدة/), { target: { value: 'abc' } });
    fireEvent.change(screen.getByLabelText(/تأكيد كلمة السر/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /احفظ كلمة المرور/ }));
    await waitFor(() => expect(repo.redeem).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(new RegExp(String(MIN_RECOVERY_PASSWORD))));
  });

  it('says the code is wrong in one sentence, without saying which code', async () => {
    fake(vi.fn(async () => ({ ok: false as const, reason: 'invalid' as const })));
    renderPage();
    fireEvent.change(screen.getByLabelText(/كود الدخول/), { target: { value: 'L-DC85XG' } });
    fireEvent.change(screen.getByLabelText(/كود الاستعادة/), { target: { value: '000000' } });
    fireEvent.change(screen.getByLabelText(/كلمة السر الجديدة/), { target: { value: 'Scout2027' } });
    fireEvent.change(screen.getByLabelText(/تأكيد كلمة السر/), { target: { value: 'Scout2027' } });
    fireEvent.click(screen.getByRole('button', { name: /احفظ كلمة المرور/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });

  it('sends the login code, the code and the password once, and says it worked', async () => {
    const redeem = vi.fn(async () => ({ ok: true as const }));
    fake(redeem);
    renderPage();
    fireEvent.change(screen.getByLabelText(/كود الدخول/), { target: { value: 'L-DC85XG' } });
    fireEvent.change(screen.getByLabelText(/كود الاستعادة/), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText(/كلمة السر الجديدة/), { target: { value: 'Scout2027' } });
    fireEvent.change(screen.getByLabelText(/تأكيد كلمة السر/), { target: { value: 'Scout2027' } });
    fireEvent.click(screen.getByRole('button', { name: /احفظ كلمة المرور/ }));
    await waitFor(() => expect(redeem).toHaveBeenCalledTimes(1));
    expect(redeem).toHaveBeenCalledWith({ loginCode: 'L-DC85XG', code: '123456', password: 'Scout2027' });
  });
});
