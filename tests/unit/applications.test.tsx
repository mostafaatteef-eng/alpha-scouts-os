import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Applications } from '../../src/app/pages/Applications';
import {
  setEnrollmentRepository,
  type ApplicationRow,
  type EnrollmentRepository,
} from '../../src/core/enrollment';
import { setOrgRepository } from '../../src/core/org';

const row: ApplicationRow = {
  applicationId: 'app-1',
  reference: 'APP-2026-0001',
  nameAr: 'يوسف حسن',
  gender: 'male',
  birthDate: '2016-04-04',
  stageNameAr: 'الأشبال',
  unitNameAr: 'أشبال أ ١',
  guardianName: 'حسن محمود',
  guardianPhone: '+201000000009',
  status: 'submitted',
  submittedAt: '2026-12-26T10:00:00Z',
  synthetic: false,
  decision: null,
  decidedAt: null,
  decidedByName: null,
  decisionReason: null,
};

function repository(overrides: Partial<EnrollmentRepository> & { list: EnrollmentRepository['list'] }): EnrollmentRepository {
  return {
    isConfigured: true,
    decide: async () => ({ ok: true, memberId: 'm-1', membershipNumber: 'AS-0007' }),
    submit: async () => ({ ok: true, reference: 'APP-2026-0009' }),
    ...overrides,
  };
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <Applications />
    </MemoryRouter>,
  );

afterEach(() => {
  setEnrollmentRepository(null);
  setOrgRepository(null);
});

describe('applications screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says the backend is not connected', async () => {
    setOrgRepository({ isConfigured: true, load: async () => ({ ok: true, snapshot: { organization: null, rows: [], positions: [] } }) });
    setEnrollmentRepository(
      repository({ list: async () => ({ ok: false, reason: 'not_configured', messageKey: 'applications.states.notConfigured' }) }),
    );
    renderPage();
    expect(await screen.findByText('الخادم غير موصول')).toBeInTheDocument();
  });

  it('asks for a session before showing any applicant', async () => {
    setOrgRepository({ isConfigured: true, load: async () => ({ ok: true, snapshot: { organization: null, rows: [], positions: [] } }) });
    setEnrollmentRepository(
      repository({ list: async () => ({ ok: false, reason: 'no_session', messageKey: 'applications.states.noSession' }) }),
    );
    renderPage();
    expect(await screen.findByText('يلزم تسجيل الدخول')).toBeInTheDocument();
  });

  it('shows an empty state and the counter form', async () => {
    setOrgRepository({ isConfigured: true, load: async () => ({ ok: true, snapshot: { organization: null, rows: [], positions: [] } }) });
    setEnrollmentRepository(repository({ list: async () => ({ ok: true, rows: [] }) }));
    renderPage();
    expect(await screen.findByText('لا توجد طلبات')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'تسجيل طلب جديد' })).toBeInTheDocument();
    expect(screen.getByText('تسجيل مباشر من الموظفين')).toBeInTheDocument();
  });

  it('refuses a decision without a reason and reports it', async () => {
    setOrgRepository({ isConfigured: true, load: async () => ({ ok: true, snapshot: { organization: null, rows: [], positions: [] } }) });
    const decide = vi.fn(async () => ({
      ok: false as const,
      reason: 'missing_reason' as const,
      messageKey: 'applications.errors.reasonRequired',
    }));
    setEnrollmentRepository(repository({ list: async () => ({ ok: true, rows: [row] }), decide }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'قبول' }));
    expect(await screen.findByTestId('applications-notice')).toHaveTextContent('اكتب سبب القرار');
  });

  it('records a decision with its reason and reports the issued number', async () => {
    setOrgRepository({ isConfigured: true, load: async () => ({ ok: true, snapshot: { organization: null, rows: [], positions: [] } }) });
    const decide = vi.fn(async () => ({ ok: true as const, memberId: 'm-1', membershipNumber: 'AS-0007' }));
    setEnrollmentRepository(repository({ list: async () => ({ ok: true, rows: [row] }), decide }));
    renderPage();
    await userEvent.type(await screen.findByLabelText('سبب القرار (إجباري)'), 'الملف مكتمل');
    await userEvent.click(screen.getByRole('button', { name: 'قبول' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('app-1', 'approved', 'الملف مكتمل'));
    expect(await screen.findByTestId('applications-notice')).toHaveTextContent('AS-0007');
  });
});
