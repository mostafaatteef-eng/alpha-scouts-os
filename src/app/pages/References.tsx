import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, BadgeCheck, Download, Link2, Plus, RefreshCw } from 'lucide-react';
import {
  ALL_CONTENT_CAPABILITIES,
  getContentRepository,
  type PromiseLawCapabilities,
  type ReferenceDraft,
  type ReferenceSource,
} from '../../core/content';
import { DateField } from '../components/DateField';
import './promise-law.css';

/**
 * The official references: the documents a text is traced to.
 *
 * This is **not** the physical book collection the owner removed (`library_items`, the lending screens); it is the
 * register of sources — issuing body, issue date, version, link or stored document, and the named reviewer who accepted it. A
 * source cannot be cited by content until it is approved, so this screen is where a text's evidence begins.
 *
 * The screen draws the approve control only for a person who holds `curriculum.approve`, and the server refuses it
 * anyway; a source with no link and no document is shown as unapprovable rather than failing on the click.
 */
type Load = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: ReferenceSource[] };

const BODIES = ['egyptian_federation', 'egyptian_association', 'wosm', 'wagggs', 'arab_region', 'alpha_group'] as const;

export function References() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getContentRepository();

  const [caps, setCaps] = useState<PromiseLawCapabilities>(ALL_CONTENT_CAPABILITIES);
  const [rows, setRows] = useState<Load>({ kind: 'loading' });
  const [draft, setDraft] = useState<ReferenceDraft>({ body: 'alpha_group', titleAr: '' });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRows({ kind: 'loading' });
    const answers = await guard(
      () => Promise.all([repo.capabilities(), repo.references()]),
      () => setRows({ kind: 'failed', messageKey: 'content.states.failed' }),
    );
    if (!answers) return;
    const [capsAnswer, listAnswer] = answers;
    if (capsAnswer.ok) setCaps(capsAnswer.data);
    setRows(listAnswer.ok ? { kind: 'ready', data: listAnswer.data } : { kind: 'failed', messageKey: listAnswer.messageKey });
  }, [repo]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setBusy(true);
    setError(null);
    const answer = await repo.saveReference(draft);
    setBusy(false);
    if (!answer.ok) {
      setError(answer.messageKey);
      return;
    }
    setOpen(false);
    setDraft({ body: 'alpha_group', titleAr: '' });
    await load();
  };

  const exportCsv = async () => {
    setBusy(true);
    setError(null);
    const answer = await repo.exportCsv('references');
    setBusy(false);
    if (!answer.ok) {
      setError(answer.messageKey);
      return;
    }
    // The file is built by the server under the caller's permissions; the screen only hands it to the browser.
    const blob = new Blob([answer.data], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'official-references.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const approve = async (row: ReferenceSource) => {
    setBusy(true);
    setError(null);
    const answer = await repo.approveReference(row.id);
    setBusy(false);
    if (!answer.ok) setError(answer.messageKey);
    await load();
  };

  const locator = (row: ReferenceSource) => row.sourceUrl ?? row.documentPath ?? null;

  return (
    <section className="pl-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="pl-head">
        <div>
          <h1>{t('content.references.title')}</h1>
          <p className="pl-lede">{t('content.references.lede')}</p>
        </div>
        <div className="pl-actions">
          <button type="button" className="pl-ghost pl-btn" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={16} aria-hidden /> {t('content.board.refresh')}
          </button>
          <button type="button" className="pl-ghost pl-btn" onClick={() => void exportCsv()} disabled={busy}>
            <Download size={16} aria-hidden /> {t('content.references.export')}
          </button>
          {caps.manage && (
            <button type="button" className="pl-btn" onClick={() => setOpen((v) => !v)} disabled={busy}>
              <Plus size={16} aria-hidden /> {t('content.references.add')}
            </button>
          )}
        </div>
      </header>

      {error && <p className="pl-banner pl-bad" role="alert"><AlertTriangle size={16} aria-hidden /> {t(error)}</p>}

      {open && caps.manage && (
        <div className="pl-form">
          <label className="pl-field">
            <span>{t('content.references.body')}</span>
            <select className="pl-input" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}>
              {BODIES.map((body) => <option key={body} value={body}>{t(`content.references.bodies.${body}`)}</option>)}
            </select>
          </label>
          <label className="pl-field">
            <span>{t('content.references.name')}</span>
            <input className="pl-input" value={draft.titleAr} onChange={(e) => setDraft({ ...draft, titleAr: e.target.value })} />
          </label>
          <label className="pl-field">
            <span>{t('content.references.version')}</span>
            <input className="pl-input" value={draft.versionLabel ?? ''} onChange={(e) => setDraft({ ...draft, versionLabel: e.target.value })} />
          </label>
          <div className="pl-field">
            <DateField
              label={t('content.references.issuedOn')}
              value={draft.issuedOn ? `${draft.issuedOn}T00:00` : ''}
              onChange={(next: string) => setDraft({ ...draft, issuedOn: next ? next.slice(0, 10) : '' })}
            />
          </div>
          <label className="pl-field">
            <span>{t('content.references.url')}</span>
            <input className="pl-input" value={draft.sourceUrl ?? ''} onChange={(e) => setDraft({ ...draft, sourceUrl: e.target.value })} />
          </label>
          <div className="pl-actions">
            <button type="button" className="pl-btn" onClick={() => void save()} disabled={busy || draft.titleAr.trim() === ''}>
              {t('content.references.save')}
            </button>
          </div>
        </div>
      )}

      {rows.kind === 'loading' && <p className="pl-state">{t('content.states.loading')}</p>}
      {rows.kind === 'failed' && <p className="pl-banner pl-bad" role="alert">{t(rows.messageKey)}</p>}
      {rows.kind === 'ready' && rows.data.length === 0 && (
        <p className="pl-empty"><Link2 size={18} aria-hidden /> {t('content.references.empty')}</p>
      )}

      {rows.kind === 'ready' && rows.data.length > 0 && (
        <ul className="pl-queue">
          {rows.data.map((row) => (
            <li key={row.id} className="pl-queue-row">
              <div className="pl-queue-main">
                <h2>{row.titleAr}</h2>
                <p className="pl-meta">
                  {t(`content.references.bodies.${row.body}`)}
                  {row.versionLabel ? ` · ${row.versionLabel}` : ''}
                  {row.issuedOn ? ` · ${row.issuedOn}` : ''}
                  {` · ${t('content.references.citations', { count: row.citations })}`}
                </p>
                <p className={`pl-flag ${locator(row) ? 'pl-good-flag' : 'pl-bad-flag'}`}>
                  <Link2 size={14} aria-hidden />
                  {locator(row) ?? t('content.references.noLocator')}
                </p>
              </div>
              <div className="pl-queue-side">
                <span className={`pl-chip pl-status-${row.status === 'approved' ? 'published' : 'draft'}`}>
                  {t(`content.references.status.${row.status}`)}
                </span>
                {caps.approve && row.status === 'draft' && (
                  <button type="button" className="pl-btn" disabled={busy || !locator(row)} onClick={() => void approve(row)}>
                    <BadgeCheck size={15} aria-hidden /> {t('content.references.approve')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
