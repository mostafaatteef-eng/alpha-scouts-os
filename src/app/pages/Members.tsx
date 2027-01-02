import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SkeletonStack } from '../../ui/Skeleton';
import { Link, useSearchParams } from 'react-router-dom';
import { TriangleAlert, UserPlus } from 'lucide-react';
import { formatCode, formatNumber } from '../../core/format';
import {
  getMembersRepository,
  type MemberStatus,
  type MembersFailureReason,
  type MembersPage,
} from '../../core/members';
import { getDistributionRepository } from '../../core/members/distribution';
import { getPeopleRepository, type PersonRow } from '../../core/people';
import { EmptyState } from '../components/EmptyState';
import { useAreaBase } from '../portalBase';
import './members.css';
import { MemberStatusMark } from '../components/Marks';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: MembersFailureReason }
  | { kind: 'ready'; page: MembersPage };

/** A unit the list can be narrowed to. The stage's intake unit is offered like any other: it is where unplaced members sit. */
interface UnitChoice {
  unitId: string;
  nameAr: string;
  nameEn: string;
  stageNameAr: string;
}

/**
 * Whether a person has a login, asked of the one read that knows: `people_directory` (0178). It is a filter of the
 * registry, not a second screen — the owner's decision of 2027-01-02, when «الأشخاص» stopped being a tab of its own.
 */
type AccountFilter = 'all' | 'with' | 'without' | 'pending';
const ACCOUNT_FILTERS: AccountFilter[] = ['all', 'with', 'without', 'pending'];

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
  const [unitId, setUnitId] = useState('');
  const [units, setUnits] = useState<UnitChoice[]>([]);
  const [offset, setOffset] = useState(0);
  /** Off by default: the rows the tests made are not on a school's roster (0314). */
  const [showTest, setShowTest] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [params] = useSearchParams();
  // An old link to `/admin/people` lands on this screen with the filter already set, so the row someone was looking
  // for is still in front of them.
  const [account, setAccount] = useState<AccountFilter>(() => {
    const asked = params.get('account');
    return asked === 'with' || asked === 'without' || asked === 'pending' ? asked : 'all';
  });
  const [people, setPeople] = useState<{ kind: 'loading' | 'ready' | 'failed'; rows: PersonRow[] }>({ kind: 'loading', rows: [] });
  const pageSize = 50;
  const repo = getMembersRepository();
  // The registry is mounted in the leader portal too (0254): a row opens the member's file at the address of the portal
  // the person is already inside.
  const base = useAreaBase();

  // The units this person may narrow by. A failed answer leaves the filter empty rather than drawing units that are
  // not there: the list itself still works, and the filter is an addition, not the screen.
  useEffect(() => {
    let alive = true;
    void getDistributionRepository().load().then((result) => {
      if (!alive || !result.ok) return;
      setUnits(
        result.snapshot.stages.flatMap((stage) =>
          stage.units
            .filter((unit) => unit.active)
            .map((unit) => ({
              unitId: unit.unitId,
              nameAr: unit.unitNameAr,
              nameEn: unit.unitNameEn,
              stageNameAr: stage.nameAr,
            })),
        ),
      );
    });
    return () => {
      alive = false;
    };
  }, []);

  // Who has a login. One read for the screen: the rows it returns are also the people who have an account and no
  // member record, which the registry cannot show and which would otherwise vanish with the tab that used to list them.
  useEffect(() => {
    let alive = true;
    void getPeopleRepository().list().then((result) => {
      if (!alive) return;
      setPeople(result.ok ? { kind: 'ready', rows: result.rows } : { kind: 'failed', rows: [] });
    });
    return () => {
      alive = false;
    };
  }, []);

  const withAccount = useMemo(
    () => new Set(people.rows.filter((person) => person.memberId && person.hasAccount).map((person) => person.memberId as string)),
    [people],
  );
  const pending = useMemo(
    () => new Set(people.rows.filter((person) => person.memberId && person.accountState === 'pending').map((person) => person.memberId as string)),
    [people],
  );
  const stateOf = useMemo(
    () => new Map(people.rows.filter((person) => person.memberId).map((person) => [person.memberId as string, person.accountState])),
    [people],
  );
  const accountOnly = useMemo(
    () => people.rows.filter((person) => person.hasAccount && !person.hasRecord),
    [people],
  );

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    // The account filter is not a question the registry can answer: `search_members` knows the member row, and whether
    // that person has a login lives in the accounts. So a filtered view reads one wide page of the registry and narrows
    // it here, and the count under the list is the count of the rows that matched — not of the page.
    const filtered = account !== 'all';
    if (filtered && people.kind !== 'ready') return;
    void repo.search({
      search: applied, status, unitId: unitId || null,
      limit: filtered ? 200 : pageSize, offset: filtered ? 0 : offset, includeSynthetic: showTest,
    }).then((result) => {
      if (!alive) return;
      if (!result.ok) {
        setState({ kind: 'failed', reason: result.reason });
        return;
      }
      if (!filtered) {
        if (offset > 0 && offset >= result.page.total) {
          setOffset(Math.max(0, Math.floor((result.page.total - 1) / pageSize) * pageSize));
          return;
        }
        setState({ kind: 'ready', page: result.page });
        return;
      }
      const rows = result.page.rows.filter((row) =>
        account === 'pending' ? pending.has(row.memberId) : withAccount.has(row.memberId) === (account === 'with'));
      setState({ kind: 'ready', page: { rows: rows.slice(offset, offset + pageSize), total: rows.length } });
    }).catch(() => { if (alive) setState({ kind: 'failed', reason: 'error' }); });
    return () => {
      alive = false;
    };
  }, [repo, applied, status, unitId, offset, attempt, showTest, account, people, withAccount, pending]);

  const arabic = i18n.language !== 'en';
  const name = (ar: string, en: string | null) => (arabic ? ar : (en ?? ar));

  const header = (
    <div className="mb-head">
      <div className="mb-head__text">
        <p className="mb-eyebrow">{t('members.eyebrow')}</p>
        <h1 className="mb-title">
          <span className="mb-title__gold">{t('members.title')}</span>
          <span className="mb-title__sub">{t('members.subtitle')}</span>
        </h1>
        <svg className="mb-squiggle" viewBox="0 0 260 12" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M2 8C20 2 32 12 52 6s30-4 48 2 34 3 52-3 32 2 50 5 34 1 56-4"
            fill="none"
            stroke="var(--as-gold)"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.8"
          />
        </svg>
      </div>
      <Link className="as-btn as-btn--primary mb-head__action" to="/admin/admissions/new">
        <UserPlus size={16} aria-hidden="true" /> {t('members.newMember')}
      </Link>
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
          {state.reason === 'no_session' ? (
            <Link className="as-btn as-btn--primary" to="/login">
              {t('members.states.goToSignIn')}
            </Link>
          ) : null}
          {state.reason === 'error' ? <button className="as-btn" type="button" onClick={() => setAttempt(n => n + 1)}>{t('members.retry')}</button> : null}
        </div>
      </>
    );
  }

  return (
    <>
      {header}

      <div className="mb-toolbar">
        <form
          className="mb-search"
          onSubmit={(event) => {
            event.preventDefault();
            setOffset(0);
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

        <div className="mb-chips" role="group" aria-label={t('members.filterLabel')}>
          {FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              className={`mb-chip${status === filter.status ? ' is-active' : ''}`}
              aria-pressed={status === filter.status}
              onClick={() => { setOffset(0); setStatus(filter.status); }}
            >
              {t(`members.filters.${filter.key}`)}
            </button>
          ))}
        </div>

        {/* Who has a login. The same list, narrowed — not a second screen (2027-01-02). */}
        <div className="mb-chips" role="group" aria-label={t('members.accountFilterLabel')}>
          {ACCOUNT_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              className={`mb-chip${account === value ? ' is-active' : ''}`}
              aria-pressed={account === value}
              onClick={() => { setOffset(0); setAccount(value); }}
            >
              {t(`members.account.${value}`)}
            </button>
          ))}
        </div>

        {/* The rows the tests made are off the roster by default; this is the only way back to them (0314). */}
        <label className="mb-test-toggle">
          <input
            className="mb-test-toggle__box"
            type="checkbox"
            checked={showTest}
            onChange={(event) => { setOffset(0); setShowTest(event.target.checked); }}
          />
          <span>{t('members.showTest')}</span>
        </label>

        {units.length > 0 ? (
          <label className="mb-unit-filter">
            <span>{t('members.unitFilter')}</span>
            <select
              className="as-input mb-unit-filter__select"
              value={unitId}
              onChange={(event) => { setOffset(0); setUnitId(event.target.value); }}
            >
              <option value="">{t('members.unitFilterAll')}</option>
              {units.map((unit) => (
                <option key={unit.unitId} value={unit.unitId}>
                  {name(unit.nameAr, unit.nameEn)}
                  {/* The stage is a suffix only when the name does not already say it: the unplaced bucket is named
                      «غير موزعين — الأشبال», so appending the stage read «غير موزعين — الأشبال — الأشبال». */}
                  {arabic && unit.stageNameAr && !unit.nameAr.includes(unit.stageNameAr) ? ` — ${unit.stageNameAr}` : ''}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {state.kind === 'loading' ? (
        <div className="as-sm as-muted">
          <SkeletonStack rows={6} label={t('members.states.loading')} />
        </div>
      ) : state.page.rows.length === 0 ? (
        <EmptyState
          mark="roster"
          title={t('members.states.empty')}
          hint={t('members.states.emptyHint')}
          action={{ label: t('members.states.emptyAction'), href: `${base}/members/new` }}
        />
      ) : (
        <>
          <div className="mb-count" data-testid="members-count">
            {state.page.rows.length === state.page.total ? (
              <>
                <b>{formatNumber(state.page.total)}</b>
                <span>{t('members.countLabel')}</span>
              </>
            ) : (
              <span>
                {t('members.showingShort', {
                  shown: formatNumber(offset + state.page.rows.length),
                  total: formatNumber(state.page.total),
                })}
              </span>
            )}
          </div>

          <div className="mb-card">
            <table className="as-table mb-table">
              <thead>
                <tr>
                  <th scope="col">{t('members.table.name')}</th>
                  <th scope="col">{t('members.table.code')}</th>
                  <th scope="col" data-col="optional">
                    {t('members.table.stage')}
                  </th>
                  <th scope="col">{t('members.table.unit')}</th>
                  <th scope="col">{t('members.table.status')}</th>
                  <th scope="col">{t('members.table.account')}</th>
                </tr>
              </thead>
              <tbody>
                {state.page.rows.map((member) => (
                  <tr key={member.memberId}>
                    <td>
                      <span className="mb-person">
                        <span className={`mb-arch${member.status === 'active' ? '' : ' is-gold'}`} aria-hidden="true">
                          {member.nameAr.trim().replace(/^[أا]\.\s*/, '').slice(0, 1)}
                        </span>
                        <Link className="mb-person__name mb-person__link" to={`${base}/members/${member.memberId}`}>{name(member.nameAr, member.nameEn)}</Link>
                        {member.synthetic ? (
                          <span className="as-badge as-badge--warning">{t('members.synthetic')}</span>
                        ) : null}
                        {/* On a phone the account column has no room of its own, so the state rides under the name: the
                            same fact, in the place the eye already is. */}
                        <span className={`mb-account mb-account--inline${stateOf.get(member.memberId) === 'active' ? ' mb-account--active' : stateOf.get(member.memberId) === 'pending' ? ' mb-account--pending' : ' as-muted'}`}>
                          {stateOf.get(member.memberId) === 'active'
                            ? t('members.accountState.active')
                            : stateOf.get(member.memberId) === 'pending'
                              ? t('members.accountState.pending')
                              : t('members.accountState.none')}
                        </span>
                      </span>
                    </td>
                    <td>
                      <bdi dir="ltr" className="mb-code">
                        {formatCode(member.scoutCode)}
                      </bdi>
                    </td>
                    <td data-col="optional">
                      <span className="mb-stage">{name(member.stageNameAr, member.stageNameEn)}</span>
                    </td>
                    <td className="mb-unit">{name(member.unitNameAr, member.unitNameEn)}</td>
                    <td>
                      <span className={`mb-status mb-status--${member.status}`}>
                        <MemberStatusMark state={member.status} />
                        {t(`members.status.${member.status}`)}
                      </span>
                    </td>
                    <td>
                      {/* The account the member has had since his record was made (0387): pending until he activates it
                          with a code, active after. A row with no account row at all is a data gap and says so. */}
                      {stateOf.get(member.memberId) === 'active' ? (
                        <span className="mb-account mb-account--active">{t('members.accountState.active')}</span>
                      ) : stateOf.get(member.memberId) === 'pending' ? (
                        <span className="mb-account mb-account--pending">{t('members.accountState.pending')}</span>
                      ) : (
                        <span className="mb-account as-muted">{t('members.accountState.none')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {state.page.total > pageSize ? <div className="as-toolbar" aria-label={t('members.pagination')}>
            <button className="as-btn" type="button" disabled={offset === 0} onClick={() => setOffset(n => Math.max(0, n - pageSize))}>{t('members.previous')}</button>
            <span>{t('members.page', { page: formatNumber(Math.floor(offset / pageSize) + 1), pages: formatNumber(Math.ceil(state.page.total / pageSize)) })}</span>
            <button className="as-btn" type="button" disabled={offset + pageSize >= state.page.total} onClick={() => setOffset(n => n + pageSize)}>{t('members.next')}</button>
          </div> : null}
        </>
      )}

      {/* The rows the registry cannot hold: an account with no member record. They used to be the «الأشخاص» tab, and
          they are the reason that tab could not simply be dropped — a person with a login and no file is exactly the
          case the office has to see, so they stand under the list, counted, with the way to the accounts. */}
      {people.kind === 'ready' && accountOnly.length > 0 ? (
        <section className="as-card mb-accountonly">
          <div className="as-card__body as-stack">
            <div>
              <h2 className="as-h3">{t('members.accountOnly.title')}</h2>
              <p className="as-sm as-muted">{t('members.accountOnly.hint')}</p>
            </div>
            <p className="mb-count" data-testid="account-only-count">
              <b>{formatNumber(accountOnly.length)}</b>
              <span>{t('members.accountOnly.countLabel')}</span>
            </p>
            <ul className="mb-accountonly__list">
              {accountOnly.map((person) => (
                <li key={person.key}>
                  <span className="mb-accountonly__name">{person.fullName}</span>
                  <bdi dir="ltr" className="mb-code">{person.loginCode ?? ''}</bdi>
                  <Link className="as-btn as-btn--sm" to="/admin/accounts">{t('members.accountOnly.open')}</Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}
    </>
  );
}
