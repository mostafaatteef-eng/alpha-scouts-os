import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, BadgeCheck, CheckCircle2, Layers, RefreshCw, Save } from 'lucide-react';
import {
  ALL_CONTENT_CAPABILITIES,
  getContentRepository,
  type ProgressionBoard,
  type ProgressionCell,
  type PromiseLawCapabilities,
  type ReferenceSource,
} from '../../core/content';
import './promise-law.css';

/**
 * The pedagogical ladder: what each level looks like for each stage.
 *
 * It is a grid of cells, and its honesty is the number at the top: `cellsApproved` out of `cellsTotal`. Every cell
 * starts empty, because an expected behaviour is content — it is written by the reviewer and approved against a source,
 * and a screen that filled the grid with plausible sentences would be inventing the curriculum.
 *
 * A cell is approved only against an approved reference, so the approve control carries the source with it. The server
 * refuses either way; the screen does not offer a click that would fail.
 */
type Load = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: ProgressionBoard };

export function ProgressionLevels() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getContentRepository();

  const [caps, setCaps] = useState<PromiseLawCapabilities>(ALL_CONTENT_CAPABILITIES);
  const [board, setBoard] = useState<Load>({ kind: 'loading' });
  const [refs, setRefs] = useState<ReferenceSource[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBoard({ kind: 'loading' });
    // A read that throws must end the screen too. This used to be a bare await: the repository promises never to throw,
    // but everything around them can (the client factory, a mapping, a session that is gone), and `void load()` in the
    // effect swallowed the rejection - so the admin kept «جارٍ تحميل السجل…» for ever and the screen looked busy rather
    // than broken. Whatever happens, the state below is a state the screen can draw.
    try {
      // guarded: try
      const [capsAnswer, boardAnswer, refsAnswer] = await Promise.all([
        repo.capabilities(), repo.progression(), repo.references(),
      ]);
      if (capsAnswer.ok) setCaps(capsAnswer.data);
      if (refsAnswer.ok) setRefs(refsAnswer.data.filter((r) => r.status === 'approved'));
      setBoard(boardAnswer.ok ? { kind: 'ready', data: boardAnswer.data } : { kind: 'failed', messageKey: boardAnswer.messageKey });
    } catch {
      setBoard({ kind: 'failed', messageKey: 'content.states.failed' });
    }
  }, [repo]);

  useEffect(() => { void load(); }, [load]);

  const byLevel = useMemo(() => {
    if (board.kind !== 'ready') return [] as { code: string; nameAr: string; cells: ProgressionCell[] }[];
    return board.data.levels.map((level) => ({
      code: level.code,
      nameAr: arabic ? level.nameAr : level.nameEn ?? level.nameAr,
      cells: board.data.cells.filter((cell) => cell.levelCode === level.code),
    }));
  }, [board, arabic]);

  const save = async (cell: ProgressionCell) => {
    const key = `${cell.levelCode}:${cell.stageId}`;
    setBusy(key);
    setError(null);
    setNotice(null);
    const answer = await repo.saveBehaviour(cell.levelCode, cell.stageId, drafts[key] ?? cell.behaviourAr ?? '');
    setBusy(null);
    if (!answer.ok) setError(answer.messageKey);
    else setNotice(t('content.board.saved'));
    await load();
  };

  const approve = async (cell: ProgressionCell) => {
    const key = `${cell.levelCode}:${cell.stageId}`;
    const reference = picked[key];
    if (!reference) {
      setError('content.problem.reference_not_approved');
      return;
    }
    setBusy(key);
    setError(null);
    const answer = await repo.approveBehaviour(cell.levelCode, cell.stageId, reference);
    setBusy(null);
    if (!answer.ok) setError(answer.messageKey);
    else setNotice(t('content.levels.approved'));
    await load();
  };

  return (
    <section className="pl-page pl-levels" dir={arabic ? "rtl" : "ltr"}>
      <header className="pl-head">
        <div>
          <h1>{t('content.levels.title')}</h1>
          <p className="pl-lede">{t('content.levels.lede')}</p>
        </div>
        <button type="button" className="pl-ghost pl-btn" onClick={() => void load()} disabled={busy !== null}>
          <RefreshCw size={16} aria-hidden /> {t('content.board.refresh')}
        </button>
      </header>

      {board.kind === 'ready' && (
        <ul className="pl-counters">
          <li><span className="pl-num">{board.data.levels.length}</span><span>{t('content.levels.counterLevels')}</span></li>
          <li><span className="pl-num">{board.data.cellsTotal}</span><span>{t('content.levels.counterCells')}</span></li>
          <li className={board.data.cellsApproved === 0 ? 'pl-warn' : ''}>
            <span className="pl-num">{board.data.cellsApproved}</span><span>{t('content.levels.counterApproved')}</span>
          </li>
        </ul>
      )}

      {error && <p className="pl-banner pl-bad" role="alert"><AlertTriangle size={16} aria-hidden /> {t(error)}</p>}
      {notice && <p className="pl-banner pl-good" role="status"><CheckCircle2 size={16} aria-hidden /> {notice}</p>}
      {board.kind === 'loading' && <p className="pl-state">{t('content.states.loading')}</p>}
      {board.kind === 'failed' && <p className="pl-banner pl-bad" role="alert">{t(board.messageKey)}</p>}

      {byLevel.map((level) => (
        <section key={level.code} className="pl-level">
          <h2><Layers size={16} aria-hidden /> {level.nameAr}</h2>
          <ul className="pl-queue">
            {level.cells.map((cell) => {
              const key = `${cell.levelCode}:${cell.stageId}`;
              const value = drafts[key] ?? cell.behaviourAr ?? '';
              return (
                <li key={key} className="pl-queue-row" data-status={cell.status ?? 'empty'}>
                  <div className="pl-queue-main">
                    <h3>{cell.stageAr}</h3>
                    <input
                      className="pl-input"
                      value={value}
                      placeholder={t('content.levels.placeholder')}
                      disabled={!caps.manage || busy !== null || cell.status === 'approved'}
                      onChange={(e) => setDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                  </div>
                  <div className="pl-queue-side">
                    <span className={`pl-chip ${cell.status === 'approved' ? 'pl-status-published' : 'pl-status-draft'}`}>
                      {t(`content.levels.state.${cell.status ?? 'empty'}`)}
                    </span>
                    {caps.manage && cell.status !== 'approved' && (
                      <button type="button" className="pl-btn" onClick={() => void save(cell)} disabled={busy !== null}>
                        <Save size={14} aria-hidden /> {t('content.board.save')}
                      </button>
                    )}
                    {caps.approve && cell.status === 'draft' && (
                      <div className="pl-approve">
                        <select
                          className="pl-input"
                          value={picked[key] ?? ''}
                          onChange={(e) => setPicked((prev) => ({ ...prev, [key]: e.target.value }))}
                        >
                          <option value="">{t('content.levels.chooseSource')}</option>
                          {refs.map((ref) => <option key={ref.id} value={ref.id}>{ref.titleAr}</option>)}
                        </select>
                        <button type="button" className="pl-btn" onClick={() => void approve(cell)} disabled={busy !== null || !picked[key]}>
                          <BadgeCheck size={14} aria-hidden /> {t('content.levels.approve')}
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}
