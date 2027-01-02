import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Download, FileSpreadsheet, Upload } from 'lucide-react';
import {
  PLAN_KINDS,
  getPlansRepository,
  planTemplateCsv,
  readPlanFile,
  type ParsedPlan,
  type PlanKind,
  type PlanRecord,
  type PlanRow,
  type PlanUnit,
} from '../../core/plans';
import { formatDate, formatNumber, formatTime } from '../../core/format';
import { UnitPicker } from '../components/UnitPicker';
import { useAreaBase } from '../portalBase';
import './plans.css';

/**
 * The leader's plan: the unit's meetings, activities and camps, uploaded from the sheet the group already keeps.
 *
 * What this screen refuses to do:
 *
 *  * it does not create meetings or activities from a plan. A plan row is an intention (0265), and a plan that quietly
 *    filled the register with evenings nobody held is the fake data this project forbids.
 *  * it does not save a file it could not read in full without saying so. Every line that cannot become a row is named
 *    with its number and its reason before the button is pressed, and only the readable lines are sent.
 *  * it does not hide the stored plan behind the upload. The plan that is in force is drawn under the box, with the
 *    person who uploaded it, because a replacement is a decision about somebody's commitment.
 */
type UnitsLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; units: PlanUnit[] };

type StoredLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: PlanRecord[] };

export function LeaderPlans() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const base = useAreaBase();
  const repo = getPlansRepository();

  const [units, setUnits] = useState<UnitsLoad>({ kind: 'loading' });
  const [unitId, setUnitId] = useState('');
  const [stored, setStored] = useState<StoredLoad>({ kind: 'loading' });
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedPlan | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);

  const readUnits = useCallback(async () => {
    if (!repo.isConfigured) {
      setUnits({ kind: 'failed', messageKey: 'plans.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.units(), () => setUnits({ kind: 'failed', messageKey: 'plans.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setUnits({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setUnits({ kind: 'ready', units: result.data });
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void readUnits();
  }, [readUnits]);

  const readStored = useCallback(
    async (unit: string) => {
      if (!unit) return;
      setStored({ kind: 'loading' });
      const result = await guard(() => repo.rows(unit), () => setStored({ kind: 'failed', messageKey: 'plans.states.error' }));
      if (!result) return;
      if (!result.ok) {
        setStored({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setStored({ kind: 'ready', rows: result.data });
    },
    [repo],
  );

  useEffect(() => {
    void readStored(unitId);
  }, [readStored, unitId]);

  // A different unit is a different plan: the file that was read for the previous one is not carried over.
  useEffect(() => {
    setParsed(null);
    setFileName(null);
    setParseError(null);
    setSaved(null);
    setProblem(null);
  }, [unitId]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setParseError(null);
    setParsed(null);
    setSaved(null);
    setProblem(null);
    const result = await readPlanFile(file);
    setReading(false);
    setFileName(file.name);
    if (!result.ok) {
      setParseError(t(result.messageKey));
      return;
    }
    setParsed(result.plan);
  };

  /**
   * The template is built here rather than fetched: a leader who opened the screen has the file, whatever the connection
   * is doing. Its columns are the reader's columns in the reader's order, so filling it in and uploading it back is one
   * step, not a lesson.
   */
  const downloadTemplate = () => {
    const file = new Blob([planTemplateCsv()], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = t('plans.templateFile');
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const save = async () => {
    if (!parsed || parsed.rows.length === 0 || busy) return;
    setBusy(true);
    setProblem(null);
    setSaved(null);
    const result = await repo.save(unitId, parsed.rows as PlanRow[]);
    setBusy(false);
    if (!result.ok) {
      if ('problem' in result) {
        const code = result.problem.code;
        const known = ['plan_unit_unknown', 'plan_missing', 'plan_rows_invalid', 'plan_too_long', 'plan_kind_invalid', 'plan_title_required', 'plan_date_invalid', 'plan_span_invalid', 'forbidden'];
        setProblem(known.includes(code) ? t(`plans.problem.${code}`, result.problem.params) : t('plans.problem.error'));
        return;
      }
      setProblem(t(result.messageKey));
      return;
    }
    setSaved(result.rows);
    setParsed(null);
    setFileName(null);
    await readStored(unitId);
  };

  if (units.kind === 'loading') return <p className="pl-state">{t('plans.states.loading')}</p>;
  if (units.kind === 'failed') {
    return (
      <div className="pl-state pl-state--card">
        <h1>{t(units.messageKey)}</h1>
        {units.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('plans.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }
  if (units.units.length === 0) {
    return (
      <div className="pl-state pl-state--card">
        <h1>{t('plans.title')}</h1>
        <p className="pl-empty">{t('plans.noUnit')}</p>
      </div>
    );
  }

  const counts = (rows: { kind: PlanKind }[]) => ({
    meeting: rows.filter((row) => row.kind === 'meeting').length,
    activity: rows.filter((row) => row.kind === 'activity').length,
    camp: rows.filter((row) => row.kind === 'camp').length,
  });
  const previewCounts = parsed ? counts(parsed.rows) : null;
  const storedRows = stored.kind === 'ready' ? stored.rows : [];

  return (
    <div className="pl-page">
      <header className="pl-head">
        <p className="pl-eyebrow">{t('plans.eyebrow')}</p>
        <h1 className="pl-title">{t('plans.title')}</h1>
        <p className="pl-hint">{t('plans.hint')}</p>
      </header>

      <div className="pl-toolbar">
        <UnitPicker label={t('plans.unit')} units={units.units} value={unitId} onChange={setUnitId} />
        <button type="button" className="as-btn" onClick={downloadTemplate}>
          <Download size={14} aria-hidden="true" /> {t('plans.template')}
        </button>
      </div>

      {problem && <p className="pl-problem">{problem}</p>}
      {saved !== null && (
        <p className="pl-notice">
          <Check size={14} aria-hidden="true" /> {t('plans.saved')}{' '}
          <span className="pl-notice__count">{t('plans.savedRows', { count: saved })}</span>
        </p>
      )}

      <section className="pl-card" aria-label={t('plans.uploadTitle')}>
        <div className="pl-card__head">
          <h2 className="pl-card__title">{t('plans.uploadTitle')}</h2>
          <span className="pl-chip">{t('plans.replaceNotice')}</span>
        </div>

        <label className="pl-file">
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="pl-file__input"
            onChange={(event) => void choose(event.target.files?.[0])}
            disabled={reading || busy}
          />
          <span className="pl-file__button">
            <Upload size={14} aria-hidden="true" /> {t('plans.choose')}
          </span>
          <span className="pl-file__name">{fileName ?? t('plans.noFile')}</span>
        </label>
        <p className="pl-hint">{t('plans.columnsHint')}</p>
        {reading && <p className="pl-hint">{t('plans.reading')}</p>}
        {parseError && <p className="pl-problem">{parseError}</p>}

        {parsed && previewCounts && (
          <div className="pl-preview">
            <p className="pl-preview__counts">
              <span className="pl-chip">{t('plans.count.meetings', { count: previewCounts.meeting })}</span>
              <span className="pl-chip">{t('plans.count.activities', { count: previewCounts.activity })}</span>
              <span className="pl-chip">{t('plans.count.camps', { count: previewCounts.camp })}</span>
            </p>

            {parsed.problems.length > 0 && (
              <div className="pl-lines">
                <p className="pl-lines__title">{t('plans.linesTitle')}</p>
                <ul className="pl-lines__list">
                  {parsed.problems.map((line) => (
                    <li key={`${line.line}-${line.reason}`}>
                      {t('plans.lineProblem', { line: formatNumber(line.line), reason: t(`plans.line.${line.reason}`) })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {parsed.blank > 0 && <p className="pl-hint">{t('plans.blankLines', { count: parsed.blank })}</p>}

            {parsed.rows.length > 0 ? (
              <>
                <table className="pl-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('plans.column.kind')}</th>
                      <th scope="col">{t('plans.column.title')}</th>
                      <th scope="col">{t('plans.column.date')}</th>
                      <th scope="col">{t('plans.column.ends')}</th>
                      <th scope="col">{t('plans.column.place')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.map((row, index) => (
                      <tr key={`${row.scheduledOn}-${row.titleAr}-${index}`}>
                        <td>
                          <span className="pl-kind" data-kind={row.kind}>
                            {t(`plans.kind.${row.kind}`)}
                          </span>
                        </td>
                        <td>{row.titleAr}</td>
                        <td dir="ltr">{formatDate(row.scheduledOn, arabic ? 'ar' : 'en')}</td>
                        <td dir="ltr">{row.endsOn ? formatDate(row.endsOn, arabic ? 'ar' : 'en') : '—'}</td>
                        <td>{row.place ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="pl-actions">
                  <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy}>
                    {busy ? t('plans.saving') : t('plans.save')}
                  </button>
                </div>
              </>
            ) : (
              <p className="pl-empty">{t('plans.nothingToSave')}</p>
            )}
          </div>
        )}
      </section>

      <section className="pl-card" aria-label={t('plans.storedTitle')}>
        <div className="pl-card__head">
          <h2 className="pl-card__title">{t('plans.storedTitle')}</h2>
          {storedRows.length > 0 && <span className="pl-chip">{t('plans.storedCount', { count: storedRows.length })}</span>}
        </div>

        {stored.kind === 'loading' && <p className="pl-hint">{t('plans.states.loading')}</p>}
        {stored.kind === 'failed' && <p className="pl-problem">{t(stored.messageKey)}</p>}
        {stored.kind === 'ready' && storedRows.length === 0 && (
          <p className="pl-empty">
            <FileSpreadsheet size={14} aria-hidden="true" /> {t('plans.storedEmpty')}
          </p>
        )}

        {stored.kind === 'ready' && storedRows.length > 0 && (
          <>
            <ul className="pl-list">
              {storedRows.map((row) => (
                <li key={row.planId} className="pl-row" data-kind={row.kind}>
                  <span className="pl-kind" data-kind={row.kind}>
                    {t(`plans.kind.${row.kind}`)}
                  </span>
                  <span className="pl-row__title">{row.titleAr}</span>
                  <span className="pl-row__date" dir="ltr">
                    {formatDate(row.scheduledOn, arabic ? 'ar' : 'en')}
                    {row.endsOn ? ` – ${formatDate(row.endsOn, arabic ? 'ar' : 'en')}` : ''}
                  </span>
                  <span className="pl-row__place">{row.place ?? '—'}</span>
                </li>
              ))}
            </ul>
            {storedRows[0]?.uploadedAt && (
              <p className="pl-hint">
                {t('plans.storedBy', {
                  name: storedRows[0].uploadedByName ?? '—',
                  when: formatDate(storedRows[0].uploadedAt, arabic ? 'ar' : 'en'),
                })}{' '}
                <span className="pl-when" dir="ltr">
                  {formatTime(new Date(storedRows[0].uploadedAt), arabic ? 'ar' : 'en')}
                </span>
              </p>
            )}
          </>
        )}
      </section>

      <p className="pl-hint">
        <Link className="pl-link" to={base}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('plans.back')}
        </Link>
      </p>
      <p className="pl-hint">{t('plans.kindsHint', { kinds: PLAN_KINDS.map((kind) => t(`plans.kind.${kind}`)).join(' · ') })}</p>
    </div>
  );
}
