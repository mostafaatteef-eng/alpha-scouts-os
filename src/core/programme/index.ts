/**
 * Progression: the curriculum's stages, ranks, badges and journey, as the screens read them.
 *
 * The database owns every rule and every number (`app.programme_state`, 0080): this module carries the answer through
 * unchanged and turns a refusal into a code with its parameters, so the screen writes the sentence and the rule lives
 * in one place. There is no arithmetic here that could disagree with the server — what is computed locally is only how
 * a progress bar is filled, which is a drawing decision, not a rule.
 */
import type { TFunction } from 'i18next';
import { currentSession } from '../supabase/session';
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type ProgrammeFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type ProgrammeRead<T> =
  | { ok: true; data: T }
  | { ok: false; reason: ProgrammeFailure; messageKey: string };

/** What the server refused, as a code and its numbers. The screen turns it into a sentence. */
export interface ProgrammeProblem {
  code: string;
  params: Record<string, unknown>;
}

export interface ProgrammeLadderStep {
  level: number;
  minAge: number;
  maxAge: number;
  /** The numbers printed on the stage card: 7–11, 11–15, 15–17, 17–26. */
  fromAge: number;
  toAge: number;
  stageCode: string;
  nameAr: string;
  nameEn: string | null;
  unitNameAr: string | null;
  smallGroupAr: string | null;
  sloganAr: string | null;
  colourAr: string | null;
  leaderQualificationAr: string | null;
  sourceRef: string | null;
  minBadgesPerStage: number | null;
  journeyKind: 'stations' | 'progress_card' | 'tracks' | null;
  journeyNoteAr: string | null;
  journeyRef: string | null;
}

export interface ProgrammeRank {
  order: number;
  code: string;
  nameAr: string;
  nameEn: string | null;
  since: string | null;
  sinceSource: 'rank' | 'joined_on' | 'created_at' | null;
  monthsInRank: number | null;
  monthsMin: number | null;
  monthsMax: number | null;
  badgesRequired: number | null;
  stepsCount: number | null;
  sourceRef: string | null;
}

/** One condition the next rank states, with the numbers behind it. `null` means the source states nothing. */
export interface Requirement {
  have: number | null;
  need: number | null;
  missing: number | null;
}

export interface ProgrammeNext {
  /** The rank row the steps are recorded against: the station being earned. */
  id: string;
  order: number;
  code: string;
  nameAr: string;
  nameEn: string | null;
  months: Requirement;
  badges: Requirement & { noteAr: string | null };
  steps: Requirement | null;
  eligible: boolean;
  /** The conditions that are not met, in the order the source lists them. A code plus numbers, never a sentence. */
  blockers: { code: 'months' | 'badges' | 'steps' | 'rank_start_unknown'; have?: number; need?: number; missing?: number }[];
}

export interface ProgrammeMember {
  id: string;
  scoutCode: string;
  firstNameAr: string;
  lastNameAr: string;
  firstNameEn: string | null;
  lastNameEn: string | null;
  birthDate: string;
  age: number;
  unitId: string;
  stageCode: string;
  stageNameAr: string;
  stageNameEn: string | null;
  status: string;
}

export interface ProgrammeState {
  member: ProgrammeMember;
  level: number | null;
  ladder: ProgrammeLadderStep | null;
  /** The level of the stage the member is *placed* in. Differs from `level` when the birthday has moved on. */
  placedLevel: number | null;
  rank: ProgrammeRank | null;
  next: ProgrammeNext | null;
  badgesTotal: number;
  stepsTotal: number;
  stageDue: { nextLevel: number | null; moveOnAge: number | null; due: boolean };
}

export interface ProgrammeBadge {
  id: string;
  code: string;
  nameAr: string | null;
  page: number | null;
  reviewState: 'verified' | 'needs_visual_review' | 'incomplete';
  items: string[];
  itemCount: number;
}

export interface ProgrammeBadgeAward {
  id: string;
  code: string;
  nameAr: string | null;
  page: number | null;
  earned: boolean;
  awardedOn: string | null;
}

export interface MyProgramme extends ProgrammeState {
  badges: ProgrammeBadgeAward[];
  stageBadgesMin: number | null;
  tracks: { code: string; nameAr: string }[];
}

export interface ProgrammeUnit {
  id: string;
  nameAr: string;
  scope: string;
}

export interface ProgrammeRepository {
  readonly isConfigured: boolean;
  ladder(): Promise<ProgrammeRead<ProgrammeLadderStep[]>>;
  units(): Promise<ProgrammeRead<ProgrammeUnit[]>>;
  roster(unitId: string): Promise<ProgrammeRead<ProgrammeState[]>>;
  catalogue(level: number): Promise<ProgrammeRead<ProgrammeBadge[]>>;
  awardRank(memberId: string, note: string): Promise<ProgrammeRead<ProgrammeState>>;
  awardBadge(memberId: string, badgeId: string, evidence: string): Promise<ProgrammeRead<ProgrammeState>>;
  revokeBadge(memberId: string, badgeId: string, reason: string): Promise<ProgrammeRead<ProgrammeState>>;
  recordStep(memberId: string, rankId: string, step: number): Promise<ProgrammeRead<ProgrammeState>>;
  undoStep(memberId: string, rankId: string, step: number): Promise<ProgrammeRead<ProgrammeState>>;
  myProgramme(): Promise<ProgrammeRead<MyProgramme>>;
}

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

/**
 * The server names the months requirement's target `need_min` / `need_max` (a duration is a range) and every other
 * requirement's `need`. Reading only `need` left the months row with nothing and it printed «مش مذكور في المنهج»
 * while the sentence under it said every condition was met — the payload had 6 all along. Both names are read here so
 * the row, its bar and the sentence come from one number.
 */
function requirement(raw: unknown): Requirement {
  const r = (raw ?? {}) as Row;
  return { have: num(r.have), need: num(r.need) ?? num(r.need_min), missing: num(r.missing) };
}

export function toLadderStep(raw: Row): ProgrammeLadderStep {
  return {
    level: Number(raw.level),
    minAge: Number(raw.min_age),
    maxAge: Number(raw.max_age),
    fromAge: Number(raw.from_age),
    toAge: Number(raw.to_age),
    stageCode: text(raw.stage_code),
    nameAr: text(raw.name_ar),
    nameEn: textOrNull(raw.name_en),
    unitNameAr: textOrNull(raw.unit_name_ar),
    smallGroupAr: textOrNull(raw.small_group_ar),
    sloganAr: textOrNull(raw.slogan_ar),
    colourAr: textOrNull(raw.colour_ar),
    leaderQualificationAr: textOrNull(raw.leader_qualification_ar),
    sourceRef: textOrNull(raw.source_ref),
    minBadgesPerStage: num(raw.min_badges_per_stage),
    journeyKind: (textOrNull(raw.journey_kind) as ProgrammeLadderStep['journeyKind']) ?? null,
    journeyNoteAr: textOrNull(raw.journey_note_ar),
    journeyRef: textOrNull(raw.journey_ref),
  };
}

export function toProgrammeState(raw: Row): ProgrammeState {
  const member = (raw.member ?? {}) as Row;
  const ladderRaw = raw.ladder as Row | null;
  const rankRaw = raw.rank as Row | null;
  const nextRaw = raw.next as Row | null;
  const due = (raw.stage_due ?? {}) as Row;
  return {
    member: {
      id: text(member.id),
      scoutCode: text(member.scout_code),
      firstNameAr: text(member.first_name_ar),
      lastNameAr: text(member.last_name_ar),
      firstNameEn: textOrNull(member.first_name_en),
      lastNameEn: textOrNull(member.last_name_en),
      birthDate: text(member.birth_date).slice(0, 10),
      age: Number(member.age ?? 0),
      unitId: text(member.unit_id),
      stageCode: text(member.stage_code),
      stageNameAr: text(member.stage_name_ar),
      stageNameEn: textOrNull(member.stage_name_en),
      status: text(member.status),
    },
    level: num(raw.level),
    ladder: ladderRaw ? toLadderStep(ladderRaw) : null,
    placedLevel: num(raw.placed_level),
    rank: rankRaw
      ? {
          order: Number(rankRaw.order),
          code: text(rankRaw.code),
          nameAr: text(rankRaw.name_ar),
          nameEn: textOrNull(rankRaw.name_en),
          since: textOrNull(rankRaw.since)?.slice(0, 10) ?? null,
          sinceSource: (textOrNull(rankRaw.since_source) as ProgrammeRank['sinceSource']) ?? null,
          monthsInRank: num(rankRaw.months_in_rank),
          monthsMin: num(rankRaw.months_min),
          monthsMax: num(rankRaw.months_max),
          badgesRequired: num(rankRaw.badges_required),
          stepsCount: num(rankRaw.steps_count),
          sourceRef: textOrNull(rankRaw.source_ref),
        }
      : null,
    next: nextRaw
      ? {
          id: text(nextRaw.id),
          order: Number(nextRaw.order),
          code: text(nextRaw.code),
          nameAr: text(nextRaw.name_ar),
          nameEn: textOrNull(nextRaw.name_en),
          months: requirement(nextRaw.months),
          badges: { ...requirement(nextRaw.badges), noteAr: textOrNull((nextRaw.badges as Row)?.note_ar) },
          steps: nextRaw.steps ? requirement(nextRaw.steps) : null,
          eligible: nextRaw.eligible === true,
          blockers: Array.isArray(nextRaw.blockers)
            ? (nextRaw.blockers as Row[]).map((b) => ({
                code: text(b.code) as ProgrammeNext['blockers'][number]['code'],
                have: num(b.have) ?? undefined,
                need: num(b.need) ?? undefined,
                missing: num(b.missing) ?? undefined,
              }))
            : [],
        }
      : null,
    badgesTotal: Number(raw.badges_total ?? 0),
    stepsTotal: Number(raw.steps_total ?? 0),
    stageDue: {
      nextLevel: num(due.next_level),
      moveOnAge: num(due.move_on_age),
      due: due.due === true,
    },
  };
}

/**
 * How full a progress bar is, 0–100.
 *
 * A drawing decision, and the only arithmetic in this module: it never decides whether a condition is met — the server
 * does, and a bar that disagreed with the sentence beside it would be the more confusing of the two. `null` when there
 * is nothing to divide by, so the bar is not drawn as empty for a condition the source does not state.
 */
export function progressPercent(requirement: Requirement): number | null {
  if (requirement.need === null || requirement.need <= 0) return null;
  const have = requirement.have ?? 0;
  return Math.max(0, Math.min(100, Math.round((have / requirement.need) * 100)));
}

/** What is still missing for one condition: `need - have`, never negative. `null` when the source states no number. */
export function missingFrom(requirement: Requirement): number | null {
  if (requirement.need === null) return null;
  return Math.max(requirement.need - (requirement.have ?? 0), 0);
}

/**
 * The conditions a screen shows as open — **derived from the same numbers the bars draw**.
 *
 * The server sends its own `blockers`, and that list is what decides eligibility; but a chip that reads its number
 * from one place while the bar reads it from another is how a screen ends up saying «2 من 1» beside «ناقصك شهران».
 * So the sentence a person reads is computed here from exactly the `have` and `need` the bar is drawn from, in the
 * order the curriculum lists them: duration, badges, steps.
 */
export function openBlockers(next: ProgrammeNext | null): { code: 'months' | 'badges' | 'steps' | 'rank_start_unknown'; missing: number }[] {
  if (!next) return [];
  const open: { code: 'months' | 'badges' | 'steps' | 'rank_start_unknown'; missing: number }[] = [];

  // A duration with no start date is not «0 of 6»: it is unknown, and the screen says so instead of drawing a bar.
  if (next.months.need !== null && next.months.have === null) {
    open.push({ code: 'rank_start_unknown', missing: 0 });
  } else {
    const months = missingFrom(next.months);
    if (months !== null && months > 0) open.push({ code: 'months', missing: months });
  }
  const badges = missingFrom(next.badges);
  if (badges !== null && badges > 0) open.push({ code: 'badges', missing: badges });
  if (next.steps) {
    const steps = missingFrom(next.steps);
    if (steps !== null && steps > 0) open.push({ code: 'steps', missing: steps });
  }
  return open;
}

class UnconfiguredProgrammeRepository implements ProgrammeRepository {
  readonly isConfigured = false;
  private fail = async (): Promise<ProgrammeRead<never>> => ({
    ok: false,
    reason: 'not_configured',
    messageKey: 'progression.states.notConfigured',
  });
  ladder = this.fail;
  units = this.fail;
  roster = this.fail;
  catalogue = this.fail;
  awardRank = this.fail;
  awardBadge = this.fail;
  revokeBadge = this.fail;
  recordStep = this.fail;
  undoStep = this.fail;
  myProgramme = this.fail;
}

/** The refusal the server sent, or a generic one. `save_problem` raises with the code as the message. */
function problemFrom(error: { message?: string; details?: string } | null): ProgrammeProblem {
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

class SupabaseProgrammeRepository implements ProgrammeRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async call<T>(fn: string, args: Record<string, unknown>, map: (data: unknown) => T): Promise<ProgrammeRead<T>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'progression.states.noSession' };

    const { data, error } = await db.rpc(fn, args);
    if (error) {
      const problem = problemFrom(error);
      if (error.code === '42501') return { ok: false, reason: 'forbidden', messageKey: 'progression.states.forbidden' };
      return { ok: false, reason: 'error', messageKey: `progression.problem.${problem.code}` };
    }
    return { ok: true, data: map(data) };
  }

  ladder = () => this.call('programme_ladder', {}, (data) => (Array.isArray(data) ? (data as Row[]).map(toLadderStep) : []));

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

  catalogue = (level: number) =>
    this.call('programme_catalogue', { p_level: level }, (data) =>
      (Array.isArray(data) ? (data as Row[]) : []).map((row) => ({
        id: text(row.id),
        code: text(row.code),
        nameAr: textOrNull(row.name_ar),
        page: num(row.page),
        reviewState: text(row.review_state) as ProgrammeBadge['reviewState'],
        items: Array.isArray(row.items) ? (row.items as unknown[]).map(text) : [],
        itemCount: Number(row.item_count ?? 0),
      })),
    );

  awardRank = (memberId: string, note: string) =>
    this.call('award_rank', { p_member: memberId, p_note: note }, (data) => toProgrammeState(data as Row));

  awardBadge = (memberId: string, badgeId: string, evidence: string) =>
    this.call('award_programme_badge', { p_member: memberId, p_badge: badgeId, p_evidence: evidence }, (data) =>
      toProgrammeState(data as Row),
    );

  revokeBadge = (memberId: string, badgeId: string, reason: string) =>
    this.call('revoke_programme_badge', { p_member: memberId, p_badge: badgeId, p_reason: reason }, (data) =>
      toProgrammeState(data as Row),
    );

  recordStep = (memberId: string, rankId: string, step: number) =>
    this.call('record_journey_step', { p_member: memberId, p_rank: rankId, p_step: step }, (data) =>
      toProgrammeState(data as Row),
    );

  undoStep = (memberId: string, rankId: string, step: number) =>
    this.call('undo_journey_step', { p_member: memberId, p_rank: rankId, p_step: step }, (data) =>
      toProgrammeState(data as Row),
    );

  myProgramme = () =>
    this.call('my_programme', {}, (data) => {
      const raw = (data ?? {}) as Row;
      const state = toProgrammeState(raw);
      return {
        ...state,
        badges: (Array.isArray(raw.badges) ? (raw.badges as Row[]) : []).map((row) => ({
          id: text(row.id),
          code: text(row.code),
          nameAr: textOrNull(row.name_ar),
          page: num(row.page),
          earned: row.earned === true,
          awardedOn: textOrNull(row.awarded_on),
        })),
        stageBadgesMin: num(raw.stage_badges_min),
        tracks: (Array.isArray(raw.tracks) ? (raw.tracks as Row[]) : []).map((row) => ({
          code: text(row.code),
          nameAr: text(row.name_ar),
        })),
      };
    });
}

/**
 * The repository a preview hands in. Production never calls this: it exists so the screen can be looked at over fixed
 * rows without a backend, which is the project's rule for every screen that needs data to be judged.
 */
let injected: ProgrammeRepository | null = null;
let cached: ProgrammeRepository | null = null;
let cachedKey = '';

export function setProgrammeRepository(repository: ProgrammeRepository | null): void {
  injected = repository;
  cached = null;
  cachedKey = '';
}

/**
 * One repository per configuration, like `getAuthProvider`.
 *
 * Screens call this in their component body and put the result in a `useCallback` dependency list. Returning a new
 * object on every call made those callbacks change identity on every render, so the effect that reads the ladder ran
 * again on each render, set state, rendered again, and never stopped: React error #185 ("Maximum update depth
 * exceeded"). Measured on the live site: `/leader/awards` (Progression) and `/member/progress` (MemberProgress) both
 * died that way, the first one behind the "a new version of the site is available" screen, which is the wrong thing to
 * tell a person whose page is looping. A stable identity ends it at the source instead of memoising at each call site.
 */
export function getProgrammeRepository(): ProgrammeRepository {
  if (injected) return injected;
  const env = readAuthEnv();
  const key = `${env.VITE_SUPABASE_URL ?? ''}|${env.VITE_SUPABASE_ANON_KEY ?? ''}|${env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''}`;
  if (cached && cachedKey === key) return cached;
  cachedKey = key;
  cached = isAuthConfigured(env) ? new SupabaseProgrammeRepository(env) : new UnconfiguredProgrammeRepository();
  return cached;
}


/** The three things a rank counts. A shortfall is always one of them. */
export type CountUnit = 'months' | 'badges' | 'steps';

/** Which counter a blocker is about. `rank_start_unknown` counts nothing. */
export function blockerUnit(code: 'months' | 'badges' | 'steps' | 'rank_start_unknown'): CountUnit | null {
  return code === 'rank_start_unknown' ? null : code;
}

/**
 * A number with its noun, in the language's own rules — the one place a counted phrase is built.
 *
 * Arabic has six forms and the noun changes with the number (شهر واحد، شهران، 3 أشهر، 11 شهرًا). Writing that sentence
 * in a screen is how one page ends up saying «ناقصتان شارتان» and another «ناقصة شارة واحدة» for the same fact. The
 * plural forms live in the locales; this function only picks the key.
 */
export function countedUnit(t: TFunction, unit: CountUnit, count: number): string {
  return t(`progression.count.${unit}`, { count });
}

/**
 * What is still missing, said the same way on every screen: «متبقي: …».
 *
 * A neutral lead-in rather than «ناقص/ناقصة/ناقصك»: the word that agrees with the number is the counted noun inside
 * `countedUnit`, and one lead-in that never agrees with anything cannot be wrong.
 */
export function shortfallText(t: TFunction, unit: CountUnit, missing: number): string {
  return t('progression.remaining', { value: countedUnit(t, unit, missing) });
}
