import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ReportsAttendance, ReportsFees } from '../../src/app/pages/Reports';
import { ReportsArea } from '../../src/app/pages/ReportsArea';
import { Route, Routes } from 'react-router-dom';
import { FIXTURE_PAYLOADS, makeReportsRepository } from '../../src/app/preview/reportFixtures';
import { setReportsRepository } from '../../src/core/reports';
import { formatValue } from '../../src/core/reports/export';

/**
 * The reports, and the three things they must not do: print a zero where the server said «not known», let a report
 * read a number the server did not send, or draw a total the report does not own.
 */

const at = (ui: React.ReactElement, path = '/admin/reports') =>
  render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

/**
 * The Arabic counter, written out once so the tests ask for the same forms the locales carry: one, two, 3–10 plural,
 * 11–99 singular accusative, 100 and above singular.
 */
export const arabicDays = (count: number): string => {
  if (count === 1) return 'يوم واحد';
  if (count === 2) return 'يومان';
  if (count >= 3 && count <= 10) return `${count} أيام`;
  if (count >= 11 && count <= 99) return `${count} يومًا`;
  return `${count} يوم`;
};

const translator = (key: string, options?: Record<string, unknown>) => {
  const count = Number(options?.count ?? 0);
  if (key === 'reports.days') return arabicDays(count);
  const table: Record<string, string> = { 'reports.unknown': 'مش معروف', 'reports.percent': '{{value}}%' };
  const template = table[key] ?? key;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''));
};

beforeAll(async () => { await initI18n('ar'); });

describe('a value with nothing behind it', () => {
  it('is «not known» in both languages, never a zero', () => {
    expect(formatValue(null, 'count', { t: translator, locale: 'ar' })).toBe('مش معروف');
    expect(formatValue(null, 'money', { t: translator, locale: 'ar' })).toBe('مش معروف');
    expect(formatValue(null, 'percent', { t: translator, locale: 'ar' })).toBe('مش معروف');
    expect(formatValue(null, 'days', { t: translator, locale: 'ar' })).toBe('مش معروف');
  });

  it('formats money from piastres and a rate as a percentage', () => {
    expect(formatValue(12345, 'money', { t: translator, locale: 'ar' })).toContain('123.45');
    expect(formatValue(70, 'percent', { t: translator, locale: 'ar' })).toBe('70%');
    expect(formatValue(3, 'days', { t: translator, locale: 'ar' })).toBe('3 أيام');
    expect(formatValue(7, 'days', { t: translator, locale: 'ar' })).toBe('7 أيام');
    expect(formatValue(11, 'days', { t: translator, locale: 'ar' })).toBe('11 يومًا');
    expect(formatValue(87, 'days', { t: translator, locale: 'ar' })).toBe('87 يومًا');
    expect(formatValue(100, 'days', { t: translator, locale: 'ar' })).toBe('100 يوم');
    expect(formatValue(1, 'days', { t: translator, locale: 'ar' })).toBe('يوم واحد');
    expect(formatValue(2, 'days', { t: translator, locale: 'ar' })).toBe('يومان');
    expect(formatValue(0, 'days', { t: translator, locale: 'ar' })).toBe('—');
  });

  it('translates the machine words the server sends, and never shows them raw', () => {
    const context = { t: (key: string) => ({ 'reports.loanState.out': 'معار', 'reports.eventKind.badge': 'شارة' }[key] ?? 'مش معروف'), locale: 'ar' as const };
    expect(formatValue('out', 'loanState', context)).toBe('معار');
    expect(formatValue('badge', 'eventKind', context)).toBe('شارة');
    expect(formatValue('something_new', 'eventKind', context)).toBe('مش معروف');
  });
});

describe('the attendance report', () => {
  it('shows the totals the server sent, and the rows beside them', async () => {
    setReportsRepository(makeReportsRepository());
    const { container } = at(<ReportsAttendance />);
    const page = within(container);
    await page.findByText('سالم أحمد');
    expect(page.getByText('AS-2026-0142')).toBeInTheDocument();
    // The printed copy lives beside the screen (a portal on the body) and is not part of this reading.
    expect(page.getAllByRole('table').length).toBe(2);
  });

  it('prints «not known» for a member with no meeting behind them, not 0%', async () => {
    setReportsRepository(makeReportsRepository());
    const { container } = at(<ReportsAttendance />);
    const page = within(container);
    await page.findByText('مريم عادل');
    const table = page.getAllByRole('table').at(-1) as HTMLElement;
    const row = within(table).getByText('مريم عادل').closest('tr') as HTMLElement;
    expect(within(row).getAllByText('مش معروف').length).toBeGreaterThan(0);
    expect(within(row).queryByText('0%')).toBeNull();
  });

  it('offers the period the server answered with, so the screen and the read agree', async () => {
    setReportsRepository(makeReportsRepository());
    const { container } = at(<ReportsAttendance />);
    const page = within(container);
    await page.findByText('سالم أحمد');
    // The dates the screen offers are the period the server actually read, printed in the Cairo locale.
    expect(container.querySelectorAll('.df-box, input').length).toBeGreaterThan(0);
    expect(page.getAllByText(/سبتمبر|2026/).length).toBeGreaterThan(0);
  });
});

describe('the fees report', () => {
  it('shows the year it read, so a figure can never be attributed to the wrong year', async () => {
    setReportsRepository(makeReportsRepository());
    const { container } = at(<ReportsFees />, '/admin/reports/fees');
    expect(await within(container).findByText(/2026\/2027/)).toBeInTheDocument();
  });

  it('prints the outstanding balance the server computed, to the piastre', async () => {
    setReportsRepository(makeReportsRepository());
    const { container } = at(<ReportsFees />, '/admin/reports/fees');
    const page = within(container);
    await page.findByText('يوسف إبراهيم');
    expect(page.getAllByText(/900\.00/).length).toBeGreaterThan(0);
  });
});

describe('the reports area', () => {
  it('tells a person with no report area why the screen is empty, instead of showing an empty tab bar', async () => {
    setReportsRepository(makeReportsRepository({
      can: { attendance: false, fees: false, progression: false, activities: false, library: false },
    }));
    const { container } = render(
      <MemoryRouter initialEntries={['/admin/reports']}>
        <Routes>
          <Route element={<ReportsArea />}>
            <Route path="/admin/reports" element={<p>the screen behind the bar</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(await within(container).findByText('مفيش تقارير متاحة لصلاحياتك')).toBeInTheDocument();
    // And the screens behind the bar are not drawn: there is nothing to open.
    expect(within(container).queryByText('the screen behind the bar')).toBeNull();
    expect(container.querySelectorAll('.rp-tab').length).toBe(0);
  });

  it('draws only the tabs this account may open', async () => {
    setReportsRepository(makeReportsRepository({
      can: { attendance: true, fees: false, progression: false, activities: false, library: true },
    }));
    const { container } = render(
      <MemoryRouter initialEntries={['/admin/reports']}>
        <Routes>
          <Route element={<ReportsArea />}>
            <Route path="/admin/reports" element={<p>the screen behind the bar</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    const tabs = await within(container).findAllByRole('link');
    const labels = tabs.map((tab) => tab.textContent);
    expect(labels).toEqual(['الحضور', 'المكتبة']);
    expect(within(container).getByText('the screen behind the bar')).toBeInTheDocument();
  });
});

describe('a date, and the days that follow from it', () => {
  it('is written one way: day, month name, year — never a number before the month', () => {
    const text = formatValue('2026-10-01', 'date', { t: translator, locale: 'ar' }).replace(/[\u200E\u200F]/g, '').trim();
    expect(text).toMatch(/^\d{1,2} [\u0600-\u06FF]+ \d{4}$/);
    // The direction mark is part of the value: without it the two numbers are read as one Latin run and the month
    // lands in the middle of them.
    expect(formatValue('2026-10-01', 'date', { t: translator, locale: 'ar' }).startsWith('\u200F')).toBe(true);
  });

  it('gives two members with the same due day the same delay, as the database does', () => {
    // `app.fees_arrears` computes days late as today minus the oldest unpaid due day, so a fixture that shows one
    // member late and another on time for the same day would be a contradiction on the screen.
    const rows = FIXTURE_PAYLOADS.fees.rows as { oldestDue: string; daysLate: number }[];
    const byDue = new Map<string, number>();
    for (const row of rows) {
      if (byDue.has(row.oldestDue)) expect(row.daysLate).toBe(byDue.get(row.oldestDue));
      byDue.set(row.oldestDue, row.daysLate);
    }
    const today = Date.parse('2026-12-27T00:00:00Z');
    for (const row of rows) {
      expect(row.daysLate).toBe(Math.max(Math.round((today - Date.parse(`${row.oldestDue}T00:00:00Z`)) / 86_400_000), 0));
    }
  });
});
