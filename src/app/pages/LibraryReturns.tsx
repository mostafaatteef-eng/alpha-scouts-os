import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, Undo2 } from 'lucide-react';
import {
  RETURN_CONDITIONS,
  getLibraryRepository,
  type Capabilities,
  type LibraryLoan as Loan,
  type ReturnCondition,
} from '../../core/library';
import './library.css';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; capabilities: Capabilities; open: Loan[] };

/**
 * The returns desk: what is out, and how it came back.
 *
 * The condition is required and has no default: an item recorded as "good" because nobody chose anything is a record
 * that says the copy came back intact when nobody looked. The server refuses an empty condition for the same reason.
 */
export function LibraryReturns() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getLibraryRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [conditions, setConditions] = useState<Record<string, ReturnCondition | ''>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'library.states.not_configured', reason: 'not_configured' });
      return;
    }
    const capabilities = await repo.capabilities();
    if (!capabilities.ok) {
      setLoad({ kind: 'failed', messageKey: capabilities.messageKey, reason: capabilities.reason });
      return;
    }
    if (!capabilities.data.view) {
      setLoad({ kind: 'failed', messageKey: 'library.states.forbidden', reason: 'forbidden' });
      return;
    }
    const open = await repo.loans('open');
    if (!open.ok) {
      setLoad({ kind: 'failed', messageKey: open.messageKey, reason: open.reason });
      return;
    }
    setLoad({ kind: 'ready', capabilities: capabilities.data, open: open.data });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const takeBack = async (loan: Loan) => {
    const condition = conditions[loan.loanId] ?? '';
    setProblem(null);
    setNotice(null);
    if (condition === '') {
      setProblem(t('library.problem.condition_required'));
      return;
    }
    setBusy(loan.loanId);
    const result = await repo.returnLoan(loan.loanId, condition, null);
    setBusy(null);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`library.problem.${result.refusal.code}`, result.refusal.params)
          : t(`library.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
      );
      return;
    }
    // The lateness is the server's number: the screen does not subtract dates to say "three days late".
    setNotice(
      result.daysOverdue != null && result.daysOverdue > 0
        ? t('library.notices.returnedLate', { code: loan.code, count: result.daysOverdue })
        : t('library.notices.returned', { code: loan.code }),
    );
    await read();
  };

  if (load.kind === 'loading') return <p className="lb-empty">{t('library.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="lb-page">
        <h1 className="lb-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('library.states.goToSignIn')}
          </Link>
        )}
        {load.reason === 'not_configured' && <p className="lb-hint">{t('library.states.notConfiguredHint')}</p>}
      </div>
    );
  }

  return (
    <div className="lb-page">
      <header>
        <p className="lb-eyebrow">{t('library.eyebrow')}</p>
        <h1 className="lb-title">{t('library.returnsTitle')}</h1>
        <p className="lb-sub">{t('library.returnsSub')}</p>
      </header>

      {problem && <p className="lb-problem">{problem}</p>}
      {notice && (
        <p className="lb-saved">
          <Check size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      <section className="lb-card">
        <div className="lb-bar">
          <span className="lb-count lb-count--strong">{t('library.openCount', { count: load.open.length })}</span>
        </div>
        {load.open.length === 0 ? (
          <p className="lb-empty">{t('library.openEmpty')}</p>
        ) : (
          <table className="lb-table">
            <thead>
              <tr>
                <th scope="col">{t('library.columns.code')}</th>
                <th scope="col">{t('library.columns.name')}</th>
                <th scope="col">{t('library.columns.holder')}</th>
                <th scope="col">{t('library.columns.dueOn')}</th>
                <th scope="col">{t('library.columns.condition')}</th>
                <th scope="col">{t('library.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {load.open.map((loan) => (
                <tr key={loan.loanId} data-state={loan.daysOverdue != null ? 'overdue' : 'on_loan'}>
                  <td data-label={t('library.columns.code')}>
                    <span className="lb-code" dir="ltr">
                      {loan.code}
                    </span>
                  </td>
                  <td data-label={t('library.columns.name')}>{arabic ? loan.nameAr : (loan.nameEn ?? loan.nameAr)}</td>
                  <td data-label={t('library.columns.holder')}>
                    {loan.memberName}
                    <span className="lb-meta" dir="ltr">
                      {loan.scoutCode}
                    </span>
                  </td>
                  <td data-label={t('library.columns.dueOn')} className="lb-num">
                    {loan.dueOn}
                    {loan.daysOverdue != null && (
                      <span className="lb-late"> {t('library.daysLate', { count: loan.daysOverdue })}</span>
                    )}
                  </td>
                  <td data-label={t('library.columns.condition')}>
                    <select
                      className="as-select lb-select"
                      aria-label={`${t('library.columns.condition')} ${loan.code}`}
                      value={conditions[loan.loanId] ?? ''}
                      onChange={(event) =>
                        setConditions({ ...conditions, [loan.loanId]: event.target.value as ReturnCondition | '' })
                      }
                      disabled={!load.capabilities.return}
                    >
                      <option value="">{t('library.condition.pick')}</option>
                      {RETURN_CONDITIONS.map((condition) => (
                        <option key={condition} value={condition}>
                          {t(`library.condition.${condition}`)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-label={t('library.columns.actions')}>
                    {load.capabilities.return ? (
                      <button
                        type="button"
                        className="as-btn as-btn--sm as-btn--primary"
                        onClick={() => void takeBack(loan)}
                        disabled={busy === loan.loanId}
                      >
                        <Undo2 size={13} aria-hidden="true" /> {t('library.takeBack')}
                      </button>
                    ) : (
                      <span className="lb-hint">{t('library.readOnly')}</span>
                    )}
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
