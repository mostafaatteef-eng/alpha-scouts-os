import type { ReactElement } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Library } from '../../src/app/pages/Library';
import { LibraryLoan } from '../../src/app/pages/LibraryLoan';
import { LibraryReturns } from '../../src/app/pages/LibraryReturns';
import { LibraryOverdue } from '../../src/app/pages/LibraryOverdue';
import { createLibraryFixture } from '../../src/app/pages/libraryFixture';
import { refusalFrom, setLibraryRepository } from '../../src/core/library';

/**
 * The library's screens, and the three things that matter most about them:
 *  * a refusal is translated from the server's code and carries the server's numbers — «الصنف TL-010 بره المكتبة» is
 *    the shelf's own code, not the screen's;
 *  * "late" is the server's answer. The fixture marks one loan four days late and the screen prints four, without
 *    comparing any date itself;
 *  * the returns desk will not record a condition nobody chose.
 */
const at = (element: ReactElement, path = '/admin/library') =>
  render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);

describe('a refusal arrives as a code and its parameters', () => {
  it('reads the code from the message and the parameters from the detail', () => {
    const refusal = refusalFrom('item_on_loan', '{"code":"TL-010"}');
    expect(refusal.code).toBe('item_on_loan');
    expect(refusal.params.code).toBe('TL-010');
  });

  it('keeps the code when the detail is not JSON, and invents no parameters', () => {
    const refusal = refusalFrom('loan_not_found', 'not json');
    expect(refusal.code).toBe('loan_not_found');
    expect(refusal.params).toEqual({});
  });
});

describe('the shelf', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws the items with the state the server computed', async () => {
    setLibraryRepository(createLibraryFixture());
    at(<Library />);
    expect(await screen.findByText('كتاب الكشافة')).toBeInTheDocument();
    // The copy that is out shows who has it; the one on the shelf does not.
    expect(screen.getByText('نور حسن')).toBeInTheDocument();
    expect(screen.getAllByText('متاح').length).toBeGreaterThan(0);
  });

  it('shows how late the late copy is, in the server\'s number', async () => {
    setLibraryRepository(createLibraryFixture());
    at(<Library />);
    expect(await screen.findByText(/متأخر 4 أيام/)).toBeInTheDocument();
  });

  it('adds an item through the form and shows it in the list', async () => {
    setLibraryRepository(createLibraryFixture());
    at(<Library />);
    await userEvent.click(await screen.findByRole('button', { name: /صنف جديد/ }));
    await userEvent.type(screen.getByLabelText('الكود'), 'BK-099');
    await userEvent.type(screen.getByLabelText('الاسم بالعربي'), 'أطلس الخرائط');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الصنف' }));
    expect(await screen.findByText('أطلس الخرائط')).toBeInTheDocument();
  });

  it('shows a refusal in the reader\'s words, with the code the shelf sent', async () => {
    const fixture = createLibraryFixture();
    setLibraryRepository({
      ...fixture,
      // The server refuses a second open loan on the same copy; the screen must say so, not "an error happened".
      async createLoan() {
        return { ok: false, reason: 'invalid', refusal: { code: 'item_on_loan', params: { code: 'TL-010' } } };
      },
    });
    at(<LibraryLoan />, '/admin/library/lend?item=i4');
    await userEvent.click(await screen.findByRole('button', { name: /نور حسن/ }));
    await userEvent.click(screen.getByRole('button', { name: /إعارة/ }));
    expect(await screen.findByText('الصنف TL-010 بره المكتبة دلوقتي.')).toBeInTheDocument();
  });
});

describe('the lending desk', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('offers only what is on the shelf, and lends it', async () => {
    setLibraryRepository(createLibraryFixture());
    at(<LibraryLoan />, '/admin/library/lend');
    // The copy that is out is not in the picker at all: the list is the server's answer, not a filter here.
    await waitFor(() => expect(screen.getByRole('listbox', { name: 'الصنف' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /BK-001/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /BK-014/ }));
    await userEvent.click(screen.getByRole('button', { name: /نور حسن/ }));
    await userEvent.click(screen.getByRole('button', { name: /إعارة/ }));
    expect(await screen.findByText(/اتعار BK-014/)).toBeInTheDocument();
  });
});

describe('the returns desk', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('will not record a return without a condition', async () => {
    setLibraryRepository(createLibraryFixture());
    at(<LibraryReturns />, '/admin/library/returns');
    const buttons = await screen.findAllByRole('button', { name: /استلم/ });
    await userEvent.click(buttons[0]);
    expect(await screen.findByText('اختار حالة الصنف لما رجع.')).toBeInTheDocument();
  });

  it('records the condition and says how late it was', async () => {
    setLibraryRepository(createLibraryFixture());
    at(<LibraryReturns />, '/admin/library/returns');
    const selects = await screen.findAllByRole('combobox');
    // The late copy is the second open loan in the fixture (TL-010, four days late).
    await userEvent.selectOptions(selects[1], 'good');
    const buttons = screen.getAllByRole('button', { name: /استلم/ });
    await userEvent.click(buttons[1]);
    expect(await screen.findByText(/TL-010.*4 يوم/)).toBeInTheDocument();
  });
});

describe('the overdue list', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('holds what is still out and past its day, and nothing else', async () => {
    setLibraryRepository(createLibraryFixture());
    at(<LibraryOverdue />, '/admin/library/overdue');
    expect(await screen.findByText('خيمة ميدانية')).toBeInTheDocument();
    expect(screen.queryByText('كتاب الكشافة')).toBeNull();
    expect(screen.getByText(/متأخر 4 أيام/)).toBeInTheDocument();
  });

  it('says so plainly when nothing is late', async () => {
    const fixture = createLibraryFixture();
    setLibraryRepository({
      ...fixture,
      async loans() {
        return { ok: true, data: [] };
      },
    });
    at(<LibraryOverdue />, '/admin/library/overdue');
    expect(await screen.findByText('مفيش متأخرات.')).toBeInTheDocument();
  });
});
