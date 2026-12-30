import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Archive, Check, RotateCcw, Store } from 'lucide-react';
import { getFinanceRepository, type FinanceCapabilities, type SupplierRow } from '../../core/finance';
import './expenses.css';

/**
 * The shops the money was paid to.
 *
 * A supplier is optional on an expense — a taxi receipt has no shop behind it — so this screen is a directory, not a
 * step in recording a purchase. A shop that has purchases behind it cannot be retired: the refusal says how many, and
 * the reason is that retiring it would leave those purchases pointing at a name no form offers any more.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; suppliers: SupplierRow[]; capabilities: FinanceCapabilities };

interface Draft {
  code: string;
  nameAr: string;
  nameEn: string;
  phone: string;
  contactName: string;
  notes: string;
}

const EMPTY: Draft = { code: '', nameAr: '', nameEn: '', phone: '', contactName: '', notes: '' };

export function Suppliers() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getFinanceRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [includeArchived, setIncludeArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'finance.states.not_configured', reason: 'not_configured' });
      return;
    }
    const capabilities = await guard(() => repo.capabilities(), () => setLoad({ kind: 'failed', messageKey: 'finance.states.error', reason: 'error' }));
    if (!capabilities) return;;
    if (!capabilities.ok) {
      setLoad({ kind: 'failed', messageKey: capabilities.messageKey, reason: capabilities.reason });
      return;
    }
    if (!capabilities.data.view) {
      setLoad({ kind: 'failed', messageKey: 'finance.states.forbidden', reason: 'forbidden' });
      return;
    }
    const suppliers = await guard(() => repo.suppliers({ includeArchived, query }), () => setLoad({ kind: 'failed', messageKey: 'finance.states.error', reason: 'error' }));
    if (!suppliers) return;;
    if (!suppliers.ok) {
      setLoad({ kind: 'failed', messageKey: suppliers.messageKey, reason: suppliers.reason });
      return;
    }
    setLoad({ kind: 'ready', suppliers: suppliers.data, capabilities: capabilities.data });
  }, [repo, includeArchived, query]);

  useEffect(() => {
    void read();
  }, [read]);

  const startNew = () => {
    setDraft(EMPTY);
    setEditing(null);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const startEdit = (supplier: SupplierRow) => {
    setDraft({
      code: supplier.code,
      nameAr: supplier.nameAr,
      nameEn: supplier.nameEn ?? '',
      phone: supplier.phone ?? '',
      contactName: supplier.contactName ?? '',
      notes: supplier.notes ?? '',
    });
    setEditing(supplier.supplierId);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveSupplier(
      {
        code: draft.code.trim(),
        nameAr: draft.nameAr.trim(),
        nameEn: draft.nameEn.trim() === '' ? null : draft.nameEn.trim(),
        phone: draft.phone.trim() === '' ? null : draft.phone.trim(),
        contactName: draft.contactName.trim() === '' ? null : draft.contactName.trim(),
        notes: draft.notes.trim() === '' ? null : draft.notes.trim(),
      },
      editing,
    );
    setBusy(false);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`finance.problem.${result.refusal.code}`, result.refusal.params)
          : t(`finance.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
      );
      return;
    }
    setFormOpen(false);
    setEditing(null);
    setNotice(editing === null ? t('finance.notices.supplierAdded') : t('finance.notices.supplierUpdated'));
    await read();
  };

  const archive = async (supplier: SupplierRow) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.archiveSupplier(supplier.supplierId, !supplier.archived);
    setBusy(false);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`finance.problem.${result.refusal.code}`, result.refusal.params)
          : t('finance.states.error'),
      );
      return;
    }
    setNotice(supplier.archived ? t('finance.notices.supplierRestored') : t('finance.notices.supplierRetired'));
    await read();
  };

  if (load.kind === 'loading') return <p className="fn-empty">{t('finance.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="fn-page">
        <h1 className="fn-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('finance.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { suppliers, capabilities } = load;

  return (
    <div className="fn-page">
      <header>
        <p className="fn-eyebrow">{t('finance.eyebrow')}</p>
        <h1 className="fn-title">{t('finance.suppliers.title')}</h1>
        <p className="fn-sub">{t('finance.suppliers.subtitle')}</p>
      </header>

      {problem && <p className="fn-problem">{problem}</p>}
      {notice && (
        <p className="fn-saved">
          <Check size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      <section className="fn-card">
        <div className="fn-bar">
          <span className="fn-count fn-count--strong">{t('finance.supplierCount', { count: suppliers.length })}</span>
          <input
            className="as-input fn-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('finance.suppliers.search')}
            aria-label={t('finance.suppliers.search')}
          />
          <span className="fn-bar__spacer" />
          <label className="as-check">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            {t('finance.suppliers.includeRetired')}
          </label>
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={startNew}>
              <Store size={14} aria-hidden="true" /> {t('finance.suppliers.new')}
            </button>
          )}
        </div>

        {formOpen && (
          <div className="fn-form" aria-label={editing ? t('finance.suppliers.editTitle') : t('finance.suppliers.newTitle')}>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-sup-code">{t('finance.suppliers.fields.code')}</label>
              <input
                id="fn-sup-code"
                className="as-input"
                dir="ltr"
                value={draft.code}
                onChange={(event) => setDraft({ ...draft, code: event.target.value })}
                placeholder="el-nour"
              />
            </div>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-sup-name-ar">{t('finance.suppliers.fields.nameAr')}</label>
              <input
                id="fn-sup-name-ar"
                className="as-input"
                value={draft.nameAr}
                onChange={(event) => setDraft({ ...draft, nameAr: event.target.value })}
              />
            </div>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-sup-name-en">{t('finance.suppliers.fields.nameEn')}</label>
              <input
                id="fn-sup-name-en"
                className="as-input"
                dir="ltr"
                value={draft.nameEn}
                onChange={(event) => setDraft({ ...draft, nameEn: event.target.value })}
              />
            </div>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-sup-phone">{t('finance.suppliers.fields.phone')}</label>
              <input
                id="fn-sup-phone"
                className="as-input"
                dir="ltr"
                inputMode="tel"
                value={draft.phone}
                onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
              />
            </div>
            <div className="fn-field">
              <label className="fn-label" htmlFor="fn-sup-contact">{t('finance.suppliers.fields.contactName')}</label>
              <input
                id="fn-sup-contact"
                className="as-input"
                value={draft.contactName}
                onChange={(event) => setDraft({ ...draft, contactName: event.target.value })}
              />
            </div>
            <div className="fn-field fn-field--wide">
              <label className="fn-label" htmlFor="fn-sup-notes">{t('finance.suppliers.fields.notes')}</label>
              <input
                id="fn-sup-notes"
                className="as-input"
                value={draft.notes}
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              />
            </div>
            <div className="fn-actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy}>
                {busy ? t('finance.saving') : t('finance.save')}
              </button>
              <button
                type="button"
                className="as-btn"
                onClick={() => {
                  setFormOpen(false);
                  setEditing(null);
                }}
                disabled={busy}
              >
                {t('finance.cancel')}
              </button>
            </div>
          </div>
        )}

        {suppliers.length === 0 ? (
          <p className="fn-empty">{t('finance.suppliers.empty')}</p>
        ) : (
          <table className="fn-table">
            <thead>
              <tr>
                <th scope="col">{t('finance.suppliers.fields.code')}</th>
                <th scope="col">{t('finance.suppliers.fields.nameAr')}</th>
                <th scope="col">{t('finance.suppliers.fields.phone')}</th>
                <th scope="col">{t('finance.suppliers.fields.contactName')}</th>
                <th scope="col">{t('finance.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((supplier) => (
                <tr key={supplier.supplierId} data-removed={supplier.archived ? 'true' : 'false'}>
                  <td data-label={t('finance.suppliers.fields.code')}>
                    <span className="fn-code" dir="ltr">{supplier.code}</span>
                  </td>
                  <td data-label={t('finance.suppliers.fields.nameAr')}>
                    <span className="fn-name">{arabic ? supplier.nameAr : (supplier.nameEn ?? supplier.nameAr)}</span>
                    {supplier.archived && <span className="as-badge as-badge--plain"> {t('finance.retired')}</span>}
                  </td>
                  <td data-label={t('finance.suppliers.fields.phone')}>
                    <span dir="ltr">{supplier.phone ?? '—'}</span>
                  </td>
                  <td data-label={t('finance.suppliers.fields.contactName')}>{supplier.contactName ?? '—'}</td>
                  <td data-label={t('finance.columns.actions')}>
                    <div className="fn-row-actions">
                      {capabilities.update && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => startEdit(supplier)} disabled={busy}>
                          {t('finance.edit')}
                        </button>
                      )}
                      {capabilities.update && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => void archive(supplier)} disabled={busy}>
                          {supplier.archived ? (
                            <>
                              <RotateCcw size={13} aria-hidden="true" /> {t('finance.restore')}
                            </>
                          ) : (
                            <>
                              <Archive size={13} aria-hidden="true" /> {t('finance.suppliers.retire')}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
