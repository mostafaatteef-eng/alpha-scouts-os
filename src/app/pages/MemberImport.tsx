import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, Download, FileSpreadsheet, Undo2 } from 'lucide-react';
import {
  REQUIRED_COLUMNS,
  getImportRepository,
  readFile,
  type ImportBatch,
  type ImportMode,
  type ImportPreview,
  type ImportProblem,
  type ImportResult,
  type ImportRow,
  type ParsedFile,
} from '../../core/import';
import { formatDateTime, formatNumber } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './member-import.css';
import { guard } from '../guard';

/**
 * Importing members from a sheet.
 *
 * The order on this screen is the order the server enforces: read the file, look at what would happen (nothing is
 * written), then press the button. The file never leaves the browser — it is parsed here and the rows travel as JSON —
 * and the whole file goes in or none of it does, because a half-imported roster is a roster nobody can trust.
 *
 * The choice of what the file is about is explicit. A sheet of people already in a unit and a sheet of people who have
 * applied are the same columns and different records, and guessing which one it is would write the wrong status into
 * every row.
 */
type Stage = 'choose' | 'preview' | 'done';

export function MemberImport() {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const repo = getImportRepository();

  const [mode, setMode] = useState<ImportMode>('active');
  const [stage, setStage] = useState<Stage>('choose');
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const rows: ImportRow[] = useMemo(() => file?.rows ?? [], [file]);

  const readBatches = useCallback(async () => {
    const result = await guard(() => repo.batches(), () => {});
    if (!result) return;
    if (result.ok) setBatches(result.data);
  }, [repo]);

  useEffect(() => {
    void readBatches();
  }, [readBatches]);

  /** The database answers with a code and its parameters; the Arabic sentence is written here. */
  const problemText = (problem: ImportProblem) => {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(problem.params ?? {})) {
      params[key] = value ?? t('import.emptyCode');
    }
    return t(`import.problem.${problem.code}`, params);
  };

  const choose = async (chosen: File | null) => {
    setFileName(chosen?.name ?? null);
    if (!chosen) return;
    setProblem(null);
    setPreview(null);
    setResult(null);
    setBusy(true);
    let read: Awaited<ReturnType<typeof readFile>>;
    try {
      read = await readFile(chosen);
    } catch {
      setBusy(false);
      setFile(null);
      setProblem(t('import.errors.unreadable'));
      return;
    }
    setBusy(false);
    if (!read.ok) {
      setFile(null);
      setProblem(t(read.message));
      return;
    }
    setFile(read.file);
    if (read.file.missing.length > 0) {
      setProblem(t('import.errors.missingColumns', { columns: read.file.missing.join(', ') }));
      return;
    }
    const looked = await repo.preview(read.file.rows, mode);
    if (!looked.ok) {
      setProblem(t(looked.messageKey));
      return;
    }
    setPreview(looked.data);
    setStage('preview');
  };

  /** The same file under the other answer: the preview is asked again, so the counts on the screen follow the choice. */
  const rePreview = async (nextMode: ImportMode) => {
    if (!file) return;
    setBusy(true);
    const looked = await repo.preview(file.rows, nextMode);
    setBusy(false);
    if (looked.ok) setPreview(looked.data);
    else setProblem(t(looked.messageKey));
  };

  const commit = async () => {
    if (!file || !preview || preview.invalid > 0 || preview.valid === 0) return;
    setBusy(true);
    setProblem(null);
    const written = await repo.commit(file.rows, mode, '');
    setBusy(false);
    if (!written.ok) {
      setProblem(t(written.messageKey));
      return;
    }
    setResult(written.data);
    setStage('done');
    await readBatches();
  };

  const undo = async (importId: string) => {
    setBusy(true);
    const undone = await repo.undo(importId);
    setBusy(false);
    if (!undone.ok) {
      setProblem(t(undone.messageKey));
      return;
    }
    setProblem(null);
    await readBatches();
  };

  return (
    <div className="mi-page">
      <header className="mi-head">
        <p className="mi-eyebrow">{t('import.eyebrow')}</p>
        <h1 className="mi-title">{t('import.title')}</h1>
        <p className="mi-sub">{t('import.subtitle')}</p>
      </header>

      {problem && (
        <p className="mi-problem" role="alert">
          <AlertTriangle size={14} aria-hidden="true" /> {problem}
        </p>
      )}

      {stage !== 'done' && (
        <section className="mi-card">
          <h2 className="mi-card__title">{t('import.modeTitle')}</h2>
          <p className="mi-hint">{t('import.modeHint')}</p>
          <div className="mi-modes" role="radiogroup" aria-label={t('import.modeTitle')}>
            {(['active', 'applicant'] as ImportMode[]).map((option) => (
              <label key={option} className={`mi-mode${mode === option ? ' is-on' : ''}`}>
                <input
                  className="mi-mode__input"
                  type="radio"
                  name="import-mode"
                  value={option}
                  checked={mode === option}
                  onChange={() => {
                    setMode(option);
                    void rePreview(option);
                  }}
                />
                <span className="mi-mode__title">{t(`import.modes.${option}`)}</span>
                <span className="mi-mode__note">{t(`import.modes.${option}Note`)}</span>
              </label>
            ))}
          </div>
          <p className="mi-hint">{t('import.modeOverrides')}</p>

          {/* The template the owner asked for (2026-12-28 2:19 PM): the column names the validator reads, in a file a
              person can fill in. It is the same list `REQUIRED_COLUMNS`/`IMPORT_COLUMNS` holds — the file is generated
              from nothing else, and a test fails if the two ever drift apart. */}
          <div className="mi-template">
            <div>
              <h3 className="mi-card__title">{t('import.template.title')}</h3>
              <p className="mi-hint">{t('import.template.hint')}</p>
            </div>
            <a
              className="as-btn"
              href={`${import.meta.env.BASE_URL}templates/member-import-template.csv`}
              download={t('import.template.fileName')}
            >
              <Download size={14} aria-hidden="true" /> {t('import.template.download')}
            </a>
          </div>

          <label className="mi-file">
            <FileSpreadsheet size={16} aria-hidden="true" />
            <span>{busy ? t('import.reading') : t('import.pickFile')}</span>
            <input
              className="mi-file__input"
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => void choose(event.target.files?.[0] ?? null)}
              disabled={busy}
            />
          </label>
          {fileName && (
            <p className="mi-hint mi-file__name" dir="ltr">
              {fileName}
            </p>
          )}
          <p className="mi-hint">{t('import.fileHint')}</p>
        </section>
      )}

      {preview && stage === 'preview' && (
        <section className="mi-card" aria-label={t('import.previewTitle')}>
          <div className="mi-bar">
            <h2 className="mi-card__title">{t('import.previewTitle')}</h2>
            <span className="mi-count">{t('import.rowCount', { count: preview.rows })}</span>
            <span className="mi-count mi-count--ok">{t('import.validCount', { count: preview.valid })}</span>
            <span className={`mi-count${preview.invalid > 0 ? ' mi-count--bad' : ''}`}>
              {t('import.invalidCount', { count: preview.invalid })}
            </span>
          </div>

          {preview.invalid > 0 ? (
            <ul className="mi-problems">
              {preview.errors.slice(0, 50).map((row) => (
                <li key={row.row}>
                  <span className="mi-problems__row">{t('import.rowNumber', { row: formatNumber(row.row) })}</span>
                  <span>{row.problems.map(problemText).join(' · ')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mi-ok">
              <Check size={14} aria-hidden="true" /> {t('import.allValid')}
            </p>
          )}

          <div className="mi-status">
            {Object.entries(preview.statusCounts)
              .filter(([, count]) => count > 0)
              .map(([status, count]) => (
                <span key={status} className="mi-chip">
                  {t(`import.status.${status}`, { defaultValue: status })}: {formatNumber(count)}
                </span>
              ))}
          </div>

          <div className="mi-actions">
            <button type="button" className="as-btn" onClick={() => { setPreview(null); setFile(null); setStage('choose'); }} disabled={busy}>
              {t('import.chooseAnother')}
            </button>
            <button
              type="button"
              className="as-btn as-btn--primary"
              onClick={() => void commit()}
              disabled={busy || preview.invalid > 0 || preview.valid === 0}
            >
              {busy ? t('import.writing') : t('import.commit')}
            </button>
          </div>
          <p className="mi-hint">{t('import.nothingWritten')}</p>
        </section>
      )}

      {stage === 'done' && result && (
        <section className="mi-card mi-card--done">
          <h2 className="mi-card__title">{t('import.doneTitle')}</h2>
          <p className="mi-ok">
            <Check size={14} aria-hidden="true" />{' '}
            {/* Two counters, each written in its six Arabic forms: «3 أعضاء اتسجلوا، وولي أمر واحد». */}
            {t('import.doneMembers', { count: result.inserted })}
            {t('import.doneGuardians', { count: result.guardians })}
          </p>
          <p className="mi-hint">{t('import.importId', { id: result.importId })}</p>
          <div className="mi-actions">
            <button type="button" className="as-btn" onClick={() => { setStage('choose'); setFile(null); setPreview(null); setResult(null); }}>
              {t('import.anotherFile')}
            </button>
            <Link className="as-btn as-btn--primary" to={`${base}/members`}>
              {t('import.goToRegistry')}
            </Link>
          </div>
        </section>
      )}

      <section className="mi-card" aria-label={t('import.batchesTitle')}>
        <h2 className="mi-card__title">{t('import.batchesTitle')}</h2>
        {batches.length === 0 ? (
          <p className="mi-hint">{t('import.noBatches')}</p>
        ) : (
          <ul className="mi-batches">
            {batches.map((batch) => (
              <li key={batch.importId} className="mi-batch">
                <span className="mi-batch__when" dir="ltr">{formatDateTime(batch.createdAt, arabic ? 'ar' : 'en')}</span>
                <span className="mi-batch__count">{t('import.batchRows', { count: batch.insertedCount })}</span>
                <code className="mi-batch__id" dir="ltr">{batch.importId.slice(0, 8)}</code>
                {batch.status === 'undone' ? (
                  <span className="mi-chip mi-chip--muted">{t('import.undone')}</span>
                ) : (
                  <button type="button" className="as-btn as-btn--sm" onClick={() => void undo(batch.importId)} disabled={busy}>
                    <Undo2 size={13} aria-hidden="true" /> {t('import.undo')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mi-hint">{t('import.undoHint')}</p>
      </section>

      <p className="mi-hint">
        <Link className="mi-link" to={`${base}/members`}>{t('import.backToRegistry')}</Link>
      </p>
    </div>
  );
}
