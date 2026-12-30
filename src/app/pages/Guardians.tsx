import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { KeyRound, Link2, Search, ShieldCheck, Unlink, UserPlus, Users } from 'lucide-react';
import {
  PROBLEM_FIELD,
  RELATIONS,
  getGuardiansRepository,
  type GuardianDetail,
  type GuardianProblem,
  type GuardianRelation,
  type GuardianRow,
  type GuardiansSummary,
  type MemberGuardianStatus,
} from '../../core/guardians';
import { formatNumber } from '../../core/format';
import './guardians.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; summary: GuardiansSummary; canWrite: boolean };

type Dialog =
  | { kind: 'link-new'; member: MemberGuardianStatus }
  | { kind: 'link-existing'; guardian: GuardianRow }
  | { kind: 'exempt'; member: MemberGuardianStatus }
  | { kind: 'unlink'; guardian: GuardianRow; memberId: string; memberName: string };

/** The dialog's own key, because the kind is written with a hyphen and the locale keys are not. */
const DIALOG_KEY: Record<Dialog['kind'], string> = {
  'link-new': 'linkNew',
  'link-existing': 'linkExisting',
  exempt: 'exempt',
  unlink: 'unlink',
};

const EMPTY_LINK = {
  fullName: '',
  phone: '',
  email: '',
  relation: 'guardian' as GuardianRelation,
  primary: false,
  memberId: '',
};

/**
 * Guardians and the members they are linked to.
 *
 * Two lists and one question: who is linked to whom. The guardians list opens to every member a guardian is linked to
 * — the siblings are the same row here, which is the reason a phone number is reused rather than copied — and the
 * "no guardian" list holds the members who have nobody, until a guardian is linked or the member is recorded as
 * independent with a reason.
 *
 * Nothing on this screen filters by permission or by unit: the rows are what the database returned for this account,
 * and the counters above them come from the same functions as the rows.
 */
export function Guardians() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getGuardiansRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [rows, setRows] = useState<GuardianRow[]>([]);
  const [members, setMembers] = useState<MemberGuardianStatus[]>([]);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<GuardianDetail | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [form, setForm] = useState(EMPTY_LINK);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<GuardianProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState<string | null>(null);
  const [codeProblem, setCodeProblem] = useState<string | null>(null);

  /**
   * Issues one guardian's activation code and shows it once, in the block this screen already had for it. The plaintext
   * lives in that state and nowhere else: it is not stored, logged or sent anywhere.
   */
  async function issueGuardianCode(guardianId: string) {
    setCodeBusy(guardianId);
    setCodeProblem(null);
    const result = await repo.issueCode(guardianId);
    setCodeBusy(null);
    if (!result.ok) {
      setCodeProblem(t(result.messageKey));
      return;
    }
    setIssuedCode(result.data.code);
  }
  /** The code a registration produced, held until the administrator dismisses it: it exists nowhere else. */
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const answers = await guard(() => Promise.all([
      repo.loadSummary(),
      repo.loadList(applied),
      repo.loadMembers(false),
    ]), () => setState({ kind: 'failed', messageKey: 'guardians.states.error' }));
    if (!answers) return;
    const [summary, list, statuses] = answers;
    if (!summary.ok) {
      setState({ kind: 'failed', messageKey: summary.messageKey });
      return;
    }
    setRows(list.ok ? list.data : []);
    setMembers(statuses.ok ? statuses.data : []);
    setState({ kind: 'ready', summary: summary.data.summary, canWrite: summary.data.canWrite });
  }, [repo, applied]);

  useEffect(() => {
    void load();
  }, [load, attempt]);

  // The open guardian is re-read whenever the lists are: a link made in the dialog changes what the panel shows.
  useEffect(() => {
    if (!open) {
      setDetail(null);
      return;
    }
    let alive = true;
    void repo.loadDetail(open).then((result) => {
      if (!alive) return;
      if (result.ok) setDetail(result.data);
      else setOpen(null);
    });
    return () => {
      alive = false;
    };
  }, [open, repo, attempt]);

  const name = (first: string, last: string) => (arabic ? `${last} ${first}` : `${first} ${last}`);

  const withoutGuardian = useMemo(() => members.filter((member) => member.guardianCount === 0 && !member.exemptionReason), [members]);
  const exempt = useMemo(() => members.filter((member) => member.exemptionReason), [members]);

  const problemSentence = (given: GuardianProblem) => {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(given.params ?? {})) params[key] = value ?? t('guardians.form.emptyValue');
    const sentence = t(`guardians.problem.${given.code}`, params);
    return sentence === `guardians.problem.${given.code}` ? given.code : sentence;
  };

  const problemFor = (key: keyof typeof EMPTY_LINK | 'reason') =>
    problem && PROBLEM_FIELD[problem.code] === key ? problemSentence(problem) : null;
  const general = problem && !PROBLEM_FIELD[problem.code] ? problemSentence(problem) : null;

  const openDialog = (next: Dialog) => {
    setProblem(null);
    setNotice(null);
    setReason('');
    setForm({
      ...EMPTY_LINK,
      memberId: next.kind === 'link-existing' ? '' : next.kind === 'link-new' ? next.member.memberId : '',
    });
    setDialog(next);
  };

  const run = async (action: () => Promise<{ ok: boolean; problem?: GuardianProblem }>, done: string) => {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem ?? { code: 'error', params: {} });
      return false;
    }
    setProblem(null);
    setNotice(t(done));
    setDialog(null);
    setAttempt((value) => value + 1);
    return true;
  };

  const submitLink = () => {
    if (!dialog) return;
    if (dialog.kind === 'link-new') {
      // One call: the link and the code together (0312). The code is shown once, here, and stored nowhere.
      void (async () => {
        setBusy(true);
        const result = await repo.register({
          memberId: dialog.member.memberId,
          fullName: form.fullName,
          phone: form.phone,
          email: form.email,
          relation: form.relation,
          primary: form.primary,
        });
        setBusy(false);
        if (!result.ok) {
          setProblem(result.problem ?? { code: 'error', params: {} });
          return;
        }
        setProblem(null);
        setNotice(t('guardians.notices.registered'));
        setIssuedCode(result.data.code);
        setDialog(null);
        setAttempt((value) => value + 1);
      })();
      return;
    }
    if (dialog.kind === 'link-existing') {
      void run(
        () =>
          repo.link({
            memberId: form.memberId,
            guardianId: dialog.guardian.guardianId,
            relation: form.relation,
            primary: form.primary,
          }),
        'guardians.notices.linked',
      );
    }
  };

  if (state.kind === 'loading') return <p className="gd-state">{t('guardians.states.loading')}</p>;
  if (state.kind === 'failed') {
    return (
      <div className="gd-state gd-state--card">
        <h1>{t(state.messageKey)}</h1>
        {state.messageKey === 'guardians.states.noSession' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('guardians.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { summary, canWrite } = state;

  return (
    <div className="gd-page">
      <header className="gd-head">
        <p className="gd-eyebrow">{t('guardians.eyebrow')}</p>
        <h1 className="gd-title">
          <Users size={22} aria-hidden="true" /> {t('guardians.title')}
        </h1>
        <p className="gd-sub">{t('guardians.subtitle')}</p>
      </header>

      <dl className="gd-summary">
        <div className="gd-summary__cell">
          <dt>{t('guardians.count.members')}</dt>
          <dd>{formatNumber(summary.members)}</dd>
        </div>
        <div className="gd-summary__cell">
          <dt>{t('guardians.count.guardians')}</dt>
          <dd>{formatNumber(summary.guardians)}</dd>
        </div>
        <div className="gd-summary__cell">
          <dt>{t('guardians.count.links')}</dt>
          <dd>{formatNumber(summary.links)}</dd>
        </div>
        <div className={`gd-summary__cell${summary.withoutGuardian > 0 ? ' is-attention' : ''}`}>
          <dt>{t('guardians.count.without')}</dt>
          <dd>{formatNumber(summary.withoutGuardian)}</dd>
        </div>
        <div className="gd-summary__cell">
          <dt>{t('guardians.count.exempt')}</dt>
          <dd>{formatNumber(summary.exempt)}</dd>
        </div>
      </dl>

      {notice && (
        <p className="gd-notice" role="status">
          {notice}
        </p>
      )}
      {codeProblem && (
        <p className="gd-problem" role="alert">
          {codeProblem}
        </p>
      )}
      {issuedCode && (
        <section className="gd-card gd-code" aria-label={t('guardians.code.title')}>
          <h2 className="gd-card__title">{t('guardians.code.title')}</h2>
          <p className="gd-hint">{t('guardians.code.hint')}</p>
          <bdi className="gd-code__value">{issuedCode.replace(/(.{4})(.{4})/, '$1-$2')}</bdi>
          <button type="button" className="as-btn as-btn--primary" onClick={() => setIssuedCode(null)}>
            {t('guardians.code.done')}
          </button>
        </section>
      )}
      {general && !dialog && (
        <p className="gd-problem" role="alert">
          {general}
        </p>
      )}

      <section className="gd-card" aria-label={t('guardians.list.title')}>
        <div className="gd-card__head">
          <h2 className="gd-card__title">{t('guardians.list.title')}</h2>
          <form
            className="gd-search"
            onSubmit={(event) => {
              event.preventDefault();
              setApplied(search);
            }}
          >
            <label className="gd-search__field">
              <span className="gd-visually-hidden">{t('guardians.list.search')}</span>
              <input
                className="gd-control"
                value={search}
                placeholder={t('guardians.list.search')}
                onChange={(event) => setSearch(event.target.value)}
                autoComplete="off"
              />
            </label>
            <button type="submit" className="as-btn as-btn--sm">
              <Search size={14} aria-hidden="true" /> {t('guardians.list.find')}
            </button>
          </form>
        </div>

        {rows.length === 0 ? (
          <p className="gd-empty">{applied ? t('guardians.list.noMatch') : t('guardians.list.empty')}</p>
        ) : (
          <ul className="gd-list">
            {rows.map((row) => {
              const isOpen = open === row.guardianId;
              return (
                <li key={row.guardianId} className={`gd-item${isOpen ? ' is-open' : ''}`}>
                  <button
                    type="button"
                    className="gd-item__button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : row.guardianId)}
                  >
                    <span className="gd-item__name">{row.fullName}</span>
                    <span className="gd-item__phone" dir="ltr">
                      {row.phone}
                    </span>
                    <span className="gd-item__count">{t('guardians.list.memberCount', { count: row.memberCount })}</span>
                    <span className="gd-item__members">{row.memberNames}</span>
                  </button>

                  {isOpen && detail && detail.guardianId === row.guardianId && (
                    <div className="gd-detail">
                      <table className="gd-table">
                        <thead>
                          <tr>
                            <th>{t('guardians.detail.member')}</th>
                            <th>{t('guardians.detail.unit')}</th>
                            <th>{t('guardians.detail.relation')}</th>
                            <th className="gd-table__action">{t('guardians.detail.actions')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.members.map((member) => (
                            <tr key={member.memberId}>
                              <td>
                                <span className="gd-table__name">{name(member.firstNameAr, member.lastNameAr)}</span>
                                <span className="gd-table__code" dir="ltr">
                                  {member.scoutCode}
                                </span>
                              </td>
                              <td>
                                {member.unitNameAr} — {member.stageNameAr}
                              </td>
                              <td>
                                <span className="gd-chip">{t(`guardians.relation.${member.relation}`, member.relation)}</span>
                                {member.isPrimary && <span className="gd-chip gd-chip--primary">{t('guardians.detail.primary')}</span>}
                              </td>
                              <td className="gd-table__action">
                                {canWrite && (
                                  <button
                                    type="button"
                                    className="as-btn as-btn--sm"
                                    onClick={() =>
                                      openDialog({
                                        kind: 'unlink',
                                        guardian: row,
                                        memberId: member.memberId,
                                        memberName: name(member.firstNameAr, member.lastNameAr),
                                      })
                                    }
                                  >
                                    <Unlink size={14} aria-hidden="true" /> {t('guardians.actions.unlink')}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {canWrite && (
                        <>
                          <button type="button" className="as-btn as-btn--sm" onClick={() => openDialog({ kind: 'link-existing', guardian: row })}>
                            <Link2 size={14} aria-hidden="true" /> {t('guardians.actions.addMember')}
                          </button>
                          {/* The guardian signs in with a code, and the code is issued here. The account itself is
                              created when he redeems it (0317) - nothing is written to auth.users from this screen. */}
                          <button
                            type="button"
                            className="as-btn as-btn--sm"
                            disabled={codeBusy === row.guardianId}
                            onClick={() => void issueGuardianCode(row.guardianId)}
                          >
                            <KeyRound size={14} aria-hidden="true" />
                            {codeBusy === row.guardianId ? t('guardians.code.issuing') : t('guardians.actions.issueCode')}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="gd-card" aria-label={t('guardians.without.title')}>
        <div className="gd-card__head">
          <h2 className="gd-card__title">{t('guardians.without.title')}</h2>
          <span className="gd-card__count">{formatNumber(withoutGuardian.length)}</span>
        </div>
        <p className="gd-hint">{t('guardians.without.hint')}</p>

        {withoutGuardian.length === 0 ? (
          <p className="gd-empty">{t('guardians.without.empty')}</p>
        ) : (
          <ul className="gd-members">
            {withoutGuardian.map((member) => (
              <li key={member.memberId} className="gd-member">
                <div className="gd-member__text">
                  <span className="gd-member__name">{name(member.firstNameAr, member.lastNameAr)}</span>
                  <span className="gd-member__meta">
                    <span dir="ltr">{member.scoutCode}</span> · {member.unitNameAr} · {member.stageNameAr}
                  </span>
                </div>
                {canWrite && (
                  <div className="gd-member__actions">
                    <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={() => openDialog({ kind: 'link-new', member })}>
                      <UserPlus size={14} aria-hidden="true" /> {t('guardians.actions.link')}
                    </button>
                    <button type="button" className="as-btn as-btn--sm" onClick={() => openDialog({ kind: 'exempt', member })}>
                      <ShieldCheck size={14} aria-hidden="true" /> {t('guardians.actions.exempt')}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {exempt.length > 0 && (
        <section className="gd-card" aria-label={t('guardians.exempt.title')}>
          <div className="gd-card__head">
            <h2 className="gd-card__title">{t('guardians.exempt.title')}</h2>
            <span className="gd-card__count">{formatNumber(exempt.length)}</span>
          </div>
          <p className="gd-hint">{t('guardians.exempt.hint')}</p>
          <ul className="gd-members">
            {exempt.map((member) => (
              <li key={member.memberId} className="gd-member">
                <div className="gd-member__text">
                  <span className="gd-member__name">{name(member.firstNameAr, member.lastNameAr)}</span>
                  <span className="gd-member__meta">
                    <span dir="ltr">{member.scoutCode}</span> · {member.exemptionReason}
                  </span>
                </div>
                {canWrite && (
                  <button
                    type="button"
                    className="as-btn as-btn--sm"
                    onClick={() => void run(() => repo.clearExemption(member.memberId), 'guardians.notices.exemptionCleared')}
                  >
                    {t('guardians.actions.clearExemption')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {dialog && (
        <div className="gd-dialog" role="dialog" aria-modal="true" aria-label={t(`guardians.dialog.${DIALOG_KEY[dialog.kind]}.title`)}>
          <div className="gd-dialog__panel">
            <h2 className="gd-dialog__title">{t(`guardians.dialog.${DIALOG_KEY[dialog.kind]}.title`)}</h2>

            {dialog.kind === 'link-new' && (
              <p className="gd-dialog__body">
                {t('guardians.dialog.linkNew.body', { name: name(dialog.member.firstNameAr, dialog.member.lastNameAr) })}
              </p>
            )}
            {dialog.kind === 'link-existing' && (
              <p className="gd-dialog__body">{t('guardians.dialog.linkExisting.body', { name: dialog.guardian.fullName })}</p>
            )}
            {dialog.kind === 'exempt' && (
              <p className="gd-dialog__body">
                {t('guardians.dialog.exempt.body', { name: name(dialog.member.firstNameAr, dialog.member.lastNameAr) })}
              </p>
            )}
            {dialog.kind === 'unlink' && (
              <p className="gd-dialog__body">
                {t('guardians.dialog.unlink.body', { guardian: dialog.guardian.fullName, member: dialog.memberName })}
              </p>
            )}

            {(dialog.kind === 'link-new' || dialog.kind === 'link-existing') && (
              <div className="gd-grid">
                {dialog.kind === 'link-new' && (
                  <>
                    <label className="gd-field gd-field--required">
                      <span>{t('guardians.form.name')}</span>
                      <input className="gd-control" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} autoComplete="off" />
                      <p className="gd-field__problem" role={problemFor('fullName') ? 'alert' : undefined}>
                        {problemFor('fullName') ?? '\u00a0'}
                      </p>
                    </label>
                    <label className="gd-field gd-field--required">
                      <span>{t('guardians.form.phone')}</span>
                      <input
                        className="gd-control"
                        dir="ltr"
                        inputMode="tel"
                        value={form.phone}
                        onChange={(event) => setForm({ ...form, phone: event.target.value })}
                        autoComplete="off"
                      />
                      <p className="gd-field__problem" role={problemFor('phone') ? 'alert' : undefined}>
                        {problemFor('phone') ?? '\u00a0'}
                      </p>
                    </label>
                    <label className="gd-field">
                      <span>{t('guardians.form.email')}</span>
                      <input className="gd-control" dir="ltr" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                    </label>
                  </>
                )}

                {dialog.kind === 'link-existing' && (
                  <label className="gd-field gd-field--required">
                    <span>{t('guardians.form.member')}</span>
                    <select className="gd-control" value={form.memberId} onChange={(event) => setForm({ ...form, memberId: event.target.value })}>
                      <option value="">{t('guardians.form.choose')}</option>
                      {members.map((member) => (
                        <option key={member.memberId} value={member.memberId}>
                          {name(member.firstNameAr, member.lastNameAr)} — {member.scoutCode}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="gd-field">
                  <span>{t('guardians.form.relation')}</span>
                  <select className="gd-control" value={form.relation} onChange={(event) => setForm({ ...form, relation: event.target.value as GuardianRelation })}>
                    {RELATIONS.map((relation) => (
                      <option key={relation} value={relation}>
                        {t(`guardians.relation.${relation}`)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="gd-check">
                  <input className="gd-check__box" type="checkbox" checked={form.primary} onChange={(event) => setForm({ ...form, primary: event.target.checked })} />
                  {t('guardians.form.primary')}
                </label>
              </div>
            )}

            {dialog.kind === 'exempt' && (
              <label className="gd-field gd-field--required">
                <span>{t('guardians.form.reason')}</span>
                <textarea className="gd-control" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
                <p className="gd-field__problem" role={problemFor('reason') ? 'alert' : undefined}>
                  {problemFor('reason') ?? '\u00a0'}
                </p>
              </label>
            )}

            {general && dialog && (
              <p className="gd-problem" role="alert">
                {general}
              </p>
            )}

            <div className="gd-dialog__actions">
              <button
                type="button"
                className="as-btn as-btn--primary"
                disabled={busy}
                onClick={() => {
                  if (dialog.kind === 'exempt') void run(() => repo.setExemption(dialog.member.memberId, reason), 'guardians.notices.exempted');
                  else if (dialog.kind === 'unlink') void run(() => repo.unlink(dialog.memberId, dialog.guardian.guardianId), 'guardians.notices.unlinked');
                  else submitLink();
                }}
              >
                {busy ? t('guardians.dialog.busy') : t(`guardians.dialog.${DIALOG_KEY[dialog.kind]}.confirm`)}
              </button>
              <button type="button" className="as-btn" onClick={() => { setDialog(null); setProblem(null); }}>
                {t('guardians.dialog.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
