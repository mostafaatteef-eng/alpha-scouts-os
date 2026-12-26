import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { EyeOff, ImagePlus, Send } from 'lucide-react';
import { getMediaRepository, type MediaDraft, type MediaKind, type MediaRow } from '../../core/media';
import './media.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: MediaRow[]; canCreate: boolean; canApprove: boolean };

const CONSENT_BASES = ['organization_owner', 'guardian_written', 'staff_release'] as const;
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Media publications.
 *
 * The list is every picture the organisation has prepared for the public page, with the consent that
 * allows publishing it. A row is not public because it exists here: it is public because it is published,
 * and publishing is refused by the database until a consent is recorded. Unpublishing asks for a reason,
 * because a photograph taken down without one cannot be explained later.
 *
 * Every upload is re-encoded in the browser before it is stored, which removes EXIF and GPS. The record
 * keeps the file's path, never the file.
 */
export function Media() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getMediaRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [unpublishing, setUnpublishing] = useState<MediaRow | null>(null);
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<Omit<MediaDraft, 'storagePath'>>({
    kind: 'image' as MediaKind,
    titleAr: '',
    titleEn: '',
    descriptionAr: '',
    descriptionEn: '',
    altAr: '',
    altEn: '',
    displayOrder: 100,
    consentBasis: 'organization_owner',
    consentGivenBy: '',
    consentRecordedOn: today(),
  });

  const load = useCallback(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.loadAdmin().then((result) => {
      if (!alive) return;
      setState(
        result.ok
          ? { kind: 'ready', rows: result.rows, canCreate: result.canCreate, canApprove: result.canApprove }
          : { kind: 'failed', messageKey: result.messageKey },
      );
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  useEffect(() => load(), [load]);

  const name = (ar: string, en: string | null) => (arabic ? ar : (en ?? ar));

  const run = async (fn: () => Promise<{ ok: boolean; message?: string }>) => {
    setBusy(true);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      const key = result.message ?? 'media.writes.error';
      // A message from the repository is a key; a message from the server is prose. Show whichever it is.
      const translated = t(key);
      setProblem(translated === key ? key : translated);
      return false;
    }
    setProblem(null);
    return true;
  };

  const submit = async () => {
    if (!file) {
      setProblem(t('media.errors.file'));
      return;
    }
    if (!draft.titleAr.trim()) {
      setProblem(t('media.errors.title'));
      return;
    }
    const uploaded = await repo.upload(file);
    if (!uploaded.ok) {
      setProblem(t(uploaded.message) === uploaded.message ? uploaded.message : t(uploaded.message));
      return;
    }
    const saved = await run(() =>
      repo.create({
        ...draft,
        storagePath: uploaded.storagePath,
        byteSize: uploaded.byteSize,
        contentSha256: uploaded.contentSha256,
      }),
    );
    if (!saved) return;
    setNotice(t('media.notices.saved'));
    setShowForm(false);
    setFile(null);
    setDraft((d) => ({ ...d, titleAr: '', titleEn: '', descriptionAr: '', descriptionEn: '', altAr: '', altEn: '' }));
    load();
  };

  const publish = (row: MediaRow) =>
    run(async () => {
      const result = await repo.publish(row);
      if (result.ok) load();
      return result.ok ? { ok: true } : { ok: false, message: result.message };
    });

  const unpublish = async () => {
    if (!unpublishing) return;
    const done = await run(async () => {
      const result = await repo.unpublish(unpublishing, reason);
      return result.ok ? { ok: true } : { ok: false, message: result.message };
    });
    if (!done) return;
    setUnpublishing(null);
    setReason('');
    load();
  };

  if (state.kind === 'loading') return <p className="md-state">{t('media.states.loading')}</p>;
  if (state.kind === 'failed') {
    return (
      <div className="md-state md-state--card">
        <h1>{t(state.messageKey)}</h1>
        {state.messageKey === 'media.states.noSession' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('media.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { rows, canCreate, canApprove } = state;
  const published = rows.filter((r) => r.status === 'published').length;

  return (
    <div className="md-page">
      <div className="md-head">
        <p className="md-eyebrow">{t('media.eyebrow')}</p>
        <h1 className="md-title">
          <span className="md-title__gold">{t('media.title')}</span>
          <span className="md-title__sub">{t('media.subtitle')}</span>
        </h1>
      </div>

      <div className="md-toolbar">
        <p className="md-count">{t('media.counts', { published, total: rows.length })}</p>
        {canCreate && (
          <button type="button" className="as-btn as-btn--primary md-add" onClick={() => setShowForm((v) => !v)}>
            <ImagePlus size={16} /> {t('media.upload')}
          </button>
        )}
      </div>

      {!canApprove && <p className="md-readonly">{t('media.readOnly')}</p>}
      {problem && <p className="md-problem">{problem}</p>}
      {notice && <p className="md-notice">{notice}</p>}

      {showForm && canCreate && (
        <form
          className="md-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <h2 className="md-form__title">{t('media.form.title')}</h2>
          <p className="md-form__hint">{t('media.form.stripHint')}</p>
          <div className="md-form__grid">
            <label className="md-field md-field--wide">
              <span>{t('media.form.file')}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <label className="md-field">
              <span>{t('media.form.titleAr')}</span>
              <input value={draft.titleAr} onChange={(e) => setDraft({ ...draft, titleAr: e.target.value })} required />
            </label>
            <label className="md-field">
              <span>{t('media.form.titleEn')}</span>
              <input dir="ltr" value={draft.titleEn} onChange={(e) => setDraft({ ...draft, titleEn: e.target.value })} />
            </label>
            <label className="md-field">
              <span>{t('media.form.descriptionAr')}</span>
              <input value={draft.descriptionAr} onChange={(e) => setDraft({ ...draft, descriptionAr: e.target.value })} />
            </label>
            <label className="md-field">
              <span>{t('media.form.descriptionEn')}</span>
              <input dir="ltr" value={draft.descriptionEn} onChange={(e) => setDraft({ ...draft, descriptionEn: e.target.value })} />
            </label>
            <label className="md-field">
              <span>{t('media.form.altAr')}</span>
              <input value={draft.altAr} onChange={(e) => setDraft({ ...draft, altAr: e.target.value })} />
            </label>
            <label className="md-field">
              <span>{t('media.form.kind')}</span>
              <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as MediaKind })}>
                <option value="image">{t('media.kinds.image')}</option>
                <option value="poster">{t('media.kinds.poster')}</option>
              </select>
            </label>
            <label className="md-field">
              <span>{t('media.form.order')}</span>
              <input
                type="number"
                dir="ltr"
                value={draft.displayOrder}
                onChange={(e) => setDraft({ ...draft, displayOrder: Number(e.target.value) || 100 })}
              />
            </label>
            <label className="md-field">
              <span>{t('media.form.consentBasis')}</span>
              <select value={draft.consentBasis} onChange={(e) => setDraft({ ...draft, consentBasis: e.target.value })}>
                {CONSENT_BASES.map((basis) => (
                  <option key={basis} value={basis}>
                    {t(`media.consent.${basis}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="md-field">
              <span>{t('media.form.consentGivenBy')}</span>
              <input value={draft.consentGivenBy} onChange={(e) => setDraft({ ...draft, consentGivenBy: e.target.value })} />
            </label>
            <label className="md-field">
              <span>{t('media.form.consentRecordedOn')}</span>
              <input
                dir="ltr"
                value={draft.consentRecordedOn}
                placeholder="2026-12-26"
                pattern="\d{4}-\d{2}-\d{2}"
                onChange={(e) => setDraft({ ...draft, consentRecordedOn: e.target.value })}
              />
            </label>
          </div>
          <div className="md-form__buttons">
            <button type="button" className="as-btn" onClick={() => setShowForm(false)}>
              {t('media.form.cancel')}
            </button>
            <button type="submit" className="as-btn as-btn--primary" disabled={busy}>
              {busy ? t('media.form.saving') : t('media.form.save')}
            </button>
          </div>
        </form>
      )}

      {rows.length === 0 ? (
        <p className="md-empty">{t('media.empty')}</p>
      ) : (
        <div className="md-card">
          <table className="md-table">
            <thead>
              <tr>
                <th>{t('media.table.image')}</th>
                <th>{t('media.table.title')}</th>
                <th>{t('media.table.kind')}</th>
                <th>{t('media.table.order')}</th>
                <th>{t('media.table.status')}</th>
                <th>{t('media.table.consent')}</th>
                <th className="md-table__action">{t('media.table.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={row.status === 'published' ? '' : 'is-draft'}>
                  <td>
                    {row.publicUrl ? (
                      <img className="md-thumb" src={row.publicUrl} alt={name(row.altAr, row.altEn)} loading="lazy" />
                    ) : (
                      // A draft has an original in the private bucket and no public copy yet, so there is no
                      // picture to show here — an empty <img> would be a broken one.
                      <span className="md-thumb md-thumb--empty">{t('media.table.notPublicYet')}</span>
                    )}
                  </td>
                  <td>
                    <span className="md-table__name">{name(row.titleAr, row.titleEn)}</span>
                    {row.status === 'unpublished' && row.unpublishedReason && (
                      <span className="md-table__reason">{row.unpublishedReason}</span>
                    )}
                  </td>
                  <td>{t(`media.kinds.${row.kind}`)}</td>
                  <td className="md-table__num">{row.displayOrder}</td>
                  <td>
                    <span className={`md-chip md-chip--${row.status}`}>{t(`media.status.${row.status}`)}</span>
                  </td>
                  <td className="md-table__consent">
                    {row.consentGivenBy ? (
                      <>
                        <span>{row.consentGivenBy}</span>
                        <span className="md-table__date" dir="ltr">
                          {row.consentRecordedOn}
                        </span>
                      </>
                    ) : (
                      <span className="md-table__missing">{t('media.consent.missing')}</span>
                    )}
                  </td>
                  <td className="md-table__action">
                    {canApprove && row.status !== 'published' && (
                      <button type="button" className="as-btn as-btn--small" disabled={busy} onClick={() => void publish(row)}>
                        <Send size={14} /> {t('media.actions.publish')}
                      </button>
                    )}
                    {canApprove && row.status === 'published' && (
                      <button
                        type="button"
                        className="as-btn as-btn--small"
                        onClick={() => {
                          setUnpublishing(row);
                          setReason('');
                        }}
                      >
                        <EyeOff size={14} /> {t('media.actions.unpublish')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {unpublishing && (
        <div className="md-dialog" role="dialog" aria-modal="true">
          <div className="md-dialog__panel">
            <h2 className="md-dialog__title">{t('media.unpublish.title')}</h2>
            <p className="md-dialog__body">{t('media.unpublish.body', { title: name(unpublishing.titleAr, unpublishing.titleEn) })}</p>
            <label className="md-field">
              <span>{t('media.unpublish.reason')}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            </label>
            <div className="md-form__buttons">
              <button type="button" className="as-btn" onClick={() => setUnpublishing(null)}>
                {t('media.unpublish.cancel')}
              </button>
              <button type="button" className="as-btn as-btn--primary" disabled={busy || !reason.trim()} onClick={() => void unpublish()}>
                {t('media.unpublish.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
