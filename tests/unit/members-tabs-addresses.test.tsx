import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MembersTabs } from '../../src/app/pages/MembersTabs';

/**
 * «إضافة أعضاء» is one tab over two different addresses, because the two portals add a person in different places: the
 * administration portal has the three methods, the leader portal has the form.
 *
 * The leader's address used to be built from the administrator's template, so the tab pointed at
 * `/leader/members/add` — an address no route answers. The tab was drawn and the screen behind it was the not-found
 * page, which a green build cannot see: both sides compile. These two tests pin the address each portal opens.
 */
describe('the add tab in both portals', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  const hrefOfAddTab = (at: string) => {
    render(
      <MemoryRouter initialEntries={[at]}>
        <MembersTabs />
      </MemoryRouter>,
    );
    return screen.getByRole('link', { name: 'إضافة أعضاء' }).getAttribute('href');
  };

  it('opens the three methods in the administration portal', () => {
    expect(hrefOfAddTab('/admin/members')).toBe('/admin/members/add');
  });

  it('opens the leader\'s own form in the leader portal, not an address no route answers', () => {
    expect(hrefOfAddTab('/leader/members')).toBe('/leader/members/new');
  });
});
