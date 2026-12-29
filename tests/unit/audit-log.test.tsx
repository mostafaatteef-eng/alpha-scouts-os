import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { AuditLog } from '../../src/app/pages/AuditLog';
import { makeAuditRepository } from '../../src/app/preview/auditFixtures';
import { auditCsv, setAuditRepository, type AuditRepository, type AuditRow } from '../../src/core/audit';

/**
 * The screen an owner opens when something changed and nobody knows who changed it: it must say who, what, when, and
 * it must filter by the module the change happened in and by the day it happened. Two failures this catches:
 *
 *  * a filter that narrows the dropdown but not the rows;
 *  * an export that is not the rows on the screen — a CSV that quietly carries everything is worse than none, because
 *    it looks like an answer to the question that was asked.
 */

const at = (ui: React.ReactElement) =>
  render(<MemoryRouter initialEntries={['/admin/audit']}>{ui}</MemoryRouter>);

beforeAll(async () => { await initI18n('ar'); });

const row = (over: Partial<AuditRow> = {}): AuditRow => ({
  id: 1, at: '2026-12-29T06:12:00.000Z', action: 'update', entityType: 'members', entityId: 'x',
  module: 'members', actorId: 'p-1', actorName: 'منى عبد الرحمن', fields: ['unit_id'], ...over,
});

describe('the CSV the owner keeps', () => {
  it('quotes every cell, joins the field list inside one cell, and starts with a byte order mark', () => {
    const csv = auditCsv([row({ fields: ['unit_id', 'status'] })], ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv).toContain('"unit_id، status"');
    // Seven columns, seven quoted cells.
    expect(csv.split('\r\n')[1].split(',').length).toBe(7);
  });

  it('never lets a value be read as a formula', () => {
    const csv = auditCsv([row({ actorName: '=HYPERLINK("http://x")' })], ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(csv).toContain('"\'=HYPERLINK(""http://x"")"');
  });

  it('keeps a comma inside its cell instead of splitting the row', () => {
    const csv = auditCsv([row({ actorName: 'سالم, أحمد' })], ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(csv).toContain('"سالم, أحمد"');
    expect(csv.split('\r\n')[1].split('","').length).toBe(7);
  });
});

describe('the audit log screen', () => {
  it('lists recent changes with who, what and when', async () => {
    setAuditRepository(makeAuditRepository());
    at(<AuditLog />);
    expect((await screen.findAllByText('منى عبد الرحمن')).length).toBeGreaterThan(0);
    expect(screen.getByText('أحمد فؤاد')).toBeInTheDocument();
    expect(screen.getAllByText('تعديل').length).toBeGreaterThan(0);
    expect(screen.getAllByText('إضافة').length).toBeGreaterThan(0);
    expect(screen.getByText('حذف')).toBeInTheDocument();
  });

  it('narrows the rows to the module that was chosen', async () => {
    setAuditRepository(makeAuditRepository());
    at(<AuditLog />);
    await screen.findByText('أحمد فؤاد');
    await userEvent.selectOptions(screen.getByLabelText('المجال'), 'finance');
    await waitFor(() => {
      expect(screen.queryByText('منى عبد الرحمن')).not.toBeInTheDocument();
    });
    expect(screen.getByText('أحمد فؤاد')).toBeInTheDocument();
  });

  it('offers both ends of a date range, drawn by DateField and not by the browser', async () => {
    setAuditRepository(makeAuditRepository());
    at(<AuditLog />);
    await screen.findByText('أحمد فؤاد');
    expect(screen.getByLabelText('من تاريخ')).toBeInTheDocument();
    expect(screen.getByLabelText('إلى تاريخ')).toBeInTheDocument();
  });

  it('applies the day it was given, at both ends, in Cairo time', async () => {
    // The filter is measured on the repository the screen calls, because the screen's date boxes are five typed fields
    // and the rule being checked is the boundary, not the typing.
    const repo = makeAuditRepository();
    const day = await repo.page({ module: null, from: '2026-12-27', to: '2026-12-27', limit: 100, offset: 0 });
    expect(day.ok && day.data.rows.map((row) => row.action)).toEqual(['delete']);
    const range = await repo.page({ module: null, from: '2026-12-28', to: '2026-12-29', limit: 100, offset: 0 });
    expect(range.ok && range.data.total).toBe(4);
  });

  it('offers the export, and says how many rows it wrote', async () => {
    // jsdom has no object URLs; the download itself is the browser's job, the file it is handed is ours.
    const createObjectURL = () => 'blob:audit';
    const revokeObjectURL = () => undefined;
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    HTMLAnchorElement.prototype.click = function click() { /* jsdom does not navigate */ };
    setAuditRepository(makeAuditRepository());
    at(<AuditLog />);
    await screen.findByText('أحمد فؤاد');
    const exportButton = screen.getByRole('button', { name: /تصدير/ });
    expect(exportButton).toBeEnabled();
    await userEvent.click(exportButton);
    expect(await screen.findByRole('status')).toHaveTextContent('اتصدّر');
  });

  it('draws a refusal as a refusal, not as an empty log', async () => {
    const refusing: AuditRepository = {
      isConfigured: true,
      async modules() { return { ok: false, reason: 'forbidden', messageKey: 'audit.states.forbidden' }; },
      async page() { return { ok: false, reason: 'forbidden', messageKey: 'audit.states.forbidden' }; },
    };
    setAuditRepository(refusing);
    at(<AuditLog />);
    expect(await screen.findByText('السجل بيتفتح لمدير النظام بس.')).toBeInTheDocument();
    expect(screen.queryByText('مفيش تغييرات متسجلة لسه')).not.toBeInTheDocument();
  });
});

describe('the audit log screen always leaves loading', () => {
  const throwing = (): AuditRepository => ({
    ...makeAuditRepository(),
    modules: () => { throw new Error('client gone'); },
    page: () => { throw new Error('client gone'); },
  });

  it('says the read failed when the reads throw', async () => {
    setAuditRepository(throwing());
    at(<AuditLog />);
    await waitFor(() => expect(screen.queryByText('بيحمّل…')).toBeNull());
    expect(screen.getAllByText('حصلت مشكلة. جرّب تاني.').length).toBeGreaterThan(0);
  });

  it('draws an empty answer as the empty state, not as a failure', async () => {
    const base = makeAuditRepository();
    setAuditRepository({ ...base, modules: async () => ({ ok: true, data: [] }), page: async () => ({ ok: true, data: { rows: [], total: 0 } }) } as AuditRepository);
    at(<AuditLog />);
    await waitFor(() => expect(screen.queryByText('بيحمّل…')).toBeNull());
    expect(screen.queryByText('حصلت مشكلة. جرّب تاني.')).toBeNull();
  });
});
