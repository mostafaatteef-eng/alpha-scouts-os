import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberAdd } from '../../src/app/pages/MemberAdd';

/**
 * The administration portal's «إضافة» has four methods, and the fourth is the administrator's own door.
 *
 * The admissions counter stays for applicants from outside; a direct add is a person the office is entering now, a
 * scout or a leader with his post. The tab bar has to offer it and the address has to open it, because a tab that
 * changes the query string and nothing else is the defect this file exists to prevent.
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

  it('offers the direct add beside the three existing methods', async () => {
    at('/admin/members/add');
    expect(await screen.findByRole('link', { name: 'إضافة مباشرة' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'فردي' })).toBeInTheDocument();
  });

  it('says out loud that a direct add has no application behind it', async () => {
    at('/admin/members/add?method=direct');
    expect(await screen.findByText(/من غير طلب التحاق/)).toBeInTheDocument();
  });
});
