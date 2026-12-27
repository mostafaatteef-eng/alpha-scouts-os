import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link2, Search, ShieldCheck, Undo2 } from 'lucide-react';
import {
  PROBLEM_FIELD,
  getConsentsRepository,
  type ConsentHistory,
  type ConsentProblem,
  type ConsentRow,
  type ConsentSettings,
  type ConsentState,
  type ConsentSummary,
  type ConsentTextVersion,
} from '../../core/consents';
import { formatDate, formatNumber } from '../../core/format';
import './consents.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; summary: ConsentSummary; settings: ConsentSettings; versions: ConsentTextVersion[] };

const FILTERS: (ConsentState | null)[] = [null, 'none', 'outdated', 'granted', 'refused', 'withdrawn'];

/**
 * The consent register: who has answered, what they answered, and the one link that gets an answer.
 *
 * The counters and the rows come from the same function, so the strip above the list cannot disagree with it. The
 * three questions the build was waiting on are answered by the owner and printed here as decisions, not as switches:
 * the date of birth is required, a refusal stops electronic registration, and no verification of the guardian is
 * claimed. A screen that offered to change them would be offering a decision that is not the administration's.
 */
export function Consents() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getConsentsRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [rows, setRows] = useState<ConsentRow[]>([]);
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const [filter, setFilter] = useState<ConsentState | null>(null);
  const [problem, setProblem] = useState<ConsentProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [history, setHistory] = useState<ConsentHistory | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [summary, settings, versions, list] = await Promise.all([
      repo.loadSummary(),
      repo.loadSettings(),
      repo.loadVersions(),
      repo.loadRegister(applied, filter),
    ]);
    if (!summary.ok) {
      setState({ kind: 'failed', messageKey: summary.messageKey });
      return;
    }
    setRows(list.ok ? list.data : []);
    setState({
      kind: 'ready',
      summary: summary.data,
      settings: settings.ok ? settings.data : { birthDateRequired: true, refusalEffect: 'blocks_electronic', guardianVerification: 'declaration' },
      versions: versions.ok ? versions.data : [],
    });
  }, [repo, applied, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) {
      setHistory(null);
      return;
    }
    let alive = true;
    void repo.loadHistory(open).then((result) => {
      if (alive && result.ok) setHistory(result.data);
    });
    return () => {
      alive = false;
    };
  }, [open, repo]);

  const sentence = (given: ConsentProblem) => {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(given.params ?? {})) params[key] = value;
    const text = t(`consents.problem.${given.code}`, params);
    return text === `consents.problem.${given.code}` ? given.code : text;
  };
  const general = problem && !PROBLEM_FIELD[problem.code] ? sentence(problem) : null;

  const issueLink = async (row: ConsentRow) => {
    setBusy(true);
    const result = await repo.issueLink(row.memberId);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setLink(result.data.path);
    setNotice(t('consents.notice.linkIssued', { name: result.data.guardianName }));
    await load();
  };

  const withdraw = async (row: ConsentRow) => {
    setBusy(true);
    const result = await repo.withdraw(row.memberId, reason, 'in_person');
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setReason('');
    setNotice(t('consents.notice.withdrawn', { count: result.data.stopped }));
    await load();
    if (open === row.memberId) setOpen(null);
  };

  const name = (row: ConsentRow) => (arabic ? `${row.lastNameAr} ${row.firstNameAr}` : `${row.firstNameAr} ${row.lastNameAr}`);
  const stateLabel = (given: ConsentState) => t(`consents.state.${given}`);
  const date = (value: string | null) => (value ? formatDate(value, arabic ? 'ar' : 'en') : t('consents.form.emptyValue'));

  if (state.kind === 'loading') return <p className="cs-state">{t('consents.states.loading')}</p>;
  if (state.kind === 'failed') return <p className="cs-state" role="alert">{t(state.messageKey)}</p>;

  return (
    <div className="cs-page">
      <header>
        <p className="cs-eyebrow">{t('consents.eyebrow')}</p>
        <h1 className="cs-title"><ShieldCheck aria-hidden size={22} /> {t('consents.title')}</h1>
        <p className="cs-sub">{t('consents.subtitle')}</p>
      </header>

      {general ? <p className="cs-problem" role="alert">{general}</p> : null}
      {notice ? <p className="cs-notice">{notice}</p> : null}
      {link ? (
        <p className="cs-link">
          <Link2 aria-hidden size={16} />
          <span className="cs-link__path">{link}</span>
          <span className="cs-hint">{t('consents.notice.linkHint')}</span>
        </p>
      ) : null}

      <dl className="cs-summary">
        {([
          ['members', state.summary.members, false],
          ['granted', state.summary.granted, false],
          ['outdated', state.summary.outdated, true],
          ['refused', state.summary.refused, true],
          ['withdrawn', state.summary.withdrawn, true],
          ['none', state.summary.none, true],
        ] as const).map(([key, value, attention]) => (
          <div key={key} className={`cs-summary__cell${attention && value > 0 ? ' is-attention' : ''}`}>
            <dt>{t(`consents.summary.${key}`)}</dt>
            <dd>{formatNumber(value)}</dd>
          </div>
        ))}
      </dl>

      <section className="cs-card">
        <div className="cs-card__head">
          <h2 className="cs-card__title">{t('consents.wording.title')}</h2>
          <span className="cs-card__count">
            {t('consents.wording.current', { version: state.summary.currentVersion ?? '—' })}
          </span>
        </div>
        <ul className="cs-versions">
          {state.versions.map((version) => (
            <li key={version.version} className="cs-version">
              <span className="cs-version__number">{t('consents.wording.version', { version: version.version })}</span>
              <span className={`cs-chip${version.status === 'published' ? ' cs-chip--primary' : ''}`}>{t(`consents.wording.status.${version.status}`)}</span>
              <span className="cs-version__meta">{date(version.publishedAt)}</span>
              <span className="cs-version__meta">{t('consents.wording.used', { count: version.consentsRecorded })}</span>
            </li>
          ))}
        </ul>
        <ul className="cs-decisions">
          <li>{t('consents.decisions.birthDate')}</li>
          <li>{t('consents.decisions.refusal')}</li>
          <li>{t('consents.decisions.verification')}</li>
        </ul>
        <p className="cs-hint">{t('consents.decisions.note')}</p>
      </section>

      <section className="cs-card">
        <div className="cs-card__head">
          <h2 className="cs-card__title">{t('consents.register.title')}</h2>
          <span className="cs-card__count">{formatNumber(rows.length)}</span>
        </div>
        <div className="cs-toolbar">
          <form className="cs-search" onSubmit={(event) => { event.preventDefault(); setApplied(query); }}>
            <label className="cs-visually-hidden" htmlFor="cs-query">{t('consents.register.search')}</label>
            <input id="cs-query" className="cs-control" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('consents.register.search')} />
            <button type="submit" className="cs-icon-button" aria-label={t('consents.register.search')}><Search aria-hidden size={16} /></button>
          </form>
          <div className="cs-filters" role="group" aria-label={t('consents.register.filter')}>
            {FILTERS.map((option) => (
              <button
                key={option ?? 'all'}
                type="button"
                className={`cs-filter${filter === option ? ' is-on' : ''}`}
                aria-pressed={filter === option}
                onClick={() => setFilter(option)}
              >
                {option === null ? t('consents.register.all') : stateLabel(option)}
              </button>
            ))}
          </div>
        </div>

        {rows.length === 0 ? <p className="cs-empty">{t('consents.register.empty')}</p> : (
          <ul className="cs-list">
            {rows.map((row) => (
              <li key={row.memberId} className={`cs-item${open === row.memberId ? ' is-open' : ''}`}>
                <button type="button" className="cs-item__button" onClick={() => setOpen(open === row.memberId ? null : row.memberId)} aria-expanded={open === row.memberId}>
                  <span className="cs-item__name">{name(row)}<span className="cs-item__code">{row.scoutCode}</span></span>
                  <span className="cs-item__meta">{row.stageNameAr} · {row.unitNameAr}</span>
                  <span className={`cs-chip cs-chip--${row.state}`}>{stateLabel(row.state)}</span>
                  <span className="cs-item__meta">{row.textVersion ? t('consents.register.atVersion', { version: row.textVersion }) : t('consents.register.noAnswer')}</span>
                </button>
                {open === row.memberId ? (
                  <div className="cs-detail">
                    <p className="cs-detail__line">
                      <span>{t('consents.detail.guardian')}</span>
                      <strong>{row.guardianName ?? t('consents.form.emptyValue')}</strong>
                      <span>{row.guardianPhone ?? ''}</span>
                    </p>
                    <p className="cs-detail__line">
                      <span>{t('consents.detail.recorded')}</span>
                      <strong>{date(row.recordedAt)}</strong>
                    </p>
                    {row.state === 'withdrawn' ? (
                      <p className="cs-detail__line">
                        <span>{t('consents.detail.withdrawn')}</span>
                        <strong>{date(row.withdrawnAt)}</strong>
                      </p>
                    ) : null}
                    {history && open === row.memberId ? (
                      <ul className="cs-history">
                        {history.consents.map((consent) => (
                          <li key={consent.id}>
                            {t('consents.detail.historyLine', {
                              version: consent.text_version,
                              status: stateLabel(consent.status as ConsentState),
                              date: date(consent.recorded_at),
                            })}
                          </li>
                        ))}
                        {history.withdrawals.map((withdrawal) => (
                          <li key={withdrawal.id}>
                            {t('consents.detail.withdrawalLine', {
                              date: date(withdrawal.requested_at),
                              by: withdrawal.requested_by,
                            })}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="cs-actions">
                      <button type="button" className="cs-button" onClick={() => issueLink(row)} disabled={busy || !row.guardianId}>
                        <Link2 aria-hidden size={16} /> {row.linkOpen ? t('consents.action.reissueLink') : t('consents.action.issueLink')}
                      </button>
                      <label className="cs-reason">
                        <span>{t('consents.action.withdrawReason')}</span>
                        <input className="cs-control" value={reason} onChange={(event) => setReason(event.target.value)} />
                      </label>
                      <button type="button" className="cs-button cs-button--quiet" onClick={() => withdraw(row)} disabled={busy || row.state !== 'granted'}>
                        <Undo2 aria-hidden size={16} /> {t('consents.action.withdraw')}
                      </button>
                    </div>
                    {!row.guardianId ? <p className="cs-hint">{t('consents.detail.noGuardian')}</p> : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
