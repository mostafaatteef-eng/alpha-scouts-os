import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, HandHelping } from 'lucide-react';
import {
  getLibraryRepository,
  type Capabilities,
  type ItemOption,
  type LibraryLoan as Loan,
  type MemberOption,
} from '../../core/library';
import { DateField } from '../components/DateField';
import './library.css';

/** The day `days` from today, as the date field wants it. The server decides whether it is acceptable. */
export function dayFromNow(days: number): string {
  const now = new Date();
  now.setDate(now.getDate() + days);
  return now.toISOString().slice(0, 10);
}

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; capabilities: Capabilities; items: ItemOption[]; members: MemberOption[]; out: Loan[] };

/**
 * Lending: pick the copy, pick the member, say when it is due.
 *
 * The item list holds only what is on the shelf (`app.library_available_items`), so the commonest mistake — lending a
 * copy that is already out — cannot be made from this screen at all. The server still refuses it: a screen that
 * offers only the right options is a convenience, not a rule.
 */
export function LibraryLoan() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getLibraryRepository();
  const [params] = useSearchParams();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [itemQuery, setItemQuery] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [itemId, setItemId] = useState<string | null>(params.get('item'));
  const [memberId, setMemberId] = useState<string | null>(null);
  const [dueOn, setDueOn] = useState(dayFromNow(14));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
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
    if (!capabilities.data.lend) {
      setLoad({ kind: 'failed', messageKey: 'library.states.forbidden', reason: 'forbidden' });
      return;
    }
    const [items, members, out] = await Promise.all([
      repo.availableItems(itemQuery),
      repo.members(memberQuery),
      repo.loans('open'),
    ]);
    if (!items.ok) {
      setLoad({ kind: 'failed', messageKey: items.messageKey, reason: items.reason });
      return;
    }
    if (!members.ok) {
      setLoad({ kind: 'failed', messageKey: members.messageKey, reason: members.reason });
      return;
    }
    setLoad({
      kind: 'ready',
      capabilities: capabilities.data,
      items: items.data,
      members: members.data,
      out: out.ok ? out.data : [],
    });
  }, [repo, itemQuery, memberQuery]);

  useEffect(() => {
    void read();
  }, [read]);

  const lend = async () => {
    setProblem(null);
    setNotice(null);
    if (!itemId) {
      setProblem(t('library.problem.item_required'));
      return;
    }
    if (!memberId) {
      setProblem(t('library.problem.member_required'));
      return;
    }
    setBusy(true);
    const result = await repo.createLoan(itemId, memberId, dueOn, note);
    setBusy(false);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`library.problem.${result.refusal.code}`, result.refusal.params)
          : t(`library.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
      );
      return;
    }
    setNotice(t('library.notices.lent', { code: result.code ?? '', due: dueOn }));
    setItemId(null);
    setMemberId(null);
    setNote('');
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
        <h1 className="lb-title">{t('library.lendTitle')}</h1>
        <p className="lb-sub">{t('library.lendSub')}</p>
      </header>

      {problem && <p className="lb-problem">{problem}</p>}
      {notice && (
        <p className="lb-saved">
          <Check size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      <section className="lb-card">
        <div className="lb-pickers">
          <div className="lb-picker">
            <label className="lb-label" htmlFor="lb-item-search">
              {t('library.pickItem')}
            </label>
            <input
              id="lb-item-search"
              type="search"
              className="as-input"
              value={itemQuery}
              onChange={(event) => setItemQuery(event.target.value)}
              placeholder={t('library.search')}
            />
            {load.items.length === 0 ? (
              <p className="lb-hint">{t('library.nothingAvailable')}</p>
            ) : (
              <ul className="lb-picker__list" role="listbox" aria-label={t('library.pickItem')}>
                {load.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="lb-picker__row"
                      aria-selected={itemId === item.id}
                      onClick={() => setItemId(item.id)}
                    >
                      <span className="lb-code" dir="ltr">
                        {item.code}
                      </span>
                      <span>{item.label}</span>
                      <span className="lb-picker__meta">{t(`library.kind.${item.kind}`)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="lb-picker">
            <label className="lb-label" htmlFor="lb-member-search">
              {t('library.pickMember')}
            </label>
            <input
              id="lb-member-search"
              type="search"
              className="as-input"
              value={memberQuery}
              onChange={(event) => setMemberQuery(event.target.value)}
              placeholder={t('library.search')}
            />
            {load.members.length === 0 ? (
              <p className="lb-hint">{t('library.noMembers')}</p>
            ) : (
              <ul className="lb-picker__list" role="listbox" aria-label={t('library.pickMember')}>
                {load.members.map((member) => (
                  <li key={member.id}>
                    <button
                      type="button"
                      className="lb-picker__row"
                      aria-selected={memberId === member.id}
                      onClick={() => setMemberId(member.id)}
                    >
                      <span>{member.label}</span>
                      <span className="lb-picker__meta" dir="ltr">
                        {member.detail ?? ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="lb-form">
          <DateField label={t('library.fields.dueOn')} value={dueOn} onChange={setDueOn} mode="date" required />
          <div className="lb-field lb-field--wide">
            <label className="lb-label" htmlFor="lb-loan-note">
              {t('library.fields.note')}
            </label>
            <input
              id="lb-loan-note"
              className="as-input"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <div className="lb-actions">
            <button type="button" className="as-btn as-btn--primary" onClick={() => void lend()} disabled={busy}>
              <HandHelping size={14} aria-hidden="true" /> {busy ? t('library.saving') : t('library.lend')}
            </button>
            <Link className="as-btn" to="/admin/library">
              {t('library.backToItems')}
            </Link>
          </div>
        </div>
      </section>

      <section className="lb-card">
        <h2 className="lb-h2">{t('library.outNow')}</h2>
        {load.out.length === 0 ? (
          <p className="lb-empty">{t('library.outEmpty')}</p>
        ) : (
          <table className="lb-table">
            <thead>
              <tr>
                <th scope="col">{t('library.columns.code')}</th>
                <th scope="col">{t('library.columns.name')}</th>
                <th scope="col">{t('library.columns.holder')}</th>
                <th scope="col">{t('library.columns.dueOn')}</th>
              </tr>
            </thead>
            <tbody>
              {load.out.map((loan) => (
                <tr key={loan.loanId} data-state={loan.daysOverdue != null ? 'overdue' : 'on_loan'}>
                  <td data-label={t('library.columns.code')}>
                    <span className="lb-code" dir="ltr">
                      {loan.code}
                    </span>
                  </td>
                  <td data-label={t('library.columns.name')}>{arabic ? loan.nameAr : (loan.nameEn ?? loan.nameAr)}</td>
                  <td data-label={t('library.columns.holder')}>{loan.memberName}</td>
                  <td data-label={t('library.columns.dueOn')} className="lb-num">
                    {loan.dueOn}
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
