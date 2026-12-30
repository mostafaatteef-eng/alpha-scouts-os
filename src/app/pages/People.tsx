import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import { getPeopleRepository, type PersonRow } from '../../core/people';

/**
 * «الأشخاص»: everyone in one list, with what each person actually has.
 *
 * The two screens it replaces — the member register and the accounts screen — stay reachable for the detail work
 * (a row links to the record it names), but the nav offers one entry instead of two. The owner's decision: merge the
 * screen, not the data. The column that says «سجل» / «حساب» / «الاتنين» is the whole point — it is what makes the
 * difference between a scout and a leader visible instead of implied.
 */
type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: PersonRow[] };

export function People() {
  const { t } = useTranslation();
  const repo = useMemo(() => getPeopleRepository(), []);
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    void repo.list().then((result) => {
      if (!alive) return;
      if (result.ok) setState({ kind: 'ready', rows: result.rows });
      else setState({ kind: 'failed', messageKey: result.messageKey });
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  const kindOf = (row: PersonRow) =>
    row.hasRecord && row.hasAccount ? 'both' : row.hasRecord ? 'record' : 'account';

  return (
    <div className="as-stack">
      <h1 className="as-h1">
        <Users size={18} /> {t('people.title')}
      </h1>
      <p className="as-sm">{t('people.intro')}</p>

      <section className="as-card">
        <div className="as-card__body as-stack">
          {state.kind === 'loading' ? <p className="as-sm">{t('people.states.loading')}</p> : null}
          {state.kind === 'failed' ? <p className="as-sm">{t(state.messageKey)}</p> : null}
          {state.kind === 'ready' && state.rows.length === 0 ? <p className="as-sm">{t('people.empty')}</p> : null}
          {state.kind === 'ready' && state.rows.length > 0 ? (
            {/* The table is wider than a phone. Scrolled inside its own box rather than clipped: the action column is
                the way into the record and the account, and a column nobody can reach is a screen that offers nothing. */}
            <div style={{ overflowX: 'auto' }}>
            <table className="as-table">
              <thead>
                <tr>
                  <th>{t('people.cols.name')}</th>
                  <th>{t('people.cols.has')}</th>
                  <th>{t('people.cols.identifier')}</th>
                  <th>{t('people.cols.action')}</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.map((row) => (
                  <tr key={row.key}>
                    <td>{row.fullName}</td>
                    <td>
                      <span className={`as-chip as-chip--${kindOf(row)}`}>{t(`people.kind.${kindOf(row)}`)}</span>
                    </td>
                    <td dir="ltr">
                      {row.hasRecord && row.scoutCode ? row.scoutCode : null}
                      {row.hasRecord && row.hasAccount ? ' · ' : null}
                      {row.hasAccount && row.loginCode ? row.loginCode : null}
                    </td>
                    <td>
                      {/* Both of a person's sides sit in one cell, side by side: the record and the account are two
                          things a person can have, not two screens to choose between. The footer that sent the reader
                          to «سجل الأعضاء» and «الحسابات» is gone for the same reason — the owner's words: the accounts
                          belong beside each person's record, so that this is one screen. */}
                      <span className="as-row">
                        {row.memberId ? (
                          <Link className="as-btn as-btn--sm" to={`/admin/members/${row.memberId}`}>
                            {t('people.actions.openRecord')}
                          </Link>
                        ) : null}
                        {row.hasAccount ? (
                          <Link className="as-btn as-btn--sm" to="/admin/accounts">
                            {t('people.actions.openAccounts')}
                          </Link>
                        ) : null}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
