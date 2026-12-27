import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberImport } from '../../src/app/pages/MemberImport';
import { applyMode, parseCsv, setImportRepository, toRows, type ImportRepository } from '../../src/core/import';

/**
 * Reading the sheet, and the order the screen enforces: read, look, then write.
 *
 * The file is parsed in the browser and the rows travel as JSON; nothing is written before the button. The two
 * answers a person can give about the file — working members, or applicant names — change the status of every row
 * that does not carry one, so the choice is on the screen rather than in a default.
 */
describe('reading a member file', () => {
  it('keeps a quoted comma inside one field', () => {
    const grid = parseCsv('a,b\n"علي, حسن",12\n"قال ""أهلاً""",13\n');
    expect(grid[1]).toEqual(['علي, حسن', '12']);
    expect(grid[2]).toEqual(['قال "أهلاً"', '13']);
  });

  it('ignores a byte-order mark and Windows line endings', () => {
    const grid = parseCsv('\uFEFFfirst_name_ar,last_name_ar\r\nأحمد,علي\r\n');
    expect(grid[0]).toEqual(['first_name_ar', 'last_name_ar']);
    expect(grid[1]).toEqual(['أحمد', 'علي']);
  });

  it('reads the Arabic column names a person types, and reports the required ones that are missing', () => {
    const read = toRows([
      ['الاسم الأول', 'اسم العائلة', 'الجنس', 'تاريخ الميلاد', 'المرحلة', 'القطاع', 'الفرقة', 'تليفون'],
      ['أحمد', 'علي', 'ذكر', '2015-04-01', 'ashbal', 'boys', 'A-1', '01001234567'],
    ]);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.rows[0].first_name_ar).toBe('أحمد');
    expect(read.file.rows[0].guardian_phone).toBe('01001234567');
    expect(read.file.missing).toEqual([]);
  });

  it('names the required columns a file is missing instead of importing half of it', () => {
    const read = toRows([['first_name_ar', 'last_name_ar'], ['أحمد', 'علي']]);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.missing).toContain('birth_date');
    expect(read.file.missing).toContain('unit_code');
  });

  it('applies the chosen answer only to rows that do not carry a status', () => {
    const rows = [{ first_name_ar: 'أ' }, { first_name_ar: 'ب', status: 'applicant' }];
    expect(applyMode(rows, 'active')).toEqual([
      { first_name_ar: 'أ', status: 'active' },
      { first_name_ar: 'ب', status: 'applicant' },
    ]);
  });
});

const preview = {
  rows: 24,
  valid: 22,
  invalid: 2,
  errors: [
    { row: 4, problems: ['unit_code غير موجود في القسم: B-9'] },
    { row: 7, problems: ['stage_code غير موجود: ashbal2'] },
  ],
  clean: [],
  statusCounts: { active: 22, applicant: 0, suspended: 0, alumni: 0, withdrawn: 0 },
  capacity: {},
};

function fake(overrides: Partial<ImportRepository> = {}): ImportRepository {
  return {
    isConfigured: true,
    preview: async () => ({ ok: true, data: preview }),
    commit: async () => ({ ok: true, data: { importId: 'imp-1', inserted: 22, guardians: 18 } }),
    batches: async () => ({ ok: true, data: [] }),
    undo: async () => ({ ok: true, data: { removedMembers: 22, removedGuardians: 18 } }),
    ...overrides,
  };
}

const open = () =>
  render(
    <MemoryRouter>
      <MemberImport />
    </MemoryRouter>,
  );

const chooseFile = async (name = 'roster.csv') => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const csv = 'first_name_ar,last_name_ar,gender,birth_date,stage_code,section_code,unit_code\nأحمد,علي,ذكر,2015-04-01,ashbal,boys,A-1\n';
  const file = new File([csv], name, { type: 'text/csv' });
  await userEvent.upload(input, file);
};

afterEach(() => setImportRepository(null));

describe('the import screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('asks what the file is about before it reads anything, and starts on working members', () => {
    setImportRepository(fake());
    open();
    expect(screen.getByRole('radio', { name: /أعضاء شغّالين/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /أسماء تقديم/ })).not.toBeChecked();
  });

  it('shows what would happen and refuses to write while a row is refused', async () => {
    const commit = vi.fn();
    setImportRepository(fake({ commit }));
    open();
    await chooseFile();
    expect(await screen.findByText('صفين هيترفضوا')).toBeInTheDocument();
    expect(screen.getByText('صف 4')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'استورد' });
    expect(save).toBeDisabled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('writes the file when every row is valid, and shows the batch id the undo needs', async () => {
    setImportRepository(fake({ preview: async () => ({ ok: true, data: { ...preview, invalid: 0, errors: [] } }) }));
    open();
    await chooseFile();
    expect(await screen.findByText('كل الصفوف سليمة. مفيش أي كتابة لسه.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'استورد' }));
    expect(await screen.findByText('الاستيراد خلص')).toBeInTheDocument();
    expect(screen.getByText(/معرّف الدفعة: imp-1/)).toBeInTheDocument();
  });

  it('sends the answer the person chose, so the file lands in the right record', async () => {
    const previewFn = vi.fn(async () => ({ ok: true as const, data: { ...preview, invalid: 0, errors: [] } }));
    setImportRepository(fake({ preview: previewFn }));
    open();
    await userEvent.click(screen.getByRole('radio', { name: /أسماء تقديم/ }));
    await chooseFile();
    await waitFor(() => expect(previewFn).toHaveBeenCalled());
    const [, mode] = previewFn.mock.calls[0] as unknown as [unknown, string];
    expect(mode).toBe('applicant');
  });

  it('offers the undo of a batch, and says when it refuses', async () => {
    setImportRepository(
      fake({
        batches: async () => ({
          ok: true,
          data: [{ importId: 'imp-9', filename: 'x.csv', rowCount: 3, insertedCount: 3, status: 'committed', createdAt: '2026-12-27T03:00:00Z' }],
        }),
        undo: async () => ({ ok: false, reason: 'invalid', messageKey: 'import.errors.invalid' }),
      }),
    );
    open();
    const button = await screen.findByRole('button', { name: /تراجع/ });
    await userEvent.click(button);
    expect(await screen.findByText('السيرفر رفض الملف. بص على الصفوف المرفوضة.')).toBeInTheDocument();
  });

  it('refuses a file whose header is missing a required column, and reads nothing', async () => {
    const previewFn = vi.fn();
    setImportRepository(fake({ preview: previewFn }));
    open();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, new File(['first_name_ar\nأحمد\n'], 'thin.csv', { type: 'text/csv' }));
    expect(await screen.findByText(/الملف ناقصه أعمدة إجبارية/)).toBeInTheDocument();
    expect(previewFn).not.toHaveBeenCalled();
  });
});
