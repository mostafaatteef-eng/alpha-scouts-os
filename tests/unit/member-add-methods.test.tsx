import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberAdd } from '../../src/app/pages/MemberAdd';

/**
 * The administration portal's «إضافة» has four methods, and only one of them writes a member row.
 *
 * «عضو» is the admission form — a member comes from an approved admission, so the office records an application.
 * «قائد» is the one direct creation left: an account and a post in one step. The tab bar has to offer both and the
 * address has to open the one it names, because a tab that changes the query string and nothing else is the defect this
 * file exists to prevent.
 */
describe('the add methods in the administration portal', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  const at = (url: string) =>
    render(
      <MemoryRouter initialEntries={[url]}>
        <MemberAdd />
      </MemoryRouter>,
    );

  it('offers the admission and the leader beside the import and the bulk entry', async () => {
    at('/admin/members/add');
    expect(await screen.findByRole('link', { name: 'عضو — تقديم التحاق' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'قائد' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'استيراد ملف' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'إدخال جماعي' })).toBeInTheDocument();
  });

  it('says which of the two creates a person directly and which goes through an admission', async () => {
    at('/admin/members/add?method=direct');
    expect(await screen.findByText(/حساب دخول ومنصب في خطوة واحدة/)).toBeInTheDocument();
    expect(screen.getByText(/طلب التحاق بيعتمده المالك/)).toBeInTheDocument();
  });
});
