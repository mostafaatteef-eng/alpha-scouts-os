/**
 * Turning a report into something that leaves the screen: a cell value, an Excel sheet, a file.
 *
 * The rule this file keeps: **the screen, the sheet and the printed page format a value the same way.** They all call
 * `formatValue`, so a null is «مش معروف» in all three, money has the same two decimals in all three, and a rate is
 * never rounded one way on the screen and another in the file.
 */
import { formatDate, formatMoneyMinor, formatNumber } from '../format';
import type { ReportPayload, ReportValue } from './index';
import type { ReportColumn, ReportDefinition, ReportFormat, ReportTotal } from './definitions';
import { buildXlsx, UNKNOWN_CELL, type CellValue, type SheetSpec } from './xlsx';

/** What the formatter needs from the translator — passed in so this module never imports i18n. */
export type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * i18next's `t`, narrowed to what this module needs.
 *
 * i18next's own type demands an options argument on every call, which is stricter than the calls a formatter makes;
 * the cast is here, at one boundary, instead of at every formatting call.
 */
export const translateOf = (translator: unknown): Translate => {
  const call = translator as (key: string, options?: Record<string, unknown>) => unknown;
  return (key, options) => String(call(key, options));
};

export interface FormatContext {
  t: Translate;
  locale: 'ar' | 'en';
}

const LOAN_STATES: Record<string, string> = {
  out: 'reports.loanState.out',
  late_return: 'reports.loanState.lateReturn',
  on_time: 'reports.loanState.onTime',
};

const EVENT_KINDS: Record<string, string> = {
  promotion: 'reports.eventKind.promotion',
  badge: 'reports.eventKind.badge',
};

/**
 * One value, as every surface shows it.
 *
 * `null` is «not known». It is never 0, and never an empty cell: a reader looking at a blank money column concludes
 * there is nothing owed, which is the false zero this module exists to avoid.
 */
export function formatValue(value: ReportValue, format: ReportFormat, context: FormatContext): string {
  if (value === null || value === undefined || value === '') return context.t('reports.unknown');
  switch (format) {
    case 'count':
      return formatNumber(Number(value));
    case 'money':
      return formatMoneyMinor(Number(value));
    case 'percent':
      return context.t('reports.percent', { value: formatNumber(Number(value)) });
    case 'date':
      // A date is a number, an Arabic month name and a number again. Left to the bidi algorithm the two numbers can be
      // read as one Latin run and the month lands in the wrong place ("1 2026 أكتوبر"), so the direction is pinned
      // with a right-to-left mark and the cell is laid out as plain text. One formatter (`formatDate`) and one order.
      return `\u200F${formatDate(String(value), context.locale)}`;
    case 'days':
      // A day count is a counter, not a number with a word after it: Arabic has six forms and «7 يوم» is not one of
      // them. The six live in the locales beside `reports.days`, and this is the only place they are asked for.
      return Number(value) > 0 ? context.t('reports.days', { count: Number(value) }) : '—';
    case 'eventKind':
      return context.t(EVENT_KINDS[String(value)] ?? 'reports.unknown');
    case 'loanState':
      return context.t(LOAN_STATES[String(value)] ?? 'reports.unknown');
    case 'code':
    case 'text':
    default:
      return String(value);
  }
}

/** The line under the title: the period, the scope, the membership year and the day it was produced. */
export function subtitleOf(
  payload: ReportPayload,
  definition: ReportDefinition,
  filters: { stageName: string | null; unitName: string | null },
  context: FormatContext,
): string {
  const parts = [
    context.t('reports.periodRange', {
      from: formatDate(payload.period.from, context.locale),
      to: formatDate(payload.period.to, context.locale),
    }),
    filters.stageName ?? context.t('reports.filters.allStages'),
    filters.unitName ?? context.t('reports.filters.allUnits'),
  ];
  if (definition.usesYear && payload.yearCode) parts.push(context.t('reports.yearLabel', { code: payload.yearCode }));
  parts.push(context.t(definition.periodNoteKey));
  return parts.join(' · ');
}

/** The rows of one table, already formatted as text (the screen) — the sheet builds its own typed cells. */
export function tableRows(
  rows: Record<string, ReportValue>[],
  columns: ReportColumn[],
  context: FormatContext,
): string[][] {
  return rows.map((row) => columns.map((column) => formatValue(row[column.key] ?? null, column.format, context)));
}

const cellFor = (value: ReportValue, format: ReportFormat): CellValue => {
  if (value === null || value === undefined || value === '') return null;
  if (format === 'count' || format === 'money' || format === 'percent' || format === 'days') return Number(value);
  return String(value);
};

/** The workbook for one report: the totals, the breakdown and the detail, in one sheet that reads top to bottom. */
export function sheetOf(
  payload: ReportPayload,
  definition: ReportDefinition,
  context: FormatContext,
  subtitle: string,
): SheetSpec {
  const totalRow: CellValue[] = definition.totals.map((total: ReportTotal, index) => (
    index === 0 ? context.t('reports.totals.row') : cellFor(payload.totals[total.key] ?? null, total.format)
  ));

  return {
    name: context.t(definition.titleKey),
    title: context.t(definition.titleKey),
    subtitle,
    columns: definition.rows.columns.map((column) => ({
      header: context.t(column.labelKey),
      kind: toCellKind(column.format),
      width: column.width,
    })),
    rows: payload.rows.map((row) => definition.rows.columns.map((column) => cellFor(row[column.key] ?? null, column.format))),
    totals: totalRow,
  };
}

const toCellKind = (format: ReportFormat): 'text' | 'number' | 'money' | 'percent' => {
  if (format === 'money') return 'money';
  if (format === 'percent') return 'percent';
  if (format === 'count' || format === 'days') return 'number';
  return 'text';
};

/** A file name that survives every file system: ASCII, dated, and unique per report. */
export function fileName(kind: string, extension: 'xlsx' | 'pdf', today: string): string {
  return `alpha-scouts-${kind}-${today}.${extension}`;
}

/** Hands the bytes to the browser as a download. Kept here so every export takes the same route. */
export function downloadBytes(bytes: Uint8Array, name: string, mime: string): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // The browser needs the URL until the download starts; revoking it immediately can cancel the file in some engines.
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportXlsx(
  payload: ReportPayload,
  definition: ReportDefinition,
  context: FormatContext,
  subtitle: string,
): { bytes: Uint8Array; name: string } {
  const bytes = buildXlsx([sheetOf(payload, definition, context, subtitle)]);
  return { bytes, name: fileName(payload.kind, 'xlsx', payload.period.to) };
}

export { UNKNOWN_CELL };
