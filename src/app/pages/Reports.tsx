import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Download, Printer, RefreshCw } from 'lucide-react';
import { DateField } from '../components/DateField';
import { formatDate, formatNumber } from '../../core/format';
import {
  getReportsRepository, NO_CAPABILITIES, type ReportFilters, type ReportKind, type ReportPayload,
  type ReportQuery, type ReportRead,
} from '../../core/reports';
import { REPORTS, type ReportColumn, type ReportDefinition } from '../../core/reports/definitions';
import { exportXlsx, downloadBytes, formatValue, subtitleOf, translateOf, type FormatContext } from '../../core/reports/export';
import { FiltersContext } from './ReportsArea';
import './reports.css';

/**
 * One report screen, five reports.
 *
 * The columns, the totals and the two tables come from `REPORTS` (core/reports/definitions), which the Excel export
 * reads as well: the screen and the file cannot disagree about what a report contains. The numbers are the server's
 * (`app.report_run`, 0139) and are printed unchanged — a null is «مش معروف», never 0.
 */

interface QueryState {
  from: string;
  to: string;
  stageId: string;
  unitId: string;
  yearId: string;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; payload: ReportPayload; at: Date };

const EMPTY_QUERY: QueryState = { from: '', to: '', stageId: '', unitId: '', yearId: '' };

function ReportScreen({ kind }: { kind: ReportKind }) {
  const { t, i18n } = useTranslation();
  const repo = getReportsRepository();
  const shared = useContext(FiltersContext);
  const definition = REPORTS[kind];

  // The preview and the tests render a screen with no area around it, so the screen can read the filter list itself.
  const [own, setOwn] = useState<ReportRead<ReportFilters> | { ok: 'loading' }>({ ok: 'loading' });
  useEffect(() => {
    if (shared) return;
    let alive = true;
    void repo.filters().then((answer) => { if (alive) setOwn(answer); });
    return () => { alive = false; };
  }, [repo, shared]);

  const filters = shared?.filters ?? (own.ok === 'loading' ? null : own.ok ? own.data : null);
  const filtersFailure = !shared && own.ok !== 'loading' && !own.ok ? own : null;

  const [query, setQuery] = useState<QueryState>(EMPTY_QUERY);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const seeded = useRef(false);

  const locale = i18n.language === 'en' ? 'en' : 'ar';
  const formatContext = useMemo<FormatContext>(() => ({ t: translateOf(t), locale }), [t, locale]);

  useEffect(() => {
    if (!filters) return;
    let alive = true;
    setLoad({ kind: 'loading' });
    const request: ReportQuery = {
      from: query.from, to: query.to,
      stageId: query.stageId === '' ? null : query.stageId,
      unitId: query.unitId === '' ? null : query.unitId,
      yearId: query.yearId === '' ? null : query.yearId,
    };
    void repo.run(kind, request).then((answer) => {
      if (!alive) return;
      if (!answer.ok) {
        setLoad({ kind: 'failed', messageKey: answer.messageKey, reason: answer.reason });
        return;
      }
      setLoad({ kind: 'ready', payload: answer.data, at: new Date() });
      // The server owns the default period: the screen shows the period it actually read, not a second guess at it.
      if (!seeded.current) {
        seeded.current = true;
        setQuery((current) => ({
          ...current,
          from: current.from === '' ? answer.data.period.from : current.from,
          to: current.to === '' ? answer.data.period.to : current.to,
          yearId: current.yearId === '' && answer.data.filters.yearId ? answer.data.filters.yearId : current.yearId,
        }));
      }
    });
    return () => { alive = false; };
  }, [repo, kind, filters, query.from, query.to, query.stageId, query.unitId, query.yearId, attempt]);

  const stageName = filters && query.stageId !== ''
    ? (filters.stages.find((stage) => stage.id === query.stageId)?.nameAr ?? null)
    : null;
  const unitName = filters && query.unitId !== ''
    ? (filters.units.find((unit) => unit.id === query.unitId)?.nameAr ?? null)
    : null;

  const requestOf = (payload: ReportPayload): ReportQuery => ({
    from: payload.period.from, to: payload.period.to,
    stageId: query.stageId === '' ? null : query.stageId,
    unitId: query.unitId === '' ? null : query.unitId,
    yearId: query.yearId === '' ? null : query.yearId,
  });

  const exportExcel = () => {
    if (load.kind !== 'ready') return;
    const subtitle = subtitleOf(load.payload, definition, { stageName, unitName }, formatContext);
    const { bytes, name } = exportXlsx(load.payload, definition, formatContext, subtitle);
    downloadBytes(bytes, name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    void repo.logExport(kind, requestOf(load.payload), load.payload.rows.length, 'xlsx');
  };

  const print = () => {
    if (load.kind !== 'ready') return;
    void repo.logExport(kind, requestOf(load.payload), load.payload.rows.length, 'pdf');
    window.print();
  };

  if (filtersFailure) {
    return (
      <div className="rp-page">
        <header><h1 className="rp-title">{t(definition.titleKey)}</h1></header>
        <div className="rp-card rp-state--card">
          <h2>{t(filtersFailure.reason === 'forbidden' ? 'reports.states.noReports' : filtersFailure.messageKey)}</h2>
          <p className="rp-hint">{t('reports.states.noReportsHint')}</p>
        </div>
      </div>
    );
  }

  if (!filters) {
    return <div className="rp-page"><p className="rp-state" aria-live="polite">{t('reports.states.loading')}</p></div>;
  }

  const can = filters.can ?? NO_CAPABILITIES;
  if (!can[kind]) {
    // The server refused this report to this account. The tab bar never draws it, so this is the typed-URL case: the
    // screen says why instead of showing an empty report that reads as "no data".
    return (
      <div className="rp-page">
        <header><p className="rp-eyebrow">{t('reports.eyebrow')}</p><h1 className="rp-title">{t(definition.titleKey)}</h1></header>
        <div className="rp-card rp-state--card">
          <h2>{t('reports.states.forbidden')}</h2>
          <p className="rp-hint">{t('reports.states.forbiddenHint')}</p>
        </div>
      </div>
    );
  }

  const units = query.stageId === '' ? filters.units : filters.units.filter((unit) => unit.stageId === query.stageId);
  const payload = load.kind === 'ready' ? load.payload : null;
  const subtitle = payload ? subtitleOf(payload, definition, { stageName, unitName }, formatContext) : '';

  return (
    <div className="rp-page">
      <header>
        <p className="rp-eyebrow">{t('reports.eyebrow')}</p>
        <h1 className="rp-title">{t(definition.titleKey)}</h1>
        <p className="rp-sub">{t(definition.subKey)}</p>
      </header>

      <section className="rp-card" aria-label={t('reports.filters.label')}>
        <div className="rp-filters">
          <div className="rp-field rp-field--date">
            <span className="rp-field__label">{t('reports.filters.from')}</span>
            <DateField mode="date" label={t('reports.filters.from')} value={query.from}
              onChange={(value) => setQuery((current) => ({ ...current, from: value }))} />
          </div>
          <div className="rp-field rp-field--date">
            <span className="rp-field__label">{t('reports.filters.to')}</span>
            <DateField mode="date" label={t('reports.filters.to')} value={query.to}
              onChange={(value) => setQuery((current) => ({ ...current, to: value }))} />
          </div>
          {definition.usesStage && (
            <label className="rp-field">
              <span className="rp-field__label">{t('reports.filters.stage')}</span>
              <select className="rp-select" value={query.stageId}
                onChange={(event) => setQuery((current) => ({ ...current, stageId: event.target.value, unitId: '' }))}>
                <option value="">{t('reports.filters.allStages')}</option>
                {filters.stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.nameAr}</option>)}
              </select>
            </label>
          )}
          {definition.usesUnit && (
            <label className="rp-field">
              <span className="rp-field__label">{t('reports.filters.unit')}</span>
              <select className="rp-select" value={query.unitId}
                onChange={(event) => setQuery((current) => ({ ...current, unitId: event.target.value }))}>
                <option value="">{t('reports.filters.allUnits')}</option>
                {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.nameAr}</option>)}
              </select>
            </label>
          )}
          {definition.usesYear && (
            <label className="rp-field">
              <span className="rp-field__label">{t('reports.filters.year')}</span>
              <select className="rp-select" value={query.yearId}
                onChange={(event) => setQuery((current) => ({ ...current, yearId: event.target.value }))}>
                {filters.years.length === 0 && <option value="">{t('reports.filters.noYear')}</option>}
                {filters.years.map((year) => (
                  <option key={year.id} value={year.id}>{year.code}{year.isCurrent ? ` — ${t('reports.filters.currentYear')}` : ''}</option>
                ))}
              </select>
            </label>
          )}
          <div className="rp-actions">
            <button type="button" className="as-btn as-btn--secondary" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw size={15} aria-hidden="true" /> {t('reports.actions.refresh')}
            </button>
            <button type="button" className="as-btn as-btn--secondary" onClick={exportExcel} disabled={!payload}>
              <Download size={15} aria-hidden="true" /> {t('reports.actions.excel')}
            </button>
            <button type="button" className="as-btn as-btn--secondary" onClick={print} disabled={!payload}>
              <Printer size={15} aria-hidden="true" /> {t('reports.actions.print')}
            </button>
          </div>
        </div>
        <p className="rp-hint">{t(definition.periodNoteKey)}</p>
      </section>

      {load.kind === 'loading' && <p className="rp-state" aria-live="polite">{t('reports.states.loading')}</p>}
      {load.kind === 'failed' && (
        <div className="rp-card rp-state--card">
          <h2>{t(load.messageKey)}</h2>
          <button type="button" className="as-btn" onClick={() => setAttempt((n) => n + 1)}>{t('reports.states.retry')}</button>
        </div>
      )}

      {payload && load.kind === 'ready' && (
        <>
          <section className="rp-card" aria-label={t('reports.totals.label')}>
            <div className="rp-card__head">
              <h2 className="rp-card__title">{t('reports.totals.label')}</h2>
              <span className="rp-card__meta">{t('reports.producedAt', { time: formatDate(load.at.toISOString(), locale) })}</span>
            </div>
            <div className="rp-figures">
              {definition.totals.map((total) => {
                const value = payload.totals[total.key] ?? null;
                return (
                  <div className="rp-figure" key={total.key}>
                    <span className="rp-figure__label">{t(total.labelKey)}</span>
                    <span
                      className={`rp-figure__value${value === null ? ' rp-figure__value--unknown' : ''}${total.format === 'money' ? ' rp-figure__value--money' : ''}`}
                      dir={total.format === 'text' ? undefined : 'ltr'}
                    >{formatValue(value, total.format, formatContext)}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <ReportTable
            titleKey={definition.groups.titleKey}
            columns={definition.groups.columns}
            rows={payload.groups}
            context={formatContext}
            emptyKey="reports.states.emptyGroups"
            countLabel={t('reports.rowsCount', { n: formatNumber(payload.groups.length) })}
          />
          <ReportTable
            titleKey={definition.rows.titleKey}
            columns={definition.rows.columns}
            rows={payload.rows}
            context={formatContext}
            emptyKey="reports.states.empty"
            countLabel={t('reports.rowsCount', { n: formatNumber(payload.rows.length) })}
            noteKey={definition.rowsNoteKey}
          />

          {createPortal(
            <PrintDocument payload={payload} definition={definition} context={formatContext} subtitle={subtitle} />,
            document.body,
          )}
        </>
      )}
    </div>
  );
}

/** A value is a number when it is not prose and not a machine word: those three are the only left-aligned kinds. */
const isNumeric = (column: ReportColumn) => column.format !== 'text' && column.format !== 'code'
  && column.format !== 'eventKind' && column.format !== 'loanState';

function ReportTable({
  titleKey, columns, rows, context, emptyKey, countLabel, noteKey,
}: {
  titleKey: string;
  columns: ReportColumn[];
  rows: Record<string, string | number | null>[];
  context: FormatContext;
  emptyKey: string;
  countLabel: string;
  noteKey?: string;
}) {
  const { t } = useTranslation();

  return (
    <section className="rp-card" aria-label={t(titleKey)}>
      <div className="rp-card__head">
        <h2 className="rp-card__title">{t(titleKey)}</h2>
        <span className="rp-card__meta">{countLabel}</span>
      </div>
      {noteKey ? <p className="rp-hint">{t(noteKey)}</p> : null}
      {rows.length === 0 ? (
        <p className="rp-state">{t(emptyKey)}</p>
      ) : (
        <div className="rp-scroll">
          <table className="rp-table">
            <thead>
              <tr>{columns.map((column) => (
                <th key={column.key} scope="col" className={isNumeric(column) ? 'rp-num' : undefined}>{t(column.labelKey)}</th>
              ))}</tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={String(row.id ?? index)}>
                  {columns.map((column, position) => {
                    const value = row[column.key] ?? null;
                    const text = formatValue(value, column.format, context);
                    if (position === 0) {
                      return (
                        <th key={column.key} scope="row" data-label={t(column.labelKey)}>
                          <span className="rp-name">{text}</span>
                        </th>
                      );
                    }
                    const isCode = column.format === 'code';
                    return (
                      <td
                        key={column.key}
                        data-label={t(column.labelKey)}
                        className={[
                          isNumeric(column) ? 'rp-num' : '',
                          isCode ? 'rp-code-cell' : '',
                          column.format === 'date' ? 'rp-date-cell' : '',
                          value === null ? 'rp-unknown' : '',
                        ].filter(Boolean).join(' ') || undefined}
                        // A code is an identifier: Latin, left to right inside an Arabic row, and never broken across
                        // two lines — `AS-2026-0142` split into three pieces is a code somebody copies wrong.
                        dir={isNumeric(column) || isCode ? 'ltr' : undefined}
                      ><span className="rp-value">{text}</span></td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** The paper version: the same numbers, without the shell, with the header repeated on every page. */
function PrintDocument({
  payload, definition, context, subtitle,
}: {
  payload: ReportPayload;
  definition: ReportDefinition;
  context: FormatContext;
  subtitle: string;
}) {
  const { t } = useTranslation();

  const table = (columns: ReportColumn[], rows: Record<string, string | number | null>[], labelKey: string) => (
    <section>
      <h2>{t(labelKey)}</h2>
      <table>
        <thead>
          <tr>{columns.map((column) => (
            <th key={column.key} scope="col" className={isNumeric(column) ? 'rp-num' : undefined}>{t(column.labelKey)}</th>
          ))}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={String(row.id ?? index)}>
              {columns.map((column) => (
                <td key={column.key}
                  className={`${isNumeric(column) ? 'rp-num' : ''}${column.format === 'code' ? ' rp-code-cell' : ''}`.trim() || undefined}
                  dir={isNumeric(column) || column.format === 'code' ? 'ltr' : undefined}
                >
                  {formatValue(row[column.key] ?? null, column.format, context)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );

  return (
    <div className="rp-print" dir={context.locale === 'ar' ? 'rtl' : 'ltr'} lang={context.locale}>
      <h1>{t(definition.titleKey)}</h1>
      <p className="rp-print__sub">{subtitle}</p>
      <table>
        <thead>
          <tr>{definition.totals.map((total) => <th key={total.key} scope="col">{t(total.labelKey)}</th>)}</tr>
        </thead>
        <tbody>
          <tr>{definition.totals.map((total) => (
            <td key={total.key} className={total.format === 'text' ? undefined : 'rp-num'}>
              {formatValue(payload.totals[total.key] ?? null, total.format, context)}
            </td>
          ))}</tr>
        </tbody>
      </table>
      {table(definition.groups.columns, payload.groups, definition.groups.titleKey)}
      {table(definition.rows.columns, payload.rows, definition.rows.titleKey)}
      <p className="rp-print__foot">{t('reports.printFoot')}</p>
    </div>
  );
}

const screen = (kind: ReportKind) => () => <ReportScreen kind={kind} />;

export const ReportsAttendance = screen('attendance');
export const ReportsFees = screen('fees');
export const ReportsProgression = screen('progression');
export const ReportsActivities = screen('activities');
export const ReportsLibrary = screen('library');
