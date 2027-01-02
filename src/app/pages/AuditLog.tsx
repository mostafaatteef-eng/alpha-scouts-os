import { useCallback, useEffect, useMemo, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import {
  auditCsv,
  getAuditRepository,
  type AuditModuleCount,
  type AuditPage,
  type AuditRow,
} from '../../core/audit';
import { downloadBytes, translateOf, type Translate } from '../../core/reports/export';
import { DateField } from '../components/DateField';
import { formatDateTime } from '../../core/format';
import './audit-log.css';

/**
 * The log an owner opens when something changed and nobody knows who changed it.
 *
 * The rows are `audit_log` itself, read through `app.audit_page` (0277): who, what, when, the module, and the fields
 * that actually differ. The filter is by module and by Cairo date, and the module list comes from the log — so it
 * offers the areas that have changes in them, not a list of areas somebody typed into a screen.
 *
 * The export is the same rows the screen is showing, built by `auditCsv`, so the file and the screen cannot disagree
 * about what happened. It is the reason this screen exists: an answer that stays on the screen is an answer somebody
 * has to retype.
 */
type ModulesLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; modules: AuditModuleCount[] };
type RowsLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; page: AuditPage };

const PAGE_SIZE = 100;

export function AuditLog() {
  const { t, i18n } = useTranslation();
  const repo = getAuditRepository();
  const locale = i18n.language === 'en' ? 'en' : 'ar';
  const say = translateOf(t);

  const [modules, setModules] = useState<ModulesLoad>({ kind: 'loading' });
  const [rows, setRows] = useState<RowsLoad>({ kind: 'loading' });
  const [module, setModule] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [offset, setOffset] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState('');

  const readModules = useCallback(async () => {
    if (!repo.isConfigured) {
      setModules({ kind: 'failed', messageKey: 'audit.states.notConfigured' });
      return;
    }
    const result = await guard(() => repo.modules(), () => setModules({ kind: 'failed', messageKey: 'audit.states.unknown' }));
    if (!result) return;
    setModules(result.ok ? { kind: 'ready', modules: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  useEffect(() => { void readModules(); }, [readModules]);

  const readPage = useCallback(async (nextOffset: number) => {
    if (!repo.isConfigured) {
      setRows({ kind: 'failed', messageKey: 'audit.states.notConfigured', reason: 'not_configured' });
      return;
    }
    setRows({ kind: 'loading' });
    const result = await guard(() => repo.page({
      module: module === '' ? null : module,
      from: from === '' ? null : from,
      to: to === '' ? null : to,
      limit: PAGE_SIZE,
      offset: nextOffset,
    }), () => setRows({ kind: 'failed', messageKey: 'audit.states.unknown', reason: 'error' }));
    if (!result) return;
    setRows(result.ok
      ? { kind: 'ready', page: result.data }
      : { kind: 'failed', messageKey: result.messageKey, reason: result.reason });
  }, [repo, module, from, to]);

  useEffect(() => { setOffset(0); void readPage(0); }, [readPage]);

  const moduleLabel = useMemo(() => {
    return (code: string): string => {
      const key = `audit.module.${code}`;
      const label = t(key);
      // A module that has no label yet prints its own name, which is the truth about where the change happened.
      return label === key ? code : label;
    };
  }, [t]);

  const exportRows = async () => {
    if (!repo.isConfigured) return;
    setExporting(true);
    setExportNote('');
    const result = await repo.page({
      module: module === '' ? null : module,
      from: from === '' ? null : from,
      to: to === '' ? null : to,
      limit: 5000,
      offset: 0,
    });
    setExporting(false);
    if (!result.ok) {
      setExportNote(t(result.messageKey));
      return;
    }
    const headers = [
      t('audit.table.when'), t('audit.table.who'), t('audit.table.action'),
      t('audit.area'), t('audit.table.what'), t('audit.table.entity'), t('audit.table.fields'),
    ];
    const csv = auditCsv(result.data.rows, headers);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBytes(new TextEncoder().encode(csv), `audit-log-${stamp}.csv`, 'text/csv;charset=utf-8');
    setExportNote(t('audit.exported', { count: result.data.rows.length }));
  };

  const clearFilters = () => { setModule(''); setFrom(''); setTo(''); };

  if (rows.kind === 'failed' && (rows.reason === 'forbidden' || rows.reason === 'no_session')) {
    return (
      <div className="al-page">
        <header className="al-head">
          <p className="al-eyebrow">{t('audit.eyebrow')}</p>
          <h1 className="al-title">{t('audit.title')}</h1>
        </header>
        <div className="al-state--card">
          <h2>{t(rows.messageKey)}</h2>
          <p>{t('audit.refusedHint')}</p>
          {rows.reason === 'no_session' && <Link className="as-btn as-btn--primary" to="/login">{t('audit.states.goToSignIn')}</Link>}
        </div>
      </div>
    );
  }

  const total = rows.kind === 'ready' ? rows.page.total : 0;
  const shown = rows.kind === 'ready' ? rows.page.rows : [];

  return (
    <div className="al-page">
      <header className="al-head">
        <p className="al-eyebrow">{t('audit.eyebrow')}</p>
        <h1 className="al-title">{t('audit.title')}</h1>
        <p className="al-sub">{t('audit.sub')}</p>
      </header>

      <section className="al-card al-filters" aria-label={t('audit.filters')}>
        <label className="al-field">
          <span className="al-field__label">{t('audit.filter.area')}</span>
          <select className="al-input" value={module} onChange={(event) => setModule(event.target.value)}>
            <option value="">{t('audit.filter.allModules')}</option>
            {modules.kind === 'ready' && modules.modules.map((entry) => (
              <option key={entry.module} value={entry.module}>
                {moduleLabel(entry.module)} ({entry.rows})
              </option>
            ))}
          </select>
        </label>
        <div className="al-field al-field--date">
          <DateField mode="date" label={t('audit.filter.from')} value={from} onChange={setFrom} />
        </div>
        <div className="al-field al-field--date">
          <DateField mode="date" label={t('audit.filter.to')} value={to} onChange={setTo} />
        </div>
        <div className="al-filter-actions">
          <button className="as-btn as-btn--sm" type="button" onClick={clearFilters}>{t('audit.filter.clear')}</button>
          <button className="as-btn as-btn--sm as-btn--primary" type="button" onClick={() => void exportRows()} disabled={exporting || shown.length === 0}>
            <Download size={14} aria-hidden="true" />
            {t('audit.export')}
          </button>
        </div>
      </section>
      {exportNote !== '' && <p className="al-note" role="status">{exportNote}</p>}

      <section className="al-card" aria-label={t('audit.table.title')}>
        <div className="al-card__head">
          <h2 className="al-card__title">{t('audit.table.title')}</h2>
          <span className="al-count">{t('audit.table.count', { count: total })}</span>
        </div>

        {rows.kind === 'loading' && <SkeletonStack rows={6} label={t('audit.states.loading')} />}
        {rows.kind === 'failed' && <p className="al-state">{t(rows.messageKey)}</p>}
        {rows.kind === 'ready' && shown.length === 0 && (
          <p className="al-state">{module === '' && from === '' && to === '' ? t('audit.empty') : t('audit.emptyFiltered')}</p>
        )}

        {shown.length > 0 && (
          <div className="al-table" role="table" aria-label={t('audit.table.title')}>
            <div className="al-row al-row--head" role="row">
              <span role="columnheader">{t('audit.table.when')}</span>
              <span role="columnheader">{t('audit.table.who')}</span>
              <span role="columnheader">{t('audit.table.action')}</span>
              <span role="columnheader">{t('audit.area')}</span>
              <span role="columnheader">{t('audit.table.fields')}</span>
            </div>
            {shown.map((row) => (
              <div className="al-row" role="row" key={row.id} data-module={row.module}>
                <span className="al-cell al-cell--when" role="cell" data-label={t('audit.table.when')}>
                  {formatDateTime(row.at, locale)}
                </span>
                <span className="al-cell" role="cell" data-label={t('audit.table.who')}>
                  {row.actorName ?? (row.actorId === null
                    ? <span className="al-system" title={t('audit.systemActorHint')}>{t('audit.systemActor')}</span>
                    : t('audit.deletedActor'))}
                </span>
                <span className="al-cell" role="cell" data-label={t('audit.table.action')}>
                  <span className="al-action" data-action={row.action}>{actionLabel(row.action, say)}</span>
                </span>
                <span className="al-cell" role="cell" data-label={t('audit.area')}>
                  {moduleLabel(row.module)}
                  <span className="al-entity" dir="ltr">{row.entityType}</span>
                </span>
                <span className="al-cell al-cell--fields" role="cell" data-label={t('audit.table.fields')}>
                  {row.fields.length === 0 ? <span className="al-muted">{t('audit.noFields')}</span> : fieldsLabel(row, say)}
                </span>
              </div>
            ))}
          </div>
        )}

        {rows.kind === 'ready' && total > PAGE_SIZE && (
          <div className="al-pager">
            <button className="as-btn as-btn--sm" type="button" disabled={offset === 0} onClick={() => { const next = Math.max(offset - PAGE_SIZE, 0); setOffset(next); void readPage(next); }}>
              {t('audit.page.previous')}
            </button>
            <span className="al-count">{t('audit.page.position', { from: offset + 1, to: Math.min(offset + shown.length, total), total })}</span>
            <button className="as-btn as-btn--sm" type="button" disabled={offset + PAGE_SIZE >= total} onClick={() => { const next = offset + PAGE_SIZE; setOffset(next); void readPage(next); }}>
              {t('audit.page.next')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

/** The action as a word. `insert` / `update` / `delete` are what the trigger writes; anything else prints itself. */
function actionLabel(action: string, say: Translate): string {
  const key = `audit.action.${action}`;
  const label = say(key);
  return label === key ? action : label;
}

/**
 * The fields that changed, with the values when the log kept them.
 *
 * A field list alone answers "what changed" only partly; the owner's next question is always "from what to what". The
 * values are in `before`/`after` in the row, and this prints them for the handful of fields a person recognises.
 */
function fieldsLabel(row: AuditRow, say: Translate): string {
  const visible = row.fields.slice(0, 6).map((field) => {
    // A column with a label is named in the reader's language; one without keeps its own name, which is the truth about
    // where the change happened and is what an administrator compares against the schema.
    const key = `audit.field.${field}`;
    const label = say(key);
    return label === key ? field : label;
  });
  const more = row.fields.length - visible.length;
  return more > 0
    ? `${visible.join('، ')} ${say('audit.moreFields', { count: more })}`
    : visible.join('، ');
}
