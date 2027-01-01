import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { BadgeCheck, CircleSlash, Clock, Medal, ScrollText, ShieldCheck, Undo2 } from 'lucide-react';
import {
  actionsFor,
  ALL_BADGE_CAPABILITIES,
  getBadgeRepository,
  type BadgeCapabilities,
  type BadgeLedger,
  type BadgeQueue,
  type BadgeRule,
  type BadgeState,
  type BadgeUnit,
  type LedgerBadge,
} from '../../core/badges';
import type { ProgrammeState } from '../../core/programme';
import { formatDate, formatNumber } from '../../core/format';
import './badges.css';
import { BadgeMark } from '../components/Marks';
import { EmptyState } from '../components/EmptyState';
import { SkeletonStack } from '../../ui/Skeleton';

/**
 * The badge screen: the three acts the curriculum's badge system needs — منح، اعتماد، سحب — over the 233 badges.
 *
 * Four rules this screen keeps:
 *
 *  * **it draws no control the server would refuse.** The five questions come from `app.badge_capabilities()` (0128),
 *    which answers with the same expressions the write functions ask (0127). A leader sees «منح» and not «اعتماد»;
 *    the administrator sees both. `actionsFor` is the one place that decides, so a row and the queue cannot disagree.
 *  * **granting is not approving.** A grant lands `pending` and does not count toward a rank until a hand that may
 *    approve has looked at it. The screen says so in the chip and in the count.
 *  * **every refusal is a sentence from the locales.** The server sends a code; the screen writes
 *    `badges.problem.<code>`. A rule change is one place, and a wording change is never a migration.
 *  * **nothing is invented.** The counts, the rank's requirement and the certificate's due day come from the server.
 *    A badge the extraction flagged is shown with its page and its state, and cannot be granted at all.
 */
type Load<T> = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: T };

/**
 * A rejected read is a failed read, never a read that never happened.
 *
 * The defect this closes: each reader set `loading` and then awaited a promise it did not catch. A rejection escaped
 * the effect, `setRoster` was never reached, and the card kept «جارٍ التحميل…» for as long as the tab stayed open.
 * `withDeadline` in the repository bounds the wait; this bounds the throw.
 */
const thrown = (error: unknown): { ok: false; reason: 'error'; messageKey: string } => {
  if (typeof console !== 'undefined') console.error('badges read failed', error);
  return { ok: false, reason: 'error', messageKey: 'badges.states.failed' };
};
type Tab = 'ledger' | 'queue' | 'rules';
type FormKind = 'grant' | 'reject' | 'revoke';
type Form = { badgeId: string; kind: FormKind; text: string };

export function Badges() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getBadgeRepository();

  const [caps, setCaps] = useState<BadgeCapabilities>(ALL_BADGE_CAPABILITIES);
  const [tab, setTab] = useState<Tab>('ledger');
  const [units, setUnits] = useState<BadgeUnit[]>([]);
  const [unitId, setUnitId] = useState('');
  const [roster, setRoster] = useState<Load<ProgrammeState[]>>({ kind: 'loading' });
  const [memberId, setMemberId] = useState<string | null>(null);
  const [ledger, setLedger] = useState<Load<BadgeLedger>>({ kind: 'loading' });
  const [queue, setQueue] = useState<Load<BadgeQueue>>({ kind: 'loading' });
  const [rules, setRules] = useState<BadgeRule[]>([]);
  const [stateFilter, setStateFilter] = useState<'all' | BadgeState>('all');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const readCaps = useCallback(async () => {
    const result = await guard(() => repo.capabilities(), () => setRoster({ kind: 'failed', messageKey: 'badges.states.failed' }));
    if (!result) return;;
    if (result.ok) setCaps(result.data);
  }, [repo]);

  const readUnits = useCallback(async () => {
    const result = await guard(() => repo.units().catch(thrown), () => setRoster({ kind: 'failed', messageKey: 'badges.states.failed' }));
    if (!result) return;
    if (!result.ok) {
      setRoster({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setUnits(result.data);
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  const readRoster = useCallback(
    async (unit: string) => {
      if (!unit) return;
      setRoster({ kind: 'loading' });
      const result = await guard(() => repo.roster(unit).catch(thrown), () => setRoster({ kind: 'failed', messageKey: 'badges.states.failed' }));
      if (!result) return;
      if (!result.ok) {
        setRoster({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setRoster({ kind: 'ready', data: result.data });
      setMemberId((current) =>
        current && result.data.some((row) => row.member.id === current) ? current : result.data[0]?.member.id ?? null,
      );
    },
    [repo],
  );

  const readQueue = useCallback(
    async (unit: string) => {
      if (!unit) return;
      setQueue({ kind: 'loading' });
      const result = await repo.queue(unit).catch(thrown);
      setQueue(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
    },
    [repo],
  );

  useEffect(() => {
    void readCaps();
    void readUnits();
    void (async () => {
      const result = await repo.rules();
      if (result.ok) setRules(result.data);
    })();
  }, [readCaps, readUnits, repo]);

  useEffect(() => {
    void readRoster(unitId);
    void readQueue(unitId);
  }, [readRoster, readQueue, unitId]);

  const readLedger = useCallback(
    async (member: string) => {
      setLedger({ kind: 'loading' });
      const result = await repo.ledger(member).catch(thrown);
      setLedger(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
    },
    [repo],
  );

  useEffect(() => {
    if (memberId) void readLedger(memberId);
  }, [memberId, readLedger]);

  const rows = roster.kind === 'ready' ? roster.data : [];
  const current = ledger.kind === 'ready' ? ledger.data : null;

  const shown = useMemo(() => {
    if (!current) return [];
    const needle = query.trim();
    return current.badges.filter((badge) => {
      const byState = stateFilter === 'all' ? true : badge.state === stateFilter;
      const byName = needle === '' || (badge.nameAr ?? '').includes(needle) || badge.code.includes(needle);
      return byState && byName;
    });
  }, [current, query, stateFilter]);

  /** One place that runs a write: the answer is the member's whole ledger, so the panel cannot half-update. */
  const run = async (
    action: () => Promise<{ ok: true; data: BadgeLedger } | { ok: false; messageKey: string }>,
    noticeKey = 'badges.notice.saved',
  ) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await action();
    setBusy(false);
    if (result.ok) {
      setLedger({ kind: 'ready', data: result.data });
      setForm(null);
      setNotice(t(noticeKey));
      void readRoster(unitId);
      void readQueue(unitId);
      return;
    }
    setProblem(t(result.messageKey));
  };

  const openForm = (badgeId: string, kind: FormKind) => {
    setProblem(null);
    setNotice(null);
    setForm({ badgeId, kind, text: '' });
  };

  const confirm = () => {
    if (!form || !memberId) return;
    const value = form.text.trim();
    if (form.kind !== 'grant' && value === '') return;
    if (form.kind === 'grant') void run(() => repo.grant(memberId, [form.badgeId], value), 'badges.notice.granted');
    if (form.kind === 'reject') void run(() => repo.reject(memberId, form.badgeId, value));
    if (form.kind === 'revoke') void run(() => repo.revoke(memberId, form.badgeId, value));
  };

  const approveRow = (badgeId: string) => {
    if (!memberId) return;
    void run(() => repo.approve(memberId, [badgeId]));
  };

  const approveAll = () => {
    if (queue.kind !== 'ready') return;
    const byMember = new Map<string, string[]>();
    for (const row of queue.data.rows) {
      byMember.set(row.memberId, [...(byMember.get(row.memberId) ?? []), row.badgeId]);
    }
    void (async () => {
      setBusy(true);
      setProblem(null);
      setNotice(null);
      for (const [member, badges] of byMember) {
        const result = await repo.approve(member, badges);
        if (!result.ok) {
          setBusy(false);
          setProblem(t(result.messageKey));
          void readQueue(unitId);
          return;
        }
      }
      setBusy(false);
      setNotice(t('badges.notice.approved', { count: queue.data.count }));
      void readQueue(unitId);
      if (memberId) void readLedger(memberId);
      void readRoster(unitId);
    })();
  };

  return (
    <div className="bd-page">
      <header>
        <p className="bd-eyebrow">{t('badges.eyebrow')}</p>
        <h1 className="bd-title">{t('badges.title')}</h1>
        <p className="bd-sub">{t('badges.subtitle')}</p>
      </header>

      <div className="bd-toolbar">
        <label className="bd-field">
          <span>{t('badges.units.label')}</span>
          <select className="bd-input" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>{unit.nameAr}</option>
            ))}
          </select>
        </label>
        <div className="bd-tabs" role="tablist" aria-label={t('badges.tabs.label')}>
          <button type="button" role="tab" aria-selected={tab === 'ledger'} className="bd-tab" onClick={() => setTab('ledger')}>
            <Medal size={15} aria-hidden="true" /> {t('badges.tabs.ledger')}
          </button>
          {caps.approve && (
            <button type="button" role="tab" aria-selected={tab === 'queue'} className="bd-tab" onClick={() => setTab('queue')}>
              <Clock size={15} aria-hidden="true" /> {t('badges.tabs.queue')}
              {queue.kind === 'ready' && queue.data.count > 0 && (
                <span className="bd-tab__count" dir="ltr">{formatNumber(queue.data.count)}</span>
              )}
            </button>
          )}
          <button type="button" role="tab" aria-selected={tab === 'rules'} className="bd-tab" onClick={() => setTab('rules')}>
            <ScrollText size={15} aria-hidden="true" /> {t('badges.tabs.rules')}
          </button>
        </div>
      </div>

      {tab === 'ledger' && (
        <div className="bd-grid">
          <section className="bd-card" aria-label={t('badges.roster.title')}>
            <h2 className="bd-card__title">{t('badges.roster.title')}</h2>
            {roster.kind === 'loading' && <SkeletonStack rows={5} label={t('badges.states.loading')} />}
            {roster.kind === 'failed' && (
              <div className="bd-state">
                <p>{t(roster.messageKey)}</p>
                <button type="button" className="as-btn as-btn--ghost" onClick={() => void readRoster(unitId)}>
                  {t('badges.roster.retry')}
                </button>
              </div>
            )}
            {roster.kind === 'ready' && rows.length === 0 && <p className="bd-state">{t('badges.roster.empty')}</p>}
            {rows.length > 0 && (
              <ul className="bd-roster">
                {rows.map((row) => (
                  <li key={row.member.id}>
                    <button
                      type="button"
                      className={`bd-row${row.member.id === memberId ? ' is-on' : ''}`}
                      onClick={() => { setMemberId(row.member.id); setForm(null); setProblem(null); setNotice(null); }}
                    >
                      <span className="bd-row__name">
                        {arabic ? `${row.member.firstNameAr} ${row.member.lastNameAr}` : (row.member.firstNameEn ?? row.member.firstNameAr)}
                      </span>
                      <span className="bd-row__meta">
                        {t('badges.roster.badges', { count: row.badgesTotal })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {current ? (
            <section className="bd-card bd-panel" aria-label={t('badges.panel.title')}>
              <h2 className="bd-card__title">
                {arabic ? `${current.member.firstNameAr} ${current.member.lastNameAr}`
                        : (current.member.firstNameEn ?? current.member.firstNameAr)}
              </h2>
              <p className="bd-panel__meta">
                <span dir="ltr">{current.member.scoutCode}</span> · {current.member.stageNameAr ?? ''} · {current.member.unitNameAr ?? ''}
              </p>

              <ul className="bd-counts">
                <li className="bd-count bd-count--approved">
                  <span className="bd-count__n" dir="ltr">{formatNumber(current.counts.approved)}</span>
                  <span className="bd-count__l">{t('badges.count.approved')}</span>
                </li>
                <li className="bd-count bd-count--pending">
                  <span className="bd-count__n" dir="ltr">{formatNumber(current.counts.pending)}</span>
                  <span className="bd-count__l">{t('badges.count.pending')}</span>
                </li>
                <li className="bd-count">
                  <span className="bd-count__n" dir="ltr">{formatNumber(current.counts.available)}</span>
                  <span className="bd-count__l">{t('badges.count.available')}</span>
                </li>
              </ul>

              {current.counts.pending > 0 && (
                <p className="bd-pending-note">{t('badges.panel.pendingNote')}</p>
              )}

              <p className="bd-rank">
                {current.rank.nextNameAr
                  ? t('badges.panel.rankRequirement', {
                      rank: current.rank.nextNameAr,
                      have: formatNumber(current.rank.badgesHave ?? 0),
                      need: current.rank.badgesNeed === null
                        ? t('badges.panel.unstated')
                        : formatNumber(current.rank.badgesNeed),
                    })
                  : t('badges.panel.noNext')}
              </p>

              <div className="bd-filters">
                <label className="bd-field">
                  <span>{t('badges.filters.state')}</span>
                  <select className="bd-input" value={stateFilter} onChange={(event) => setStateFilter(event.target.value as typeof stateFilter)}>
                    <option value="all">{t('badges.filters.all')}</option>
                    <option value="none">{t('badges.state.none')}</option>
                    <option value="pending">{t('badges.state.pending')}</option>
                    <option value="approved">{t('badges.state.approved')}</option>
                    <option value="rejected">{t('badges.state.rejected')}</option>
                    <option value="revoked">{t('badges.state.revoked')}</option>
                  </select>
                </label>
                <label className="bd-field bd-field--grow">
                  <span>{t('badges.filters.search')}</span>
                  <input className="bd-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('badges.filters.searchPlaceholder')} />
                </label>
                <p className="bd-shown">{t('badges.filters.shown', { count: shown.length, total: current.badges.length })}</p>
              </div>

              {shown.length === 0 && <EmptyState mark="badges" title={t('badges.panel.empty')} />}
              <ul className="bd-badges">
                {shown.map((badge) => (
                  <BadgeRow
                    key={badge.id}
                    badge={badge}
                    caps={caps}
                    form={form?.badgeId === badge.id ? form : null}
                    busy={busy}
                    locale={arabic ? 'ar' : 'en'}
                    onOpen={openForm}
                    onApprove={approveRow}
                    onWithdraw={(id) => memberId && void run(() => repo.withdraw(memberId, id))}
                    onText={(text) => setForm((prev) => (prev ? { ...prev, text } : prev))}
                    onConfirm={confirm}
                    onCancel={() => setForm(null)}
                  />
                ))}
              </ul>

              {problem && <p className="bd-problem">{problem}</p>}
              {notice && <p className="bd-notice">{notice}</p>}
            </section>
          ) : (
            ledger.kind === 'failed' && <p className="bd-state">{t(ledger.messageKey)}</p>
          )}
        </div>
      )}

      {tab === 'queue' && (
        <section className="bd-card" aria-label={t('badges.queue.title')}>
          <h2 className="bd-card__title">{t('badges.queue.title')}</h2>
          <p className="bd-sub">{t('badges.queue.subtitle')}</p>
          {queue.kind === 'loading' && <SkeletonStack rows={4} label={t('badges.states.loading')} />}
          {queue.kind === 'failed' && <p className="bd-state">{t(queue.messageKey)}</p>}
          {queue.kind === 'ready' && queue.data.rows.length === 0 && <p className="bd-state">{t('badges.queue.empty')}</p>}
          {queue.kind === 'ready' && queue.data.rows.length > 0 && (
            <>
              <div className="bd-queue-actions">
                <button type="button" className="as-btn as-btn--primary" disabled={busy || !caps.approve} onClick={approveAll}>
                  <BadgeCheck size={15} aria-hidden="true" /> {t('badges.queue.approveAll', { count: queue.data.count })}
                </button>
              </div>
              <ul className="bd-queue">
                {queue.data.rows.map((row) => (
                  <li key={`${row.memberId}-${row.badgeId}`} className="bd-qrow">
                    <div className="bd-qrow__who">
                      <span className="bd-qrow__name">{row.memberName}</span>
                      <span className="bd-qrow__meta"><span dir="ltr">{row.scoutCode}</span></span>
                    </div>
                    <div className="bd-qrow__badge">
                      <span className="bd-qrow__badge-name">{row.badgeName ?? t('badges.badges.unnamed')}</span>
                      {row.page !== null && <span className="bd-qrow__meta">{t('badges.badges.page', { page: formatNumber(row.page) })}</span>}
                    </div>
                    <div className="bd-qrow__when">
                      <span className="bd-qrow__meta">
                        {row.grantedOn ? formatDate(row.grantedOn, arabic ? 'ar' : 'en') : ''}
                        {row.grantedBy ? ` · ${row.grantedBy}` : ''}
                      </span>
                      <span className="bd-qrow__waiting">{t('badges.queue.waiting', { count: row.daysWaiting })}</span>
                    </div>
                    <div className="bd-qrow__do">
                      <button
                        type="button"
                        className="as-btn"
                        disabled={busy || !caps.approve}
                        onClick={() => { setMemberId(row.memberId); setTab('ledger'); openForm(row.badgeId, 'reject'); }}
                      >
                        <CircleSlash size={14} aria-hidden="true" /> {t('badges.actions.reject')}
                      </button>
                      <button
                        type="button"
                        className="as-btn as-btn--primary"
                        disabled={busy || !caps.approve}
                        onClick={() => void run(() => repo.approve(row.memberId, [row.badgeId]))}
                      >
                        <BadgeCheck size={14} aria-hidden="true" /> {t('badges.actions.approve')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {problem && <p className="bd-problem">{problem}</p>}
          {notice && <p className="bd-notice">{notice}</p>}
        </section>
      )}

      {tab === 'rules' && (
        <section className="bd-card" aria-label={t('badges.rules.title')}>
          <h2 className="bd-card__title">{t('badges.rules.title')}</h2>
          <p className="bd-sub">{t('badges.rules.subtitle')}</p>
          {rules.length === 0 && <p className="bd-state">{t('badges.states.loading')}</p>}
          <ol className="bd-rules">
            {rules.map((rule) => (
              <li key={rule.code} className="bd-rule">
                <span className="bd-rule__text">{rule.ruleAr}</span>
                <span className="bd-rule__ref">{rule.sourceRef}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/** One badge of the catalogue, with the member's own state on it and only the actions that state allows. */
/** The guide's own numbering, kept inside the extracted text: "1. …" or "1) …", in any script's digits. */
const LEADING_NUMBER = /^\s*\p{Nd}+\s*[.)\-\u2013]/u;

/**
 * A badge's requirements, printed as the guide prints them.
 *
 * The extraction keeps two things inside `items`: the badge's own lead-in line («لكي يتحصل البرعم على شارة النافع أن
 * يجتاز ما يلي:»), which is not a requirement, and the numbering («1.» …) inside each requirement's text. Drawn in a
 * plain list, the lead-in became "requirement 1" and every line carried two numbers — 1. 1. — which reads as a broken
 * page rather than a badge. So a line without a leading number is the lead-in, and the numbered lines are printed
 * exactly as the guide has them, without a second number in front.
 */
/** How many requirements a badge has: the numbered lines when the guide numbers them, otherwise every line. */
function countRequirements(items: string[]): number {
  const numbered = items.filter((item) => LEADING_NUMBER.test(item)).length;
  return numbered > 0 ? numbered : items.length;
}

/** The one count every caller shows: numbered requirements when the row has them, the line count otherwise. */
function requirementCount(badge: { items: string[]; itemCount: number }): number {
  return badge.items.length > 0 ? countRequirements(badge.items) : badge.itemCount;
}

function RequirementList({ items }: { items: string[] }) {
  const lead = items.filter((item) => !LEADING_NUMBER.test(item));
  const numbered = items.filter((item) => LEADING_NUMBER.test(item));
  if (numbered.length === 0) {
    return (
      <ol className="bd-badge__items">
        {items.map((item, index) => <li key={index} className="bd-badge__item">{item}</li>)}
      </ol>
    );
  }
  return (
    <>
      {lead.map((item, index) => <p key={`lead-${index}`} className="bd-badge__lead">{item}</p>)}
      <ol className="bd-badge__items bd-badge__items--numbered">
        {numbered.map((item, index) => <li key={index} className="bd-badge__item">{item}</li>)}
      </ol>
    </>
  );
}

function BadgeRow({
  badge,
  caps,
  form,
  busy,
  locale,
  onOpen,
  onApprove,
  onWithdraw,
  onText,
  onConfirm,
  onCancel,
}: {
  badge: LedgerBadge;
  caps: BadgeCapabilities;
  form: Form | null;
  busy: boolean;
  locale: 'ar' | 'en';
  onOpen: (badgeId: string, kind: FormKind) => void;
  onApprove: (badgeId: string) => void;
  onWithdraw: (badgeId: string) => void;
  onText: (text: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const actions = actionsFor(badge.state, caps);
  const grantable = badge.reviewState === 'verified';

  return (
    <li className={`bd-badge bd-badge--${badge.state}`}>
      <div className="bd-badge__head">
        <BadgeMark state={badge.state === 'approved' ? 'earned' : badge.state === 'pending' ? 'partial' : 'locked'} />
        <span className="bd-badge__name">{badge.nameAr ?? t('badges.badges.unnamed')}</span>
        <span className={`bd-chip bd-chip--${badge.state}`}>{t(`badges.state.${badge.state}`)}</span>
      </div>
      <p className="bd-badge__meta">
        {badge.page !== null && <span>{t('badges.badges.page', { page: formatNumber(badge.page) })}</span>}
        {/* The count is the number of numbered requirements, not the number of lines: the guide's lead-in
            («لكي يتحصل البرعم على شارة النافع أن يجتاز ما يلي:») is a sentence, not a requirement, and counting it
            made every badge claim one more than it has. Where 0253 recorded an explicit required count, that number
            is shown against the counted total. */}
        {requirementCount(badge) > 0 && (
          <span>
            {' · '}
            {badge.requiredCount !== null
              ? t('badges.badges.requiredCount', { required: badge.requiredCount, total: requirementCount(badge) })
              : t('badges.badges.items', { count: requirementCount(badge) })}
          </span>
        )}
        {badge.reviewState !== 'verified' && <span className="bd-badge__flag"> · {t(`badges.review.${badge.reviewState}`)}</span>}
        {badge.approvedOn && <span> · {t('badges.badges.approvedOn', { date: formatDate(badge.approvedOn, locale) })}</span>}
        {badge.grantedOn && badge.state === 'pending' && (
          <span> · {t('badges.badges.grantedOn', { date: formatDate(badge.grantedOn, locale) })}</span>
        )}
        {badge.certificateDueOn && (
          <span className={badge.certificateOverdue ? 'bd-badge__late' : 'bd-badge__due'}>
            {' · '}
            {badge.certificateOverdue
              ? t('badges.badges.certificateLate', { date: formatDate(badge.certificateDueOn, locale) })
              : t('badges.badges.certificateDue', { date: formatDate(badge.certificateDueOn, locale) })}
          </span>
        )}
      </p>
      {badge.evidence && <p className="bd-badge__note">{t('badges.badges.evidence', { text: badge.evidence })}</p>}
      {badge.revokeReason && <p className="bd-badge__note">{t('badges.badges.revokeReason', { text: badge.revokeReason })}</p>}
      {badge.rejectReason && <p className="bd-badge__note">{t('badges.badges.rejectReason', { text: badge.rejectReason })}</p>}
      {badge.items.length > 0 && (
        <details className="bd-badge__reqs">
          <summary className="bd-badge__summary">{t('badges.badges.requirements')}</summary>
          <RequirementList items={badge.items} />
        </details>
      )}

      <div className="bd-badge__actions">
        {actions.grant && grantable && (
          <button type="button" className="as-btn" disabled={busy} onClick={() => onOpen(badge.id, 'grant')}>
            <Medal size={14} aria-hidden="true" /> {t('badges.actions.grant')}
          </button>
        )}
        {actions.approve && (
          <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => onApprove(badge.id)}>
            <BadgeCheck size={14} aria-hidden="true" /> {t('badges.actions.approve')}
          </button>
        )}
        {actions.reject && (
          <button type="button" className="as-btn" disabled={busy} onClick={() => onOpen(badge.id, 'reject')}>
            <CircleSlash size={14} aria-hidden="true" /> {t('badges.actions.reject')}
          </button>
        )}
        {actions.withdraw && (
          <button type="button" className="as-btn" disabled={busy} onClick={() => onWithdraw(badge.id)}>
            <Undo2 size={14} aria-hidden="true" /> {t('badges.actions.withdraw')}
          </button>
        )}
        {actions.revoke && (
          <button type="button" className="as-btn" disabled={busy} onClick={() => onOpen(badge.id, 'revoke')}>
            <ShieldCheck size={14} aria-hidden="true" /> {t('badges.actions.revoke')}
          </button>
        )}
      </div>

      {form && (
        <div className="bd-form">
          <label className="bd-field bd-field--grow">
            <span>
              {form.kind === 'grant' ? t('badges.form.evidence')
                : form.kind === 'reject' ? t('badges.form.rejectReason')
                : t('badges.form.revokeReason')}
            </span>
            <input
              className="bd-input"
              value={form.text}
              onChange={(event) => onText(event.target.value)}
              placeholder={form.kind === 'grant' ? t('badges.form.evidencePlaceholder') : t('badges.form.reasonPlaceholder')}
            />
          </label>
          <div className="bd-form__do">
            <button
              type="button"
              className="as-btn as-btn--primary"
              disabled={busy || (form.kind !== 'grant' && form.text.trim() === '')}
              onClick={onConfirm}
            >
              {form.kind === 'grant' ? t('badges.form.confirmGrant')
                : form.kind === 'reject' ? t('badges.form.confirmReject')
                : t('badges.form.confirmRevoke')}
            </button>
            <button type="button" className="as-btn" disabled={busy} onClick={onCancel}>
              {t('badges.form.cancel')}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
