/**
 * What each report is made of: its columns, its totals and the tables beside its main table.
 *
 * This is the one place a report's shape is written. The screen renders these columns, the Excel sheet is built from
 * them and the printed page is built from them, so a column added to a report cannot exist on the screen and be
 * missing from the file the leadership forwards — and a total cannot be labelled differently in two places.
 *
 * Everything here is a translation key. The database writes no Arabic (`0139`), and this file writes none either.
 */
import type { ReportKind, ReportValue } from './index';

/** How a value is rendered. The same list drives the table cell, the Excel cell and the printed cell. */
export type ReportFormat = 'text' | 'count' | 'money' | 'percent' | 'date' | 'days' | 'code' | 'eventKind' | 'loanState';

export interface ReportColumn {
  /** The key in the row object the server answered with. */
  key: string;
  /** The header, as an i18n key. */
  labelKey: string;
  format: ReportFormat;
  /** Excel column width in characters. */
  width?: number;
}

export interface ReportTotal {
  key: string;
  labelKey: string;
  format: ReportFormat;
}

export interface ReportTable {
  titleKey: string;
  columns: ReportColumn[];
  /** A table that is not the main one is drawn under it (the breakdown by unit, stage or kind). */
  source: 'groups' | 'rows';
}

export interface ReportDefinition {
  kind: ReportKind;
  titleKey: string;
  subKey: string;
  /** One line under the title that says what the period means for this report — which date the range bounds. */
  periodNoteKey: string;
  totals: ReportTotal[];
  /** The breakdown, drawn as a table above the detail rows. */
  groups: ReportTable;
  /** The detail table: one row per member, per activity, per loan, per award. */
  rows: ReportTable;
  /** A line under the detail table that explains the one rule a reader would otherwise have to guess at. */
  rowsNoteKey?: string;
  /** Whether the report is scoped to a membership year (fees) and therefore offers the year filter. */
  usesYear: boolean;
  /** Which filters make sense: a report about loans is not filtered by stage in a way a reader expects? It is. */
  usesStage: boolean;
  usesUnit: boolean;
}

const member: ReportColumn = { key: 'name', labelKey: 'reports.columns.member', format: 'text', width: 26 };
const code: ReportColumn = { key: 'code', labelKey: 'reports.columns.code', format: 'code', width: 14 };
const stage: ReportColumn = { key: 'stageNameAr', labelKey: 'reports.columns.stage', format: 'text', width: 16 };
const unit: ReportColumn = { key: 'unitNameAr', labelKey: 'reports.columns.unit', format: 'text', width: 20 };

export const REPORTS: Record<ReportKind, ReportDefinition> = {
  attendance: {
    kind: 'attendance',
    titleKey: 'reports.kinds.attendance.title',
    subKey: 'reports.kinds.attendance.sub',
    periodNoteKey: 'reports.kinds.attendance.periodNote',
    totals: [
      { key: 'members', labelKey: 'reports.totals.members', format: 'count' },
      { key: 'meetings', labelKey: 'reports.totals.meetings', format: 'count' },
      { key: 'present', labelKey: 'reports.totals.present', format: 'count' },
      { key: 'late', labelKey: 'reports.totals.late', format: 'count' },
      { key: 'absent', labelKey: 'reports.totals.absent', format: 'count' },
      { key: 'excused', labelKey: 'reports.totals.excused', format: 'count' },
      { key: 'unrecorded', labelKey: 'reports.totals.unrecorded', format: 'count' },
      { key: 'ratePercent', labelKey: 'reports.totals.rate', format: 'percent' },
    ],
    groups: {
      titleKey: 'reports.kinds.attendance.byUnit',
      source: 'groups',
      // A table that shows a rate shows every number the rate is made of: present and late over the meetings, with
      // absent, excused and unrecorded explaining the rest. A rate a reader cannot check by adding the row is a
      // number they have to take on trust.
      columns: [
        unit,
        { key: 'ratePercent', labelKey: 'reports.columns.rate', format: 'percent' },
        stage,
        { key: 'meetings', labelKey: 'reports.columns.meetings', format: 'count' },
        { key: 'present', labelKey: 'reports.columns.present', format: 'count' },
        { key: 'late', labelKey: 'reports.columns.late', format: 'count' },
        { key: 'absent', labelKey: 'reports.columns.absent', format: 'count' },
        { key: 'excused', labelKey: 'reports.columns.excused', format: 'count' },
        { key: 'unrecorded', labelKey: 'reports.columns.unrecorded', format: 'count' },
        { key: 'members', labelKey: 'reports.columns.members', format: 'count' },
      ],
    },
    rows: {
      titleKey: 'reports.kinds.attendance.byMember',
      source: 'rows',
      columns: [
        member,
        // The rate is the number the leader opened the report for, so it sits beside the name: on a 390px screen the
        // first three columns are what is visible before any sideways drag, and the rate is one of them.
        { key: 'ratePercent', labelKey: 'reports.columns.rate', format: 'percent' },
        code,
        { key: 'meetings', labelKey: 'reports.columns.meetings', format: 'count' },
        { key: 'present', labelKey: 'reports.columns.present', format: 'count' },
        { key: 'late', labelKey: 'reports.columns.late', format: 'count' },
        { key: 'absent', labelKey: 'reports.columns.absent', format: 'count' },
        { key: 'excused', labelKey: 'reports.columns.excused', format: 'count' },
        { key: 'unrecorded', labelKey: 'reports.columns.unrecorded', format: 'count' },
        { key: 'unitNameAr', labelKey: 'reports.columns.unit', format: 'text', width: 20 },
      ],
    },
    usesYear: false, usesStage: true, usesUnit: true,
  },
  fees: {
    kind: 'fees',
    titleKey: 'reports.kinds.fees.title',
    subKey: 'reports.kinds.fees.sub',
    periodNoteKey: 'reports.kinds.fees.periodNote',
    totals: [
      { key: 'invoicedMinor', labelKey: 'reports.totals.invoiced', format: 'money' },
      { key: 'collectedMinor', labelKey: 'reports.totals.collected', format: 'money' },
      { key: 'outstandingMinor', labelKey: 'reports.totals.outstanding', format: 'money' },
      { key: 'membersOwing', labelKey: 'reports.totals.membersOwing', format: 'count' },
      { key: 'overdueMembers', labelKey: 'reports.totals.overdueMembers', format: 'count' },
      { key: 'ratePercent', labelKey: 'reports.totals.collectionRate', format: 'percent' },
    ],
    groups: {
      titleKey: 'reports.kinds.fees.byStage',
      source: 'groups',
      columns: [
        { key: 'stageNameAr', labelKey: 'reports.columns.stage', format: 'text', width: 18 },
        { key: 'balanceMinor', labelKey: 'reports.columns.balance', format: 'money' },
        { key: 'dueMinor', labelKey: 'reports.columns.due', format: 'money' },
        { key: 'paidMinor', labelKey: 'reports.columns.paid', format: 'money' },
        { key: 'members', labelKey: 'reports.columns.membersOwing', format: 'count' },
        { key: 'overdueMembers', labelKey: 'reports.columns.overdueMembers', format: 'count' },
      ],
    },
    rows: {
      titleKey: 'reports.kinds.fees.byMember',
      source: 'rows',
      columns: [
        member,
        { key: 'balanceMinor', labelKey: 'reports.columns.balance', format: 'money' },
        code, stage, unit,
        { key: 'dueMinor', labelKey: 'reports.columns.due', format: 'money' },
        { key: 'paidMinor', labelKey: 'reports.columns.paid', format: 'money' },
        { key: 'oldestDue', labelKey: 'reports.columns.oldestDue', format: 'date' },
        { key: 'daysLate', labelKey: 'reports.columns.daysLate', format: 'days' },
      ],
    },
    rowsNoteKey: 'reports.kinds.fees.daysLateRule',
    usesYear: true, usesStage: true, usesUnit: true,
  },
  progression: {
    kind: 'progression',
    titleKey: 'reports.kinds.progression.title',
    subKey: 'reports.kinds.progression.sub',
    periodNoteKey: 'reports.kinds.progression.periodNote',
    totals: [
      { key: 'promotions', labelKey: 'reports.totals.promotions', format: 'count' },
      { key: 'badges', labelKey: 'reports.totals.badges', format: 'count' },
      { key: 'members', labelKey: 'reports.totals.membersPromoted', format: 'count' },
    ],
    groups: {
      titleKey: 'reports.kinds.progression.byStage',
      source: 'groups',
      columns: [
        { key: 'stageNameAr', labelKey: 'reports.columns.stage', format: 'text', width: 18 },
        { key: 'promotions', labelKey: 'reports.columns.promotions', format: 'count' },
        { key: 'badges', labelKey: 'reports.columns.badges', format: 'count' },
        { key: 'members', labelKey: 'reports.columns.members', format: 'count' },
      ],
    },
    rows: {
      titleKey: 'reports.kinds.progression.events',
      source: 'rows',
      columns: [
        { key: 'on', labelKey: 'reports.columns.date', format: 'date', width: 14 },
        member, code, stage, unit,
        { key: 'kind', labelKey: 'reports.columns.eventKind', format: 'eventKind', width: 14 },
        { key: 'detailAr', labelKey: 'reports.columns.detail', format: 'text', width: 24 },
      ],
    },
    usesYear: false, usesStage: true, usesUnit: true,
  },
  activities: {
    kind: 'activities',
    titleKey: 'reports.kinds.activities.title',
    subKey: 'reports.kinds.activities.sub',
    periodNoteKey: 'reports.kinds.activities.periodNote',
    totals: [
      { key: 'activities', labelKey: 'reports.totals.activities', format: 'count' },
      { key: 'registered', labelKey: 'reports.totals.registered', format: 'count' },
      { key: 'attended', labelKey: 'reports.totals.attended', format: 'count' },
      { key: 'waitlisted', labelKey: 'reports.totals.waitlisted', format: 'count' },
      { key: 'capacity', labelKey: 'reports.totals.capacity', format: 'count' },
      { key: 'fillPercent', labelKey: 'reports.totals.fill', format: 'percent' },
      { key: 'attendancePercent', labelKey: 'reports.totals.attendancePercent', format: 'percent' },
    ],
    groups: {
      titleKey: 'reports.kinds.activities.byUnit',
      source: 'groups',
      columns: [
        unit,
        stage,
        { key: 'activities', labelKey: 'reports.columns.activities', format: 'count' },
        { key: 'registered', labelKey: 'reports.columns.registered', format: 'count' },
        { key: 'attended', labelKey: 'reports.columns.attended', format: 'count' },
        { key: 'capacity', labelKey: 'reports.columns.capacity', format: 'count' },
      ],
    },
    rows: {
      titleKey: 'reports.kinds.activities.list',
      source: 'rows',
      columns: [
        { key: 'titleAr', labelKey: 'reports.columns.activity', format: 'text', width: 30 },
        { key: 'startsAt', labelKey: 'reports.columns.startsAt', format: 'date', width: 14 },
        unit,
        { key: 'capacity', labelKey: 'reports.columns.capacity', format: 'count' },
        { key: 'registered', labelKey: 'reports.columns.registered', format: 'count' },
        { key: 'attended', labelKey: 'reports.columns.attended', format: 'count' },
        { key: 'waitlisted', labelKey: 'reports.columns.waitlisted', format: 'count' },
        { key: 'fillPercent', labelKey: 'reports.columns.fill', format: 'percent' },
      ],
    },
    usesYear: false, usesStage: true, usesUnit: true,
  },
  library: {
    kind: 'library',
    titleKey: 'reports.kinds.library.title',
    subKey: 'reports.kinds.library.sub',
    periodNoteKey: 'reports.kinds.library.periodNote',
    totals: [
      { key: 'items', labelKey: 'reports.totals.items', format: 'count' },
      { key: 'onLoan', labelKey: 'reports.totals.onLoan', format: 'count' },
      { key: 'overdueNow', labelKey: 'reports.totals.overdueNow', format: 'count' },
      { key: 'loansInPeriod', labelKey: 'reports.totals.loansInPeriod', format: 'count' },
      { key: 'returnsInPeriod', labelKey: 'reports.totals.returnsInPeriod', format: 'count' },
      { key: 'onTimePercent', labelKey: 'reports.totals.onTime', format: 'percent' },
    ],
    groups: {
      titleKey: 'reports.kinds.library.byKind',
      source: 'groups',
      columns: [
        { key: 'kind', labelKey: 'reports.columns.kind', format: 'text', width: 14 },
        { key: 'items', labelKey: 'reports.columns.items', format: 'count' },
        { key: 'onLoan', labelKey: 'reports.columns.onLoan', format: 'count' },
        { key: 'overdue', labelKey: 'reports.columns.overdue', format: 'count' },
        { key: 'loansInPeriod', labelKey: 'reports.columns.loansInPeriod', format: 'count' },
      ],
    },
    rows: {
      titleKey: 'reports.kinds.library.loans',
      source: 'rows',
      columns: [
        { key: 'itemNameAr', labelKey: 'reports.columns.item', format: 'text', width: 24 },
        { key: 'daysOverdue', labelKey: 'reports.columns.daysOverdue', format: 'days' },
        { key: 'code', labelKey: 'reports.columns.itemCode', format: 'code', width: 14 },
        { key: 'memberName', labelKey: 'reports.columns.member', format: 'text', width: 22 },
        { key: 'unitNameAr', labelKey: 'reports.columns.unit', format: 'text', width: 18 },
        { key: 'lentOn', labelKey: 'reports.columns.lentOn', format: 'date', width: 14 },
        { key: 'dueOn', labelKey: 'reports.columns.dueOn', format: 'date', width: 14 },
        { key: 'returnedOn', labelKey: 'reports.columns.returnedOn', format: 'date', width: 14 },
        { key: 'state', labelKey: 'reports.columns.state', format: 'loanState', width: 14 },
      ],
    },
    usesYear: false, usesStage: true, usesUnit: true,
  },
};

/** The tables of one report, in the order the screen draws them: the breakdown, then the detail. */
export const tablesOf = (definition: ReportDefinition): ReportTable[] => [definition.groups, definition.rows];

export const valueOf = (row: Record<string, ReportValue>, key: string): ReportValue => row[key] ?? null;
