import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarCheck, UserRound, Wallet } from 'lucide-react';
import { formatDate, formatMoneyMinor } from '../../core/format';
import {
  getParentRepository,
  type ChildFees,
  type ParentChild,
} from '../../core/parent';
import './parent-portal.css';

/**
 * The guardian's two screens: who my children are, and what I owe.
 *
 * Two rules the screens share, because they are the same rule:
 *
 *  * **Nothing here is asked for.** No screen takes a member id in the path or in the call. The server reads the
 *    guardian link from the signed-in account (`app.my_children` and `app.my_child_fees`, 0180), so a parent cannot
 *    point either screen at somebody else's child — there is nothing to point.
 *  * **An account with no children is not an error.** That state is reachable (a parent role is assigned before the
 *    register is filled in), so it gets a sentence that says what to do, not a red box.
 *
 * And one it will not do: a missing number is not a zero. A child with no invoice has nothing to pay, which is not the
 * same as a balance of zero on an invoice that exists.
 *
 * Money is piastres in the database and is formatted once, here, by `formatMoneyMinor` — the same function the
 * finance screens use, so a parent and the treasurer read the same figure.
 */

type Load<T> =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: T };

const RELATION_LABEL: Record<string, string> = {
  father: 'parent.relation.father',
  mother: 'parent.relation.mother',
  guardian: 'parent.relation.guardian',
};

function useParentRead<T>(read: () => Promise<{ ok: boolean; data?: T; messageKey?: string }>) {
  // The read is held in a ref and the effect runs once: a screen that re-read on every render would loop, because the
  // caller's arrow is a new function each time.
  const held = useRef(read);
  held.current = read;
  const [state, setState] = useState<Load<T>>({ kind: 'loading' });
  const run = useCallback(async () => {
    setState({ kind: 'loading' });
    const result = await held.current();
    if (!result.ok) {
      setState({ kind: 'failed', messageKey: result.messageKey ?? 'parent.states.error' });
      return;
    }
    setState({ kind: 'ready', data: result.data as T });
  }, []);
  useEffect(() => {
    void run();
  }, [run]);
  return { state, reload: run };
}

function PageHead({ eyebrow, title, hint }: { eyebrow: string; title: string; hint: string }) {
  return (
    <header className="pp-head">
      <p className="pp-eyebrow">{eyebrow}</p>
      <h1 className="pp-title">{title}</h1>
      <p className="pp-hint">{hint}</p>
    </header>
  );
}

function StateCard({ messageKey }: { messageKey: string }) {
  const { t } = useTranslation();
  return (
    <div className="pp-state pp-state--card" role="status">
      <p>{t(messageKey)}</p>
    </div>
  );
}

/** The sentence a parent reads when the register has not linked them to a scout yet. */
function Unlinked() {
  const { t } = useTranslation();
  return (
    <div className="pp-state pp-state--card" role="status">
      <UserRound aria-hidden="true" size={22} />
      <p className="pp-state-title">{t('parent.unlinked.title')}</p>
      <p className="pp-state-body">{t('parent.unlinked.body')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- the children

export function ParentHome() {
  const { t } = useTranslation();
  const repo = getParentRepository();
  const { state } = useParentRead(() => repo.children());

  return (
    <div className="pp-page">
      <PageHead eyebrow={t('parent.home.eyebrow')} title={t('parent.home.title')} hint={t('parent.home.hint')} />

      {state.kind === 'loading' && <p className="pp-state">{t('parent.states.loading')}</p>}
      {state.kind === 'failed' && <StateCard messageKey={state.messageKey} />}
      {state.kind === 'ready' && !state.data.linked && <Unlinked />}

      {state.kind === 'ready' && state.data.linked && (
        <ul className="pp-children">
          {state.data.children.map((child: ParentChild) => (
            <li key={child.memberId} className="pp-child">
              <div className="pp-child-head">
                <div>
                  <p className="pp-child-name">{child.name}</p>
                  <p className="pp-child-meta">
                    <span className="pp-code">{child.scoutCode}</span>
                    {child.stageNameAr && <span>{child.stageNameAr}</span>}
                    {child.unitNameAr && <span>{child.unitNameAr}</span>}
                  </p>
                </div>
                <span className={`pp-chip pp-chip--${child.status}`}>{t(`parent.status.${child.status}`)}</span>
              </div>

              <dl className="pp-facts">
                {child.relation && (
                  <div>
                    <dt>{t('parent.home.relation')}</dt>
                    <dd>{t(RELATION_LABEL[child.relation] ?? child.relation)}</dd>
                  </div>
                )}
                {child.joinedOn && (
                  <div>
                    <dt>{t('parent.home.joined')}</dt>
                    <dd>{formatDate(child.joinedOn)}</dd>
                  </div>
                )}
                {child.birthDate && (
                  <div>
                    <dt>{t('parent.home.birth')}</dt>
                    <dd>{formatDate(child.birthDate)}</dd>
                  </div>
                )}
              </dl>

              <nav className="pp-links" aria-label={t('parent.home.links')}>
                <Link to="/parent/attendance">
                  <CalendarCheck aria-hidden="true" size={16} /> {t('parent.home.attendance')}
                </Link>
                <Link to="/parent/fees">
                  <Wallet aria-hidden="true" size={16} /> {t('parent.home.fees')}
                </Link>
              </nav>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the money

export function ParentFees() {
  const { t } = useTranslation();
  const repo = getParentRepository();
  const { state } = useParentRead(() => repo.fees());

  return (
    <div className="pp-page">
      <PageHead eyebrow={t('parent.fees.eyebrow')} title={t('parent.fees.title')} hint={t('parent.fees.hint')} />

      {state.kind === 'loading' && <p className="pp-state">{t('parent.states.loading')}</p>}
      {state.kind === 'failed' && <StateCard messageKey={state.messageKey} />}
      {state.kind === 'ready' && !state.data.linked && <Unlinked />}

      {state.kind === 'ready' && state.data.linked && (
        <>
          <p className="pp-total">
            <span>{t('parent.fees.total')}</span>
            <strong>{formatMoneyMinor(state.data.outstandingMinor)}</strong>
          </p>

          <ul className="pp-children">
            {state.data.children.map((child: ChildFees) => (
              <li key={child.memberId} className="pp-child">
                <div className="pp-child-head">
                  <div>
                    <p className="pp-child-name">{child.name}</p>
                    <p className="pp-child-meta">
                      <span className="pp-code">{child.scoutCode}</span>
                    </p>
                  </div>
                  <span className={`pp-chip ${child.outstandingMinor > 0 ? 'pp-chip--warn' : 'pp-chip--good'}`}>
                    {child.outstandingMinor > 0
                      ? formatMoneyMinor(child.outstandingMinor)
                      : t('parent.fees.nothingDue')}
                  </span>
                </div>

                {child.invoices.length === 0 ? (
                  <p className="pp-note">{t('parent.fees.noInvoices')}</p>
                ) : (
                  <table className="pp-table">
                    <caption className="pp-sr">{t('parent.fees.tableCaption', { name: child.name })}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t('parent.fees.number')}</th>
                        <th scope="col">{t('parent.fees.kind')}</th>
                        <th scope="col">{t('parent.fees.due')}</th>
                        <th scope="col">{t('parent.fees.totalCol')}</th>
                        <th scope="col">{t('parent.fees.paidAndCredited')}</th>
                        <th scope="col">{t('parent.fees.balance')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {child.invoices.map((invoice) => (
                        <tr key={invoice.invoiceId}>
                          <td className="pp-code" data-label={t('parent.fees.number')}>{invoice.number}</td>
                          <td data-label={t('parent.fees.kind')}>{t(`parent.fees.kindName.${invoice.kind}`)}</td>
                          <td data-label={t('parent.fees.due')}>{formatDate(invoice.dueOn)}</td>
                          <td data-label={t('parent.fees.totalCol')}>{formatMoneyMinor(invoice.totalMinor)}</td>
                          <td data-label={t('parent.fees.paidAndCredited')}>{formatMoneyMinor(invoice.paidMinor + invoice.creditsMinor)}</td>
                          <td className={invoice.balanceMinor > 0 ? 'pp-owed' : ''} data-label={t('parent.fees.balance')}>
                            {formatMoneyMinor(invoice.balanceMinor)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </li>
            ))}
          </ul>

          <p className="pp-note">{t('parent.fees.howToPay')}</p>
        </>
      )}
    </div>
  );
}
