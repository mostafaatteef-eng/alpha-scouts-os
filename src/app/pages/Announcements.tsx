import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Archive, Megaphone, Pencil, Plus, X } from 'lucide-react';
import {
  EMPTY_ANNOUNCEMENT,
  PROBLEM_FIELD,
  getAnnouncementRepository,
  type AnnouncementDraft,
  type AnnouncementOptions,
  type AnnouncementProblem,
  type AnnouncementRow,
  type AudienceKind,
} from '../../core/announcements';
import { formatDate } from '../../core/format';
import { DateField } from '../components/DateField';
import './announcements.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: AnnouncementRow[]; canManage: boolean };

const KINDS: AudienceKind[] = ['all', 'stage', 'unit', 'role'];

const draftOf = (row: AnnouncementRow): AnnouncementDraft => ({
  titleAr: row.titleAr,
  titleEn: row.titleEn ?? '',
  bodyAr: row.bodyAr,
  bodyEn: row.bodyEn ?? '',
  audienceKind: row.audienceKind,
  audienceStageId: row.audienceStageId ?? '',
  audienceUnitId: row.audienceUnitId ?? '',
  audienceRole: row.audienceRole ?? '',
  status: row.status === 'archived' ? 'draft' : row.status,
  publishOn: row.publishOn,
  expiresOn: row.expiresOn ?? '',
});

/**
 * Announcements, written and archived.
 *
 * The screen shows every announcement with the state the database computed for it — a draft is a draft, one scheduled
 * for tomorrow is scheduled, one whose last day has passed is expired — and the reader's feed is the same question
 * asked from the other side. Nothing here decides who may read what: the audience is resolved on the server, and the
 * list is only a view of rows the caller is allowed to see at all.
 *
 * An archived announcement stays in the list, marked, with the reason it was withdrawn: a notice that disappears
 * without a trace is a notice nobody can be held to.
 */
export function Announcements() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getAnnouncementRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [options, setOptions] = useState<AnnouncementOptions>({ stages: [], units: [], roles: [] });
  const [form, setForm] = useState<{ id: string | null; draft: AnnouncementDraft } | null>(null);
  const [problem, setProblem] = useState<AnnouncementProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [archiving, setArchiving] = useState<AnnouncementRow | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.loadAdmin().then((result) => {
      if (!alive) return;
      setState(result.ok ? { kind: 'ready', rows: result.data.rows, canManage: result.data.canManage } : { kind: 'failed', messageKey: result.messageKey });
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  useEffect(() => load(), [load]);

  // The audience picker's three lists. Asked for only when the caller may write one: a reader of the list does not need
  // them, and asking would turn a permitted read into a refusal for anyone who holds `announcements.view` alone.
  const canManage = state.kind === 'ready' && state.canManage;
  useEffect(() => {
    if (!canManage) return;
    let alive = true;
    void repo.loadOptions().then((result) => {
      if (!alive || !result.ok) return;
      setOptions(result.data);
    });
    return () => {
      alive = false;
    };
  }, [canManage, repo]);

  const name = (ar: string, en: string | null | undefined) => (arabic ? ar : (en || ar));

  const problemSentence = (given: AnnouncementProblem) => {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(given.params ?? {})) params[key] = value ?? t('announcements.form.emptyValue');
    const sentence = t(`announcements.problem.${given.code}`, params);
    // A code with no sentence is shown as the code rather than as a missing-translation key: a refusal nobody can read
    // is worse than a refusal in the wrong words.
    return sentence === `announcements.problem.${given.code}` ? given.code : sentence;
  };

  const problemFor = (key: keyof AnnouncementDraft) =>
    problem && PROBLEM_FIELD[problem.code] === key ? problemSentence(problem) : null;

  const unitsForStage = useMemo(
    () => options.units.filter((unit) => !form || !form.draft.audienceStageId || unit.stageId === form.draft.audienceStageId),
    [options.units, form],
  );

  const openNew = () => {
    setProblem(null);
    setNotice(null);
    setForm({ id: null, draft: { ...EMPTY_ANNOUNCEMENT, publishOn: new Date().toISOString().slice(0, 10) } });
  };

  const openEdit = (row: AnnouncementRow) => {
    setProblem(null);
    setNotice(null);
    setForm({ id: row.id, draft: draftOf(row) });
  };

  const set = <K extends keyof AnnouncementDraft>(key: K, value: AnnouncementDraft[K]) => {
    setForm((current) => (current ? { ...current, draft: { ...current.draft, [key]: value } } : current));
    setProblem(null);
    setNotice(null);
  };

  const submit = async () => {
    if (!form) return;
    setBusy(true);
    setProblem(null);
    const result = await repo.save(form.draft, form.id);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setNotice(t(form.id ? 'announcements.notices.updated' : 'announcements.notices.created'));
    setForm(null);
    load();
  };

  const archive = async () => {
    if (!archiving) return;
    setBusy(true);
    const result = await repo.archive(archiving.id, reason);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setNotice(t('announcements.notices.archived'));
    setArchiving(null);
    setReason('');
    load();
  };

  /**
   * The audience as it reads in the list: the kind's own word, then the name the row points at. The word comes from the
   * locales and the name from the database, so neither is written twice.
   */
  const audienceName = (row: AnnouncementRow) => {
    if (row.audienceKind === 'stage') return row.stageNameAr ?? '';
    if (row.audienceKind === 'unit') return row.unitNameAr ?? '';
    if (row.audienceKind === 'role') return row.roleNameAr ?? '';
    return '';
  };

  if (state.kind === 'loading') return <p className="an-state">{t('announcements.states.loading')}</p>;
  if (state.kind === 'failed') {
    return (
      <div className="an-state an-state--card">
        <h1>{t(state.messageKey)}</h1>
        {state.messageKey === 'announcements.states.noSession' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('announcements.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { rows, canManage: mayWrite } = state;
  const live = rows.filter((row) => row.state === 'live').length;
  /**
   * A refusal is written under the field it names — but only when that field is on the screen. A refusal about the unit
   * arrives while the audience is "everyone" and no unit picker is drawn; it is shown above the form instead of being
   * written under a control that does not exist.
   */
  const fieldIsDrawn = (key: keyof AnnouncementDraft) => {
    if (key === 'audienceStageId') return form?.draft.audienceKind === 'stage';
    if (key === 'audienceUnitId') return form?.draft.audienceKind === 'unit';
    if (key === 'audienceRole') return form?.draft.audienceKind === 'role';
    return true;
  };
  const problemKey = problem ? PROBLEM_FIELD[problem.code] : null;
  const general = problem && (!problemKey || !fieldIsDrawn(problemKey)) ? problemSentence(problem) : null;
  const editing = form?.id ? rows.find((row) => row.id === form.id) ?? null : null;

  return (
    <div className="an-page">
      <header className="an-head">
        <p className="an-eyebrow">{t('announcements.eyebrow')}</p>
        <h1 className="an-title">
          <Megaphone size={22} aria-hidden="true" /> {t('announcements.title')}
        </h1>
        <p className="an-sub">{t('announcements.subtitle')}</p>
      </header>

      <div className="an-toolbar">
        <p className="an-count">{t('announcements.counts', { live, total: rows.length })}</p>
        {mayWrite && !form && (
          <button type="button" className="as-btn as-btn--primary" onClick={openNew}>
            <Plus size={16} aria-hidden="true" /> {t('announcements.new')}
          </button>
        )}
      </div>

      {notice && (
        <p className="an-notice" role="status">
          {notice}
        </p>
      )}
      {general && (
        <p className="an-problem" role="alert">
          {general}
        </p>
      )}

      {form && (
        <section className="an-card an-form" aria-label={form.id ? t('announcements.form.editTitle') : t('announcements.form.newTitle')}>
          <div className="an-form__head">
            <h2 className="an-card__title">{form.id ? t('announcements.form.editTitle') : t('announcements.form.newTitle')}</h2>
            <button type="button" className="as-btn as-btn--ghost as-btn--sm" onClick={() => { setForm(null); setProblem(null); }}>
              <X size={14} aria-hidden="true" /> {t('announcements.form.close')}
            </button>
          </div>

          <div className="an-grid">
            <label className="an-field an-field--required">
              <span>{t('announcements.form.titleAr')}</span>
              <input className="an-field__input" value={form.draft.titleAr} onChange={(event) => set('titleAr', event.target.value)} autoComplete="off" />
              <p className="an-field__problem" role={problemFor('titleAr') ? 'alert' : undefined}>
                {problemFor('titleAr') ?? '\u00a0'}
              </p>
            </label>
            <label className="an-field">
              <span>{t('announcements.form.titleEn')}</span>
              <input className="an-field__input" dir="ltr" value={form.draft.titleEn} onChange={(event) => set('titleEn', event.target.value)} autoComplete="off" />
            </label>
            <label className="an-field an-field--wide an-field--required">
              <span>{t('announcements.form.bodyAr')}</span>
              <textarea className="an-field__input an-field__input--area" rows={4} value={form.draft.bodyAr} onChange={(event) => set('bodyAr', event.target.value)} />
              <p className="an-field__problem" role={problemFor('bodyAr') ? 'alert' : undefined}>
                {problemFor('bodyAr') ?? '\u00a0'}
              </p>
            </label>
            <label className="an-field an-field--wide">
              <span>{t('announcements.form.bodyEn')}</span>
              <textarea className="an-field__input an-field__input--area" dir="ltr" rows={3} value={form.draft.bodyEn} onChange={(event) => set('bodyEn', event.target.value)} />
            </label>
          </div>

          <div className="an-grid">
            <label className="an-field">
              <span>{t('announcements.form.audience')}</span>
              <select
                value={form.draft.audienceKind}
                onChange={(event) => {
                  const kind = event.target.value as AudienceKind;
                  setForm((current) =>
                    current
                      ? {
                          ...current,
                          draft: {
                            ...current.draft,
                            audienceKind: kind,
                            // The target of the kind that is no longer chosen goes with it: a row cannot carry two.
                            audienceStageId: kind === 'stage' ? current.draft.audienceStageId : '',
                            audienceUnitId: kind === 'unit' ? current.draft.audienceUnitId : '',
                            audienceRole: kind === 'role' ? current.draft.audienceRole : '',
                          },
                        }
                      : current,
                  );
                  setProblem(null);
                }}
              >
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`announcements.audienceKinds.${kind}`)}
                  </option>
                ))}
              </select>
              <p className="an-field__problem" role={problemFor('audienceKind') ? 'alert' : undefined}>
                {problemFor('audienceKind') ?? '\u00a0'}
              </p>
            </label>

            {form.draft.audienceKind === 'stage' && (
              <label className="an-field">
                <span>{t('announcements.form.stage')}</span>
                <select className="an-field__input" value={form.draft.audienceStageId} onChange={(event) => set('audienceStageId', event.target.value)}>
                  <option value="">{t('announcements.form.choose')}</option>
                  {options.stages.map((stage) => (
                    <option key={stage.id} value={stage.id}>
                      {stage.nameAr}
                    </option>
                  ))}
                </select>
                <p className="an-field__problem" role={problemFor('audienceStageId') ? 'alert' : undefined}>
                  {problemFor('audienceStageId') ?? '\u00a0'}
                </p>
              </label>
            )}

            {form.draft.audienceKind === 'unit' && (
              <label className="an-field">
                <span>{t('announcements.form.unit')}</span>
                <select className="an-field__input" value={form.draft.audienceUnitId} onChange={(event) => set('audienceUnitId', event.target.value)}>
                  <option value="">{t('announcements.form.choose')}</option>
                  {unitsForStage.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.nameAr} — {unit.sectionNameAr}
                    </option>
                  ))}
                </select>
                <p className="an-field__problem" role={problemFor('audienceUnitId') ? 'alert' : undefined}>
                  {problemFor('audienceUnitId') ?? '\u00a0'}
                </p>
              </label>
            )}

            {form.draft.audienceKind === 'role' && (
              <label className="an-field">
                <span>{t('announcements.form.role')}</span>
                <select className="an-field__input" value={form.draft.audienceRole} onChange={(event) => set('audienceRole', event.target.value)}>
                  <option value="">{t('announcements.form.choose')}</option>
                  {options.roles.map((role) => (
                    <option key={role.code} value={role.code}>
                      {role.nameAr}
                    </option>
                  ))}
                </select>
                <p className="an-field__problem" role={problemFor('audienceRole') ? 'alert' : undefined}>
                  {problemFor('audienceRole') ?? '\u00a0'}
                </p>
              </label>
            )}

            {/* The hint sits outside the label: a hint inside it becomes part of the field's accessible name, and the
                control would be announced as "status, a draft is shown to nobody". */}
            <div className="an-field">
              <label className="an-field__control">
                <span>{t('announcements.form.status')}</span>
                <select
                  value={form.draft.status}
                  onChange={(event) => set('status', event.target.value as 'draft' | 'published')}
                >
                  <option value="draft">{t('announcements.status.draft')}</option>
                  <option value="published">{t('announcements.status.published')}</option>
                </select>
              </label>
              <p className="an-hint">{t('announcements.form.statusHint')}</p>
            </div>

            <div className="an-field">
              <DateField
                mode="date"
                required
                label={t('announcements.form.publishOn')}
                hint={t('announcements.form.publishOnHint')}
                value={form.draft.publishOn}
                onChange={(next) => set('publishOn', next)}
              />
              <p className="an-field__problem" role={problemFor('publishOn') ? 'alert' : undefined}>
                {problemFor('publishOn') ?? '\u00a0'}
              </p>
            </div>

            <div className="an-field">
              <DateField
                mode="date"
                label={t('announcements.form.expiresOn')}
                hint={t('announcements.form.expiresOnHint')}
                value={form.draft.expiresOn}
                onChange={(next) => set('expiresOn', next)}
              />
              <p className="an-field__problem" role={problemFor('expiresOn') ? 'alert' : undefined}>
                {problemFor('expiresOn') ?? '\u00a0'}
              </p>
            </div>
          </div>

          <div className="an-actions">
            <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void submit()}>
              {busy ? t('announcements.form.saving') : t('announcements.form.save')}
            </button>
            <button type="button" className="as-btn" onClick={() => { setForm(null); setProblem(null); }}>
              {t('announcements.form.cancel')}
            </button>
            {editing?.state === 'live' && <span className="an-stamp">{t('announcements.form.liveNow')}</span>}
          </div>
        </section>
      )}

      {rows.length === 0 ? (
        <p className="an-empty">{t('announcements.empty')}</p>
      ) : (
        <ul className="an-list">
          {rows.map((row) => (
            <li key={row.id} className={`an-item an-item--${row.state}`}>
              <div className="an-item__main">
                <div className="an-item__head">
                  <h2 className="an-item__title">{name(row.titleAr, row.titleEn)}</h2>
                  <span className={`an-chip an-chip--${row.state}`}>{t(`announcements.state.${row.state}`)}</span>
                </div>
                <p className="an-item__body">{name(row.bodyAr, row.bodyEn)}</p>
                <p className="an-item__meta">
                  <span className="an-item__audience">
                    <span className="an-item__kind">{t(`announcements.audienceKinds.${row.audienceKind}`)}</span>
                    {audienceName(row) && <span>{audienceName(row)}</span>}
                  </span>
                  <span className="an-item__dot" aria-hidden="true">·</span>
                  <span>{t('announcements.meta.publishOn', { date: formatDate(row.publishOn, arabic ? 'ar' : 'en') })}</span>
                  {row.expiresOn && (
                    <>
                      <span className="an-item__dot" aria-hidden="true">·</span>
                      <span>{t('announcements.meta.expiresOn', { date: formatDate(row.expiresOn, arabic ? 'ar' : 'en') })}</span>
                    </>
                  )}
                  {row.createdByName && (
                    <>
                      <span className="an-item__dot" aria-hidden="true">·</span>
                      <span>{t('announcements.meta.createdBy', { name: row.createdByName })}</span>
                    </>
                  )}
                </p>
                {row.state === 'archived' && row.archiveReason && (
                  <p className="an-item__archive">{t('announcements.meta.archiveReason', { reason: row.archiveReason })}</p>
                )}
              </div>
              {mayWrite && row.state !== 'archived' && (
                <div className="an-item__actions">
                  <button type="button" className="as-btn as-btn--sm" onClick={() => openEdit(row)}>
                    <Pencil size={14} aria-hidden="true" /> {t('announcements.actions.edit')}
                  </button>
                  <button
                    type="button"
                    className="as-btn as-btn--sm"
                    onClick={() => {
                      setProblem(null);
                      setNotice(null);
                      setReason('');
                      setArchiving(row);
                    }}
                  >
                    <Archive size={14} aria-hidden="true" /> {t('announcements.actions.archive')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {archiving && (
        <div className="an-dialog" role="dialog" aria-modal="true" aria-label={t('announcements.archive.title')}>
          <div className="an-dialog__panel">
            <h2 className="an-dialog__title">{t('announcements.archive.title')}</h2>
            <p className="an-dialog__body">{t('announcements.archive.body', { title: name(archiving.titleAr, archiving.titleEn) })}</p>
            <label className="an-field">
              <span>{t('announcements.archive.reason')}</span>
              <input className="an-field__input" value={reason} onChange={(event) => setReason(event.target.value)} autoFocus />
              <p className="an-field__problem" role={general ? 'alert' : undefined}>
                {general ?? '\u00a0'}
              </p>
            </label>
            <div className="an-actions">
              <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void archive()}>
                {busy ? t('announcements.archive.busy') : t('announcements.archive.confirm')}
              </button>
              <button type="button" className="as-btn" onClick={() => { setArchiving(null); setProblem(null); }}>
                {t('announcements.archive.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
