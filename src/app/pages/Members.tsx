import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { TriangleAlert, Users } from 'lucide-react';
import { formatCode, formatNumber } from '../../core/format';
import {
  getMembersRepository,
  type MemberStatus,
  type MembersFailureReason,
  type MembersPage,
} from '../../core/members';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: MembersFailureReason }
  | { kind: 'ready'; page: MembersPage };

const FILTERS: { key: string; status: MemberStatus | null }[] = [
  { key: 'all', status: null },
  { key: 'active', status: 'active' },
  { key: 'applicant', status: 'applicant' },
  { key: 'suspended', status: 'suspended' },
  { key: 'alumni', status: 'alumni' },
];

/**
 * The registry list.
 *
 * It shows the rows the database returns for this user and nothing else: no sample
 * members, no invented totals, and no "add" control before the enrolment module exists.
 */
export function Members() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [status, setStatus] = useState<MemberStatus | null>(null);
  const repo = getMembersRepository();

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.search({ search: applied, status }).then((result) => {
      if (!alive) return;
      setState(result.ok ? { kind: 'ready', page: result.page } : { kind: 'failed', reason: result.reason });
    });
    return () => {
      alive = false;
    };
  }, [repo, applied, status]);

  const arabic = i18n.language !== 'en';
  const name = (ar: string, en: string | null) => (arabic ? ar : (en ?? ar));

  const header = (
    <div className="as-pagehead">
      <div className="as-pagehead__text">
        <h1 className="as-h1">{t('members.title')}</h1>
        <span className="as-sm as-muted">{t('members.subtitle')}</span>
      </div>
    </div>
  );

  if (state.kind === 'failed') {
    const key =
      state.reason === 'not_configured'
        ? 'members.states.notConfigured'
        : state.reason === 'no_session'
          ? 'members.states.noSession'
          : 'members.states.error';
    return (
      <>
        {header}
        <div className={`as-state${state.reason === 'error' ? ' as-state--error' : ''}`}>
          <TriangleAlert aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t(key)}</div>
          <p className="as-state__body">{t(`${key}Body`)}</p>
          {state.reason === 'no_session' ? (
            <Link className="as-btn as-btn--primary" to="/login">
              {t('members.states.goToSignIn')}
            </Link>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <>
      {header}

      <form
        className="as-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(search);
        }}
      >
        <input
          className="as-input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('members.searchPlaceholder')}
          aria-label={t('members.searchPlaceholder')}
        />
        <button className="as-btn as-btn--primary" type="submit">
          {t('members.search')}
        </button>
      </form>

      <div className="as-toolbar" role="group" aria-label={t('members.filterLabel')}>
        {FILTERS.map((filter) => (
          <button
            key={filter.key}
            type="button"
            className="as-chip"
            aria-pressed={status === filter.status}
            onClick={() => setStatus(filter.status)}
          >
            {t(`members.filters.${filter.key}`)}
          </button>
        ))}
      </div>

      {state.kind === 'loading' ? (
        <p className="as-sm as-muted">{t('members.states.loading')}</p>
      ) : state.page.rows.length === 0 ? (
        <div className="as-state">
          <Users aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t('members.states.empty')}</div>
          <p className="as-state__body">{t('members.states.emptyBody')}</p>
        </div>
      ) : (
        <>
          <p className="as-xs as-faint" data-testid="members-count">
            <bdi dir="ltr">
              {t('members.showing', {
                shown: formatNumber(state.page.rows.length),
                total: formatNumber(state.page.total),
              })}
            </bdi>
          </p>
          <div className="as-tablewrap">
            <table className="as-table as-table--compact">
              <thead>
                <tr>
                  <th scope="col">{t('members.table.name')}</th>
                  <th scope="col">{t('members.table.code')}</th>
                  <th scope="col" data-col="optional">
                    {t('members.table.stage')}
                  </th>
                  <th scope="col">{t('members.table.unit')}</th>
                  <th scope="col">{t('members.table.status')}</th>
                </tr>
              </thead>
              <tbody>
                {state.page.rows.map((member) => (
                  <tr key={member.memberId}>
                    <td>
                      {name(member.nameAr, member.nameEn)}
                      {member.synthetic ? (
                        <span className="as-badge as-badge--warning"> {t('members.synthetic')}</span>
                      ) : null}
                    </td>
                    <td>
                      <bdi dir="ltr">{formatCode(member.scoutCode)}</bdi>
                    </td>
                    <td data-col="optional">{name(member.stageNameAr, member.stageNameEn)}</td>
                    <td>{name(member.unitNameAr, member.unitNameEn)}</td>
                    <td>
                      <span className={`as-badge as-badge--${member.status === 'active' ? 'success' : 'plain'}`}>
                        {t(`members.status.${member.status}`)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
