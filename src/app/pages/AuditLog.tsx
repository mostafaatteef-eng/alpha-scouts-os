import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Download, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { getAuditRepository, type AuditEvent, type AuditFilters } from '../../core/audit';
import { useCapabilities } from '../useCapabilities';
import './audit-log.css';

const PAGE_SIZE = 50;
const EMPTY_FILTERS: AuditFilters = {
  search: '', from: '', to: '', result: '', actor: '', eventType: '', action: '', classification: '',
  page: 1, pageSize: PAGE_SIZE,
};

function shortId(value: string | null): string {
  return value ? `${value.slice(0, 8)}…${value.slice(-4)}` : '—';
}

function dateLabel(value: string, language: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-EG', {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(date);
}

function safeSummary(event: AuditEvent, restrictedLabel: string): string {
  if (['restricted', 'highly_restricted'].includes(event.security_classification)) return restrictedLabel;
  const summary = event.redacted_change_summary ?? {};
  const keys = Object.keys(summary).filter((key) => !['values', 'old', 'new', 'metadata'].includes(key));
  return keys.length ? keys.slice(0, 4).join(' · ') : '—';
}

function csvCell(value: unknown): string {
  const text = typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(events: AuditEvent[]) {
  const columns: Array<keyof AuditEvent> = [
    'id', 'event_type', 'actor_id', 'actor_role', 'actor_scope', 'resource_type', 'resource_id',
    'action', 'result', 'occurred_at', 'correlation_id', 'request_id', 'reason',
    'redacted_change_summary', 'security_classification',
  ];
  const csv = [
    columns.map(csvCell).join(','),
    ...events.map((event) => columns.map((column) => csvCell(event[column])).join(',')),
  ].join('\r\n');
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `alpha-scouts-audit-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function AuditLog() {
  const { t, i18n } = useTranslation();
  const capabilities = useCapabilities();
  const repository = useMemo(() => getAuditRepository(), []);
  const [draft, setDraft] = useState<AuditFilters>({ ...EMPTY_FILTERS });
  const [filters, setFilters] = useState<AuditFilters>({ ...EMPTY_FILTERS });
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorKey(null);
    try {
      const result = await repository.list(filters);
      if (!result.ok) {
        setEvents([]);
        setTotal(0);
        setErrorKey(result.reason === 'forbidden' ? 'audit.noAccess' : result.reason === 'invalid_actor' ? 'audit.errors.invalidActor' : 'audit.errors.load');
      } else {
        setEvents(result.value.events);
        setTotal(result.value.total);
      }
    } catch {
      setEvents([]);
      setTotal(0);
      setErrorKey('audit.errors.load');
    } finally {
      setLoading(false);
    }
  }, [filters, repository]);

  useEffect(() => { void load(); }, [load]);

  const submitFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) {
      setErrorKey('audit.errors.dateRange');
      return;
    }
    setNotice(null);
    setFilters({ ...draft, page: 1, pageSize: PAGE_SIZE });
  };

  const resetFilters = () => {
    setDraft({ ...EMPTY_FILTERS });
    setFilters({ ...EMPTY_FILTERS });
    setNotice(null);
  };

  const exportEvents = async () => {
    if (exporting || !capabilities.auditExport) return;
    setExporting(true);
    setNotice(null);
    try {
      const result = await repository.export(filters);
      if (!result.ok) {
        setNotice(result.reason === 'invalid_actor' ? t('audit.errors.invalidActor') : t('audit.errors.export'));
      } else if (!result.value.length) {
        setNotice(t('audit.empty'));
      } else {
        downloadCsv(result.value);
        setNotice(t('audit.exportedCount', { count: result.value.length }));
      }
    } catch {
      setNotice(t('audit.errors.export'));
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const firstRow = total ? (filters.page - 1) * PAGE_SIZE + 1 : 0;
  const lastRow = Math.min(filters.page * PAGE_SIZE, total);

  return (
    <main className="audit-page" dir={i18n.language === 'en' ? 'ltr' : 'rtl'}>
      <header className="audit-header">
        <div>
          <p className="audit-eyebrow"><ShieldCheck size={14} aria-hidden="true" />{t('audit.eyebrow')}</p>
          <h1>{t('audit.title')}</h1>
          <p className="audit-subtitle">{t('audit.subtitle')}</p>
        </div>
        <div className="audit-header__actions">
          <div className="audit-total">
            <strong>{total.toLocaleString(i18n.language === 'en' ? 'en' : 'ar-EG')}</strong>
            <span>{t('audit.total')}</span>
          </div>
          <button type="button" className="audit-icon-button" onClick={() => void load()} disabled={loading} aria-label={t('audit.refresh')}>
            <RefreshCw size={17} className={loading ? 'audit-spin' : ''} />
          </button>
          {capabilities.auditExport && (
            <button type="button" className="audit-export" onClick={() => void exportEvents()} disabled={exporting || loading}>
              <Download size={16} />
              {exporting ? t('audit.exporting') : t('audit.export')}
            </button>
          )}
        </div>
      </header>

      <form className="audit-filters" onSubmit={submitFilters}>
        <label className="audit-filter audit-filter--search">
          <span>{t('audit.search')}</span>
          <div className="audit-search-control">
            <Search size={16} aria-hidden="true" />
            <input value={draft.search} onChange={(event) => setDraft((current) => ({ ...current, search: event.target.value }))} placeholder={t('audit.searchPlaceholder')} />
          </div>
        </label>
        <label className="audit-filter">
          <span>{t('audit.from')}</span>
          <input type="date" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label className="audit-filter">
          <span>{t('audit.to')}</span>
          <input type="date" value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <label className="audit-filter">
          <span>{t('audit.result')}</span>
          <select value={draft.result} onChange={(event) => setDraft((current) => ({ ...current, result: event.target.value }))}>
            <option value="">{t('audit.allResults')}</option>
            <option value="success">{t('audit.success')}</option>
            <option value="failure">{t('audit.failure')}</option>
            <option value="denied">{t('audit.denied')}</option>
          </select>
        </label>
        <label className="audit-filter">
          <span>{t('audit.actor')}</span>
          <input value={draft.actor} onChange={(event) => setDraft((current) => ({ ...current, actor: event.target.value }))} placeholder={t('audit.actorPlaceholder')} dir="ltr" />
        </label>
        <label className="audit-filter">
          <span>{t('audit.eventType')}</span>
          <input value={draft.eventType} onChange={(event) => setDraft((current) => ({ ...current, eventType: event.target.value }))} placeholder={t('audit.eventTypePlaceholder')} dir="ltr" />
        </label>
        <label className="audit-filter">
          <span>{t('audit.action')}</span>
          <select value={draft.action} onChange={(event) => setDraft((current) => ({ ...current, action: event.target.value }))}>
            <option value="">{t('audit.allActions')}</option>
            {['insert', 'update', 'delete', 'export', 'approve', 'reject', 'login', 'logout'].map((action) => (
              <option key={action} value={action}>{t(`audit.actions.${action}`)}</option>
            ))}
          </select>
        </label>
        <div className="audit-filter__actions">
          <button type="submit" className="audit-search-button"><Search size={15} />{t('audit.search')}</button>
          <button type="button" className="audit-reset-button" onClick={resetFilters}>{t('audit.reset')}</button>
        </div>
      </form>

      {notice && <p className="audit-notice" role="status">{notice}</p>}
      {errorKey && <div className="audit-error" role="alert">{t(errorKey)}</div>}

      <section className="audit-table-card" aria-label={t('audit.title')}>
        {loading ? (
          <div className="audit-skeleton" aria-label={t('audit.loading')}>
            {Array.from({ length: 7 }, (_, index) => <div className="audit-skeleton-row" key={index}><i /><i /><i /><i /><i /></div>)}
          </div>
        ) : !errorKey && events.length === 0 ? (
          <div className="audit-empty"><ShieldCheck size={28} /><p>{t('audit.empty')}</p></div>
        ) : !errorKey && (
          <>
            <div className="audit-table-scroll">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>{t('audit.date')}</th>
                    <th>{t('audit.eventType')}</th>
                    <th>{t('audit.performedBy')}</th>
                    <th>{t('audit.resource')}</th>
                    <th>{t('audit.action')}</th>
                    <th>{t('audit.result')}</th>
                    <th>{t('audit.summary')}</th>
                    <th>{t('audit.classification')}</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((event) => (
                    <tr key={event.id}>
                      <td className="audit-date-cell">{dateLabel(event.occurred_at, i18n.language)}</td>
                      <td><code className="audit-event-code" dir="ltr">{event.event_type}</code></td>
                      <td><span className="audit-actor-role">{event.actor_role ?? t('audit.unknownActor')}</span><code className="audit-small-code" dir="ltr">{shortId(event.actor_id)}</code></td>
                      <td><span>{event.resource_type ?? '—'}</span><code className="audit-small-code" dir="ltr">{shortId(event.resource_id)}</code></td>
                      <td>{t(`audit.actions.${event.action}`, { defaultValue: event.action })}</td>
                      <td><span className={`audit-result audit-result--${event.result}`}>{t(`audit.${event.result}`, { defaultValue: event.result })}</span></td>
                      <td className="audit-summary-cell">{safeSummary(event, t('audit.detailsRestricted'))}</td>
                      <td><span className="audit-classification">{event.security_classification}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="audit-pagination">
              <span>{t('audit.showing', { from: firstRow, to: lastRow, total })}</span>
              <div>
                <button type="button" onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, current.page - 1) }))} disabled={filters.page <= 1 || loading} aria-label={t('audit.previous')}>
                  {i18n.language === 'en' ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
                  {t('audit.previous')}
                </button>
                <span>{filters.page} / {totalPages}</span>
                <button type="button" onClick={() => setFilters((current) => ({ ...current, page: Math.min(totalPages, current.page + 1) }))} disabled={filters.page >= totalPages || loading} aria-label={t('audit.next')}>
                  {i18n.language === 'en' ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                  {t('audit.next')}
                </button>
              </div>
            </footer>
          </>
        )}
      </section>
      <p className="audit-footnote">{t('audit.exportLimit')}</p>
    </main>
  );
}
