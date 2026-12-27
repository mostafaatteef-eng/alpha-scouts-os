import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberDetail } from '../../src/app/pages/MemberDetail';
import { setMemberRepository, type MemberRepository } from '../../src/core/members/form';
import { setMemberFilesRepository, type MemberFilesRepository } from '../../src/core/members/files';

const member = {
  member_id: 'member-1',
  scout_code: 'AS-0001',
  first_name_ar: 'أحمد',
  last_name_ar: 'علي',
  first_name_en: 'Ahmed',
  last_name_en: 'Ali',
  gender: 'male' as const,
  birth_date: '2015-05-01',
  stage_id: 'stage-1',
  unit_id: 'unit-1',
  status: 'active',
  joined_on: '2025-09-01',
  school: 'مدرسة ألفا',
  notes: '',
  guardian_name: 'محمد علي',
  guardian_phone: '+201000000000',
  guardian_email: 'parent@example.com',
  guardian_relation: 'father',
};

const renderPage = () => render(
  <MemoryRouter initialEntries={['/admin/members/member-1']}>
    <Routes>
      <Route path="/admin/members/:memberId" element={<MemberDetail />} />
    </Routes>
  </MemoryRouter>,
);

afterEach(() => {
  setMemberRepository(null as unknown as MemberRepository);
  setMemberFilesRepository(null);
});

describe('digital member profile', () => {
  beforeAll(async () => { await initI18n('ar'); });

  it('shows scoped member details, guardian information and document tab', async () => {
    setMemberRepository({
      isConfigured: true,
      async read() {
        return {
          ok: true,
          data: {
            member,
            structure: {
              stages: [{ id: 'stage-1', code: 'ashbal', name_ar: 'الأشبال', gender: 'male' }],
              units: [{ id: 'unit-1', code: 'A1', name_ar: 'فرقة الأشبال أ', stage_id: 'stage-1', section_name_ar: 'بنين', capacity: 24, active_members: 12 }],
            },
            can: { create: false, update: true },
          },
        };
      },
      async save() { return { ok: false as const, problem: { code: 'forbidden', params: {} } }; },
    } as MemberRepository);
    setMemberFilesRepository({
      isConfigured: true,
      async list() { return { ok: true as const, documents: [] }; },
      async upload() { return { ok: false as const, reason: 'invalid_file' as const }; },
      async signedUrl() { return null; },
    } as MemberFilesRepository);

    renderPage();

    expect(await screen.findByRole('heading', { name: 'ملف العضو' })).toBeInTheDocument();
    expect(screen.getByText('أحمد علي')).toBeInTheDocument();
    expect(screen.getByText('محمد علي')).toBeInTheDocument();
    expect(screen.getByText('AS-0001')).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'المستندات' }));
    expect(await screen.findByText('لا توجد مستندات مسجلة لهذا العضو.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'رفع المستند' })).toBeInTheDocument();
  });
});
