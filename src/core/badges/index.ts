/**
 * Badges: the three acts the curriculum's badge system needs — منح (grant), اعتماد (approve), سحب (revoke).
 *
 * Four rules this module keeps, and why:
 *  * **it decides nothing about who may do what.** `badgeCapabilities` comes from `app.badge_capabilities()` (0128),
 *    which answers with the same expressions the write functions ask (0127). A control the person cannot use is not
 *    drawn, and the server refuses it anyway.
 *  * **it never writes a sentence the server sent.** A refusal arrives as a code with its parameters, and the screen
 *    translates `badges.problem.<code>`; a rule changes in one place and a wording change is never a migration.
 *  * **it keeps no copy of a number.** The counts, the rank's requirement and the certificate's due day all come back
 *    from the server — `app.member_badge_ledger` reads the rank from `app.programme_state`, so a badge screen and a
 *    rank screen cannot disagree.
 *  * **it never approves on the leader's behalf.** A grant lands `pending`, and only a hand that holds the approving
 *    permission turns it into a badge the record counts.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { toProgrammeState, type ProgrammeState } from '../programme';

export type BadgeFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error' | 'timeout';

export type BadgeRead<T> = { ok: true; data: T } | { ok: false; reason: BadgeFailure; messageKey: string };

/** What the server refused, as a code and its numbers. The screen turns it into a sentence. */
export interface BadgeProblem {
  code: string;
  params: Record<string, unknown>;
}

/** The five questions the screen asks before it draws a control. Answered in SQL, never interpreted here. */
export interface BadgeCapabilities {
  view: boolean;
  grant: boolean;
  approve: boolean;
  revoke: boolean;
  admin: boolean;
}

export const NO_BADGE_CAPABILITIES: BadgeCapabilities = {
  view: false, grant: false, approve: false, revoke: false, admin: false,
};

/** Everything visible: the answer used when there is no answer, so a network blink does not take a button away. */
export const ALL_BADGE_CAPABILITIES: BadgeCapabilities = {
  view: true, grant: true, approve: true, revoke: true, admin: false,
};

/** Where one badge stands for one scout. `none` is a badge of their stage they have not been granted. */
export type BadgeState = 'none' | 'pending' | 'approved' | 'rejected' | 'revoked';

export interface LedgerBadge {
  id: string;
  code: string;
  nameAr: string | null;
  page: number | null;
  sourceRef: string | null;
  reviewState: 'verified' | 'needs_visual_review' | 'incomplete';
  items: string[];
  itemCount: number;
  /**
   * How many of `items` the badge asks for. Null means every item is required — which is every badge except the one
   * the owner ruled on («اختر خمسة من ثمانية», 0247). A screen that prints the item count as the requirement count
   * would make that badge look harder than the owner decided it is.
   */
  requiredCount: number | null;
  state: BadgeState;
  grantedOn: string | null;
  grantedBy: string | null;
  approvedOn: string | null;
  approvedBy: string | null;
  revokedOn: string | null;
  revokeReason: string | null;
  rejectedOn: string | null;
  rejectReason: string | null;
  evidence: string | null;
  /** The certificate rule's due day: one month from the approval. Null unless the badge is approved. */
  certificateDueOn: string | null;
  certificateOverdue: boolean | null;
}

export interface LedgerEvent {
  badgeId: string;
  badgeName: string | null;
  action: 'granted' | 'approved' | 'rejected' | 'revoked' | 'withdrawn';
  actor: string | null;
  actedAt: string;
  reason: string | null;
}

export interface BadgeLedger {
  member: {
    id: string;
    scoutCode: string;
    firstNameAr: string;
    lastNameAr: string;
    firstNameEn: string | null;
    lastNameEn: string | null;
    unitId: string;
    unitNameAr: string | null;
    stageNameAr: string | null;
    status: string;
  };
  level: number | null;
  counts: { approved: number; pending: number; rejected: number; revoked: number; available: number };
  rank: {
    nameAr: string | null;
    nextNameAr: string | null;
    badgesHave: number | null;
    badgesNeed: number | null;
    badgesNoteAr: string | null;
    badgesInRank: number;
  };
  badges: LedgerBadge[];
  events: LedgerEvent[];
}

export interface QueueRow {
  memberId: string;
  memberName: string;
  scoutCode: string;
  badgeId: string;
  badgeName: string | null;
  page: number | null;
  grantedOn: string | null;
  grantedBy: string | null;
  evidence: string | null;
  daysWaiting: number;
}

export interface BadgeQueue {
  unit: { id: string; nameAr: string };
  count: number;
  rows: QueueRow[];
}

export interface BadgeRule {
  code: string;
  ruleAr: string;
  sourceRef: string;
  sortOrder: number;
}

export interface BadgeUnit {
  id: string;
  nameAr: string;
  scope: string;
}

export interface BadgeRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<BadgeRead<BadgeCapabilities>>;
  units(): Promise<BadgeRead<BadgeUnit[]>>;
  roster(unitId: string): Promise<BadgeRead<ProgrammeState[]>>;
  ledger(memberId: string): Promise<BadgeRead<BadgeLedger>>;
  queue(unitId: string): Promise<BadgeRead<BadgeQueue>>;
  rules(): Promise<BadgeRead<BadgeRule[]>>;
  grant(memberId: string, badgeIds: string[], evidence: string): Promise<BadgeRead<BadgeLedger>>;
  approve(memberId: string, badgeIds: string[]): Promise<BadgeRead<BadgeLedger>>;
  reject(memberId: string, badgeId: string, reason: string): Promise<BadgeRead<BadgeLedger>>;
  revoke(memberId: string, badgeId: string, reason: string): Promise<BadgeRead<BadgeLedger>>;
  withdraw(memberId: string, badgeId: string): Promise<BadgeRead<BadgeLedger>>;
}

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const bool = (v: unknown): boolean => v === true;

const STATE_NAMES: BadgeState[] = ['none', 'pending', 'approved', 'rejected', 'revoked'];
const toState = (raw: unknown): BadgeState => {
  const value = text(raw) as BadgeState;
  return STATE_NAMES.includes(value) ? value : 'none';
};

export function toBadgeLedger(raw: Row): BadgeLedger {
  const member = (raw.member ?? {}) as Row;
  const counts = (raw.counts ?? {}) as Row;
  const rank = (raw.rank ?? {}) as Row;
  return {
    member: {
      id: text(member.id),
      scoutCode: text(member.scout_code),
      firstNameAr: text(member.first_name_ar),
      lastNameAr: text(member.last_name_ar),
      firstNameEn: textOrNull(member.first_name_en),
      lastNameEn: textOrNull(member.last_name_en),
      unitId: text(member.unit_id),
      unitNameAr: textOrNull(member.unit_name_ar),
      stageNameAr: textOrNull(member.stage_name_ar),
      status: text(member.status),
    },
    level: num(raw.level),
    counts: {
      approved: Number(counts.approved ?? 0),
      pending: Number(counts.pending ?? 0),
      rejected: Number(counts.rejected ?? 0),
      revoked: Number(counts.revoked ?? 0),
      available: Number(counts.available ?? 0),
    },
    rank: {
      nameAr: textOrNull(rank.name_ar),
      nextNameAr: textOrNull(rank.next_name_ar),
      badgesHave: num(rank.badges_have),
      badgesNeed: num(rank.badges_need),
      badgesNoteAr: textOrNull(rank.badges_note_ar),
      badgesInRank: Number(rank.badges_in_rank ?? 0),
    },
    badges: (Array.isArray(raw.badges) ? (raw.badges as Row[]) : []).map((badge) => ({
      id: text(badge.id),
      code: text(badge.code),
      nameAr: textOrNull(badge.name_ar),
      page: num(badge.page),
      sourceRef: textOrNull(badge.source_ref),
      reviewState: (textOrNull(badge.review_state) ?? 'incomplete') as LedgerBadge['reviewState'],
      items: Array.isArray(badge.items) ? (badge.items as unknown[]).map(text) : [],
      itemCount: Number(badge.item_count ?? 0),
      requiredCount: badge.required_count === null || badge.required_count === undefined ? null : Number(badge.required_count),
      state: toState(badge.state),
      grantedOn: textOrNull(badge.granted_on)?.slice(0, 10) ?? null,
      grantedBy: textOrNull(badge.granted_by),
      approvedOn: textOrNull(badge.approved_on)?.slice(0, 10) ?? null,
      approvedBy: textOrNull(badge.approved_by),
      revokedOn: textOrNull(badge.revoked_on)?.slice(0, 10) ?? null,
      revokeReason: textOrNull(badge.revoke_reason),
      rejectedOn: textOrNull(badge.rejected_on)?.slice(0, 10) ?? null,
      rejectReason: textOrNull(badge.reject_reason),
      evidence: textOrNull(badge.evidence),
      certificateDueOn: textOrNull(badge.certificate_due_on)?.slice(0, 10) ?? null,
      certificateOverdue: badge.certificate_overdue === null || badge.certificate_overdue === undefined
        ? null
        : bool(badge.certificate_overdue),
    })),
    events: (Array.isArray(raw.events) ? (raw.events as Row[]) : []).map((event) => ({
      badgeId: text(event.badge_id),
      badgeName: textOrNull(event.badge_name),
      action: text(event.action) as LedgerEvent['action'],
      actor: textOrNull(event.actor),
      actedAt: text(event.acted_at),
      reason: textOrNull(event.reason),
    })),
  };
}

function toQueue(raw: Row): BadgeQueue {
  const unit = (raw.unit ?? {}) as Row;
  return {
    unit: { id: text(unit.id), nameAr: text(unit.name_ar) },
    count: Number(raw.count ?? 0),
    rows: (Array.isArray(raw.rows) ? (raw.rows as Row[]) : []).map((row) => ({
      memberId: text(row.member_id),
      memberName: text(row.member_name),
      scoutCode: text(row.scout_code),
      badgeId: text(row.badge_id),
      badgeName: textOrNull(row.badge_name),
      page: num(row.page),
      grantedOn: textOrNull(row.granted_on)?.slice(0, 10) ?? null,
      grantedBy: textOrNull(row.granted_by),
      evidence: textOrNull(row.evidence),
      daysWaiting: Number(row.days_waiting ?? 0),
    })),
  };
}

/** The refusal the server sent, or a generic one. `save_problem` raises with the code as the message. */
export function badgeProblem(error: { message?: string; details?: string } | null): BadgeProblem {
  const message = error?.message ?? '';
  const code = /^[a-z_]{3,60}$/.test(message) ? message : 'failed';
  let params: Record<string, unknown> = {};
  try {
    params = error?.details ? (JSON.parse(error.details) as Record<string, unknown>) : {};
  } catch {
    params = {};
  }
  return { code, params };
}

class UnconfiguredBadgeRepository implements BadgeRepository {
  readonly isConfigured = false;
  private fail = async (): Promise<BadgeRead<never>> => ({
    ok: false, reason: 'not_configured', messageKey: 'badges.states.notConfigured',
  });
  capabilities = this.fail;
  units = this.fail;
  roster = this.fail;
  ledger = this.fail;
  queue = this.fail;
  rules = this.fail;
  grant = this.fail;
  approve = this.fail;
  reject = this.fail;
  revoke = this.fail;
  withdraw = this.fail;
}

/** How long a read may stay unanswered before the screen is told, in milliseconds. */
export const READ_TIMEOUT_MS = 12000;

/**
 * Resolves to the value, or to `null` when the promise has not settled within `ms`.
 *
 * A rejected promise is *not* swallowed: a caller that awaits this still sees a thrown error, so the failure path
 * stays a failure and never becomes a timeout by accident.
 */
export async function withDeadline<T>(work: PromiseLike<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([Promise.resolve(work), deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class SupabaseBadgeRepository implements BadgeRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  /**
   * Every read is bounded. A screen may wait, but it may not wait for ever.
   *
   * The defect this closes: `getSession()` and `rpc()` both hand back promises that can stay unsettled — a locked
   * auth refresh, a dropped connection, a statement the server never answers — and the screen set `loading` before
   * awaiting them and nothing after. The card then read «جارٍ التحميل…» until the tab was closed, which is
   * indistinguishable from a slow query and told the user nothing. A read that has not answered in
   * `READ_TIMEOUT_MS` now answers here, as `timeout`, and the screen says so and offers to try again.
   */
  private async call<T>(fn: string, args: Record<string, unknown>, map: (data: unknown) => T): Promise<BadgeRead<T>> {
    const db = getSupabaseClient(this.env);
    const session = await withDeadline(db.auth.getSession(), READ_TIMEOUT_MS);
    if (!session) return { ok: false, reason: 'timeout', messageKey: 'badges.states.timeout' };
    if (!session.data.session) return { ok: false, reason: 'no_session', messageKey: 'badges.states.noSession' };

    const answer = await withDeadline(db.rpc(fn, args), READ_TIMEOUT_MS);
    if (!answer) return { ok: false, reason: 'timeout', messageKey: 'badges.states.timeout' };
    const { data, error } = answer;
    if (error) {
      const problem = badgeProblem(error);
      if (error.code === '42501') return { ok: false, reason: 'forbidden', messageKey: 'badges.states.forbidden' };
      return { ok: false, reason: 'error', messageKey: `badges.problem.${problem.code}` };
    }
    return { ok: true, data: map(data) };
  }

  capabilities = () =>
    this.call('badge_capabilities', {}, (data) => {
      const raw = (data ?? {}) as Row;
      return {
        view: bool(raw.view), grant: bool(raw.grant), approve: bool(raw.approve),
        revoke: bool(raw.revoke), admin: bool(raw.admin),
      };
    });

  units = () =>
    this.call('my_programme_units', {}, (data) =>
      (Array.isArray(data) ? (data as Row[]) : []).map((row) => ({
        id: text(row.unit_id),
        nameAr: text(row.unit_name_ar),
        scope: text(row.scope),
      })),
    );

  roster = (unitId: string) =>
    this.call('programme_roster', { p_unit: unitId }, (data) =>
      (Array.isArray(data) ? (data as Row[]) : []).map(toProgrammeState),
    );

  ledger = (memberId: string) =>
    this.call('member_badge_ledger', { p_member: memberId }, (data) => toBadgeLedger(data as Row));

  queue = (unitId: string) =>
    this.call('badge_queue', { p_unit: unitId }, (data) => toQueue((data ?? {}) as Row));

  rules = () =>
    this.call('badge_rules', {}, (data) =>
      (Array.isArray(data) ? (data as Row[]) : []).map((row) => ({
        code: text(row.code),
        ruleAr: text(row.rule_ar),
        sourceRef: text(row.source_ref),
        sortOrder: Number(row.sort_order ?? 0),
      })),
    );

  grant = (memberId: string, badgeIds: string[], evidence: string) =>
    this.call('grant_badge', { p_member: memberId, p_badges: badgeIds, p_evidence: evidence },
      (data) => toBadgeLedger(data as Row));

  approve = (memberId: string, badgeIds: string[]) =>
    this.call('approve_badge', { p_member: memberId, p_badges: badgeIds },
      (data) => toBadgeLedger(data as Row));

  reject = (memberId: string, badgeId: string, reason: string) =>
    this.call('reject_badge', { p_member: memberId, p_badge: badgeId, p_reason: reason },
      (data) => toBadgeLedger(data as Row));

  revoke = (memberId: string, badgeId: string, reason: string) =>
    this.call('revoke_badge', { p_member: memberId, p_badge: badgeId, p_reason: reason },
      (data) => toBadgeLedger(data as Row));

  withdraw = (memberId: string, badgeId: string) =>
    this.call('withdraw_badge', { p_member: memberId, p_badge: badgeId },
      (data) => toBadgeLedger(data as Row));
}

/**
 * The repository a preview hands in. Production never calls this: it exists so the screen can be looked at over fixed
 * rows without a backend, which is the project's rule for every screen that needs data to be judged.
 */
let injected: BadgeRepository | null = null;
let built: BadgeRepository | null = null;

export function setBadgeRepository(repository: BadgeRepository | null): void {
  injected = repository;
  built = null;
}

/**
 * The repository is built once and kept.
 *
 * The defect this closes is the reason the badge screen never finished loading. `getBadgeRepository()` used to
 * construct a new object on every call, and the screen calls it in its own body. So every render produced a new
 * `repo`, every reader's `useCallback` identity changed with it, and the effects that read the roster and the queue
 * re-ran on every render: read → set state → render → new repo → read again. Each pass set the card back to
 * «جارٍ التحميل…» and fired another `programme_roster` call at the database, so the screen could not settle and the
 * read piled up behind itself. A single object for the life of the page ends the loop.
 *
 * The env it holds comes from `import.meta.env` and does not change after the page loads, so one instance is safe.
 */
export function getBadgeRepository(): BadgeRepository {
  if (injected) return injected;
  if (!built) {
    const env = readAuthEnv();
    built = isAuthConfigured(env) ? new SupabaseBadgeRepository(env) : new UnconfiguredBadgeRepository();
  }
  return built;
}

/** The actions a badge row offers, given its state and what the person may do. One place, so the row and the bulk
 *  action cannot offer different things for the same state. */
export function actionsFor(state: BadgeState, caps: BadgeCapabilities): { grant: boolean; approve: boolean; reject: boolean; revoke: boolean; withdraw: boolean } {
  return {
    grant: caps.grant && (state === 'none' || state === 'rejected' || state === 'revoked'),
    approve: caps.approve && state === 'pending',
    reject: caps.approve && state === 'pending',
    revoke: caps.revoke && state === 'approved',
    withdraw: caps.grant && state === 'pending',
  };
}
