import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Members } from '../../src/app/pages/Members';
import { setMembersRepository, type MembersRepository, type MembersResult } from '../../src/core/members';

const renderPage = () =>
  render(
    <MemoryRouter>
      <Members />
    </MemoryRouter>,
  );

const repository = (result: MembersResult): MembersRepository => ({ isConfigured: true, search: async () => result });

const member = {
  memberId: 'm-1',
  scoutCode: 'AS-0001',
  nameAr: 'أحمد علي',
  nameEn: 'Ahmed Ali',
  gender: 'male' as const,
  birthDate: '2015-05-01',
  status: 'active' as const,
  stageCode: 'ashbal',
  stageNameAr: 'الأشبال',
  stageNameEn: 'Scouts',
  unitCode: 'A-AS-1',
  unitNameAr: 'أشبال أ ١',
  unitNameEn: 'Scouts A1',
  synthetic: true,
};

afterEach(() => setMembersRepository(null));

describe('members registry screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says the backend is not connected and shows no names', async () => {
    setMembersRepository(repository({ ok: false, reason: 'not_configured', messageKey: 'members.states.notConfigured' }));
    renderPage();
    expect(await screen.findByText('الخادم غير موصول')).toBeInTheDocument();
    expect(screen.queryByTestId('members-count')).toBeNull();
  });

  it('asks for a session instead of reading the registry publicly', async () => {
    setMembersRepository(repository({ ok: false, reason: 'no_session', messageKey: 'members.states.noSession' }));
    renderPage();
    expect(await screen.findByText('يلزم تسجيل الدخول')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'الذهاب إلى تسجيل الدخول' })).toHaveAttribute('href', '/login');
  });

  it('shows an empty state without inventing a member', async () => {
    setMembersRepository(repository({ ok: true, page: { rows: [], total: 0 } }));
    renderPage();
    expect(await screen.findByText('لا يوجد أعضاء بعد')).toBeInTheDocument();
  });

  it('renders real rows with their count and the example label', async () => {
    setMembersRepository(repository({ ok: true, page: { rows: [member], total: 1 } }));
    renderPage();
    expect(await screen.findByText('أحمد علي')).toBeInTheDocument();
    expect(screen.getByText('AS-0001')).toBeInTheDocument();
    // When every row fits on the page the count is the registry total; "showing 1 of 1" next to
    // "1 member in the registry" said the same thing twice.
    expect(screen.getByTestId('members-count')).toHaveTextContent(/1\s*عضوًا في السجل/);
    expect(screen.getByText('تجريبي')).toBeInTheDocument();
    // "نشط" appears twice by design: once as a filter chip and once as the row's status.
    expect(screen.getAllByText('نشط').length).toBe(2);
  });
});
