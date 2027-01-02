import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { normalisePlanDate, planTemplateCsv, setPlansRepository, toPlan } from '../../src/core/plans';
import { parseCsv } from '../../src/core/import';
import { plansFixture } from '../../src/app/preview/meetingsFixtures';
import { LeaderPlans } from '../../src/app/pages/LeaderPlans';

/**
 * The leader's plan: the sheet is read in the browser, every line that cannot become a row is named, and the upload
 * replaces the plan the unit already has.
 *
 * The reader is tested on its own as well as through the screen, because the defects that matter here are in the
 * reading: an Arabic header, a day-first date, a kind word the product does not plan.
 */
describe('reading a plan sheet', () => {
  it('reads the Arabic headers and the three kinds', () => {
    const result = toPlan([
      ['النوع', 'العنوان', 'التاريخ', 'ينتهي', 'المكان', 'ملاحظات'],
      ['اجتماع', 'اجتماع ديسمبر', '2026-12-17', '', 'مقر المجموعة', ''],
      ['نشاط', 'زيارة دار المسنين', '24/12/2026', '', '', 'بالتنسيق'],
      ['معسكر', 'معسكر الشتاء', '2027-01-21', '2027-01-24', 'مركز التدريب', ''],
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.rows).toEqual([
      { kind: 'meeting', titleAr: 'اجتماع ديسمبر', scheduledOn: '2026-12-17', endsOn: null, place: 'مقر المجموعة', notes: null },
      { kind: 'activity', titleAr: 'زيارة دار المسنين', scheduledOn: '2026-12-24', endsOn: null, place: null, notes: 'بالتنسيق' },
      { kind: 'camp', titleAr: 'معسكر الشتاء', scheduledOn: '2027-01-21', endsOn: '2027-01-24', place: 'مركز التدريب', notes: null },
    ]);
    expect(result.plan.problems).toEqual([]);
  });

  it('names the line and the reason for every row it cannot read, and skips the blank ones', () => {
    const result = toPlan([
      ['kind', 'title', 'date'],
      ['meeting', 'اجتماع', '2026-12-17'],
      ['trip', 'رحلة', '2026-12-20'],
      ['activity', '', '2026-12-21'],
      ['camp', 'معسكر', 'not a date'],
      ['', '', ''],
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.rows).toHaveLength(1);
    expect(result.plan.problems).toEqual([
      { line: 3, reason: 'kind' },
      { line: 4, reason: 'title' },
      { line: 5, reason: 'date' },
    ]);
    expect(result.plan.blank).toBe(1);
  });

  it('reads a date day-first, which is how an Egyptian sheet is typed', () => {
    expect(normalisePlanDate('17/12/2026')).toBe('2026-12-17');
    expect(normalisePlanDate('2026-12-17')).toBe('2026-12-17');
    // A day-first date whose first number cannot be a month is not refused as an invalid month.
    expect(normalisePlanDate('31/02/2026')).toBeNull();
  });

  it('refuses a file with no header row', () => {
    expect(toPlan([])).toEqual({ ok: false, reason: 'empty', messageKey: 'plans.errors.empty' });
    expect(toPlan([['', '']])).toEqual({ ok: false, reason: 'empty', messageKey: 'plans.errors.empty' });
    // A grid with rows but no header is a different refusal: the file has something in it, it just cannot be read.
    expect(toPlan([['x', 'y'], ['a', 'b']])).toEqual({ ok: false, reason: 'no_header', messageKey: 'plans.errors.noHeader' });
  });
});

const screenAt = () =>
  render(
    <MemoryRouter initialEntries={['/leader/plans']}>
      <Routes>
        <Route path="/leader/plans" element={<LeaderPlans />} />
      </Routes>
    </MemoryRouter>,
  );

describe('the plan screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });
  beforeEach(() => {
    setPlansRepository(plansFixture());
  });

  it('shows the plan in force, with the person who uploaded it', async () => {
    screenAt();
    expect(await screen.findByText('معسكر الشتاء')).toBeInTheDocument();
    expect(screen.getByText('زيارة دار المسنين')).toBeInTheDocument();
    expect(screen.getByText(/رفعها أ\. سامي عبد الله/)).toBeInTheDocument();
  });

  it('reads a chosen file, says what it holds, and saves it over the stored plan', async () => {
    const { container } = screenAt();
    await screen.findByText('معسكر الشتاء');
    const csv = 'النوع,العنوان,التاريخ,المكان\nاجتماع,اجتماع يناير,2027-01-07,مقر المجموعة\nنشاط,يوم المرشد,2027-01-14,\n';
    const file = new File([csv], 'plan.csv', { type: 'text/csv' });
    const input = container.querySelector('.pl-file__input') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText('اجتماع يناير')).toBeInTheDocument();
    // Two rows read, one of each kind: the counts are the file's own, not a total that hides a line.
    // The counter goes through the plural function: one meeting is «اجتماع واحد», not «1 اجتماع».
    expect(screen.getByText('اجتماع واحد')).toBeInTheDocument();
    expect(screen.getByText('نشاط واحد')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'احفظ الخطة' }));
    expect(await screen.findByText(/الخطة محفوظة/)).toBeInTheDocument();
    // The stored plan is now the uploaded one: the previous rows are replaced, not added to.
    expect(await screen.findByText('السطور: سطران')).toBeInTheDocument();
    expect(screen.queryByText('معسكر الشتاء')).not.toBeInTheDocument();
  });

  it('says which line will not be uploaded before anything is saved', async () => {
    const { container } = screenAt();
    await screen.findByText('معسكر الشتاء');
    const csv = 'kind,title,date\nmeeting,اجتماع,2027-01-07\ntrip,رحلة,2027-01-09\n';
    const file = new File([csv], 'plan.csv', { type: 'text/csv' });
    fireEvent.change(container.querySelector('.pl-file__input') as HTMLInputElement, { target: { files: [file] } });
    expect(await screen.findByText('سطر 3: النوع مش مفهوم')).toBeInTheDocument();
  });

  it('hands the template out from the screen, and the bytes it hands out are a file the reader takes', async () => {
    // The download is caught at the blob the page builds, so the assertion is on the file a leader receives rather than
    // on the button having been pressed.
    const handed: Blob[] = [];
    const createObjectURL = URL.createObjectURL;
    const revokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = ((blob: Blob) => {
      handed.push(blob);
      return 'blob:template';
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
    try {
      screenAt();
      await screen.findByText('معسكر الشتاء');
      await userEvent.click(screen.getByRole('button', { name: 'حمّل النموذج' }));
    } finally {
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;
    }

    expect(handed).toHaveLength(1);
    const read = toPlan(parseCsv(await handed[0].text()));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.plan.problems).toEqual([]);
    expect(read.plan.rows).toHaveLength(1);
  });
});

/**
 * The template the screen hands out.
 *
 * A template that is merely well-formed is not the deliverable: the file has to come back through the reader the
 * upload uses, example line and all, and it has to take the line a leader appends under it. Both are read here through
 * `toPlan(parseCsv(...))`, the same pair the upload path runs.
 */
describe('the plan template', () => {
  it('carries the reader\'s six columns in the reader\'s own order', () => {
    const rows = parseCsv(planTemplateCsv());
    expect(rows[0]).toEqual(['النوع', 'العنوان', 'التاريخ', 'ينتهي', 'المكان', 'ملاحظات']);
    expect(rows).toHaveLength(2);
  });

  it('is a file Excel on Windows opens: a byte-order mark, CRLF, and every field quoted', () => {
    const file = planTemplateCsv();
    expect(file.startsWith('\uFEFF')).toBe(true);
    expect(file).toContain('\r\n');
    const lines = file.replace('\uFEFF', '').split('\r\n').filter((line) => line !== '');
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const cells = line.split(',');
      expect(cells).toHaveLength(6);
      for (const cell of cells) expect(cell.startsWith('"') && cell.endsWith('"')).toBe(true);
    }
  });

  it('comes back through the reader as one row, with nothing to report', () => {
    const read = toPlan(parseCsv(planTemplateCsv()));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.plan.problems).toEqual([]);
    expect(read.plan.blank).toBe(0);
    expect(read.plan.rows).toEqual([
      { kind: 'meeting', titleAr: 'اجتماع شهري', scheduledOn: '2026-12-17', endsOn: null, place: 'مقر المجموعة', notes: null },
    ]);
  });

  it('takes a second row appended under the example', () => {
    const appended = planTemplateCsv() + '"نشاط","زيارة دار المسنين","2026-12-24","","","بالتنسيق"\r\n';
    const read = toPlan(parseCsv(appended));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.plan.problems).toEqual([]);
    expect(read.plan.rows.map((row) => [row.kind, row.titleAr, row.scheduledOn, row.place])).toEqual([
      ['meeting', 'اجتماع شهري', '2026-12-17', 'مقر المجموعة'],
      ['activity', 'زيارة دار المسنين', '2026-12-24', null],
    ]);
  });
});
