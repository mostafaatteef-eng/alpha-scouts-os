/**
 * The scout's programme read: which rank they hold, which rank is next, and what is actually missing for it.
 *
 * `app.my_programme()` (0081) takes no argument and reads the member from the signed-in account, so there is no id
 * for this layer to get wrong. The shape below is the function's own: `rank`, `next`, and `next.blockers`, where each
 * blocker is a counted condition (`months`, `badges`, `steps`) with `have`, `need` and `missing`.
 *
 * The screen does not decide what "close" means — the database states each condition's remaining count and the screen
 * picks the smallest. When the next rank has no counted condition at all, `blockers` is empty and `eligible` is true,
 * which is the honest answer "nothing counted is missing", not "promoted".
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { MemberPortalRead } from './portal';

export interface ProgrammeRank {
  code: string;
  nameAr: string;
  nameEn: string | null;
}

export interface ProgrammeCount {
  /** `months`, `badges` or `steps` — a closed set the screen writes words for. */
  code: 'months' | 'badges' | 'steps';
  have: number | null;
  need: number | null;
  missing: number | null;
}

export interface ProgrammeNext {
  code: string;
  nameAr: string;
  nameEn: string | null;
  eligible: boolean;
  blockers: ProgrammeCount[];
}

export interface ProgrammeBadge {
  id: string;
  code: string;
  nameAr: string;
  earned: boolean;
  awardedOn: string | null;
}

export interface MemberProgramme {
  level: number | null;
  rank: ProgrammeRank | null;
  next: ProgrammeNext | null;
  badges: ProgrammeBadge[];
  /** The stage's own stated minimum, where it states one. */
  stageBadgesMin: number | null;
  badgesTotal: number;
  stepsTotal: number;
  /** The stage is over for this scout's age: the next move is a stage change, not a rank. */
  stageDue: boolean;
}

export interface ProgrammeRepository {
  readonly isConfigured: boolean;
  load(): Promise<MemberPortalRead<MemberProgramme>>;
}

const failure = (reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): MemberPortalRead<never> => ({
  ok: false,
  reason,
  messageKey: `memberPortal.states.${reason}`,
});

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function toRank(v: unknown): ProgrammeRank | null {
  const row = (v ?? null) as Row | null;
  if (!row || !row.code) return null;
  return { code: text(row.code), nameAr: text(row.name_ar), nameEn: textOrNull(row.name_en) };
}

function toCount(row: Row): ProgrammeCount | null {
  const code = text(row.code);
  if (code !== 'months' && code !== 'badges' && code !== 'steps') return null;
  return { code, have: numOrNull(row.have), need: numOrNull(row.need), missing: numOrNull(row.missing) };
}

function toNext(v: unknown): ProgrammeNext | null {
  const row = (v ?? null) as Row | null;
  if (!row || !row.code) return null;
  const badges = (row.badges ?? {}) as Row;
  const steps = (row.steps ?? null) as Row | null;
  const months = (row.months ?? {}) as Row;
  // The function sends the three conditions as named objects, and `blockers` as the list of the ones that are not met.
  // Both are read here: the objects carry the numbers, `blockers` carries which of them the database counts as missing.
  const counted: ProgrammeCount[] = [];
  const push = (code: ProgrammeCount['code'], src: Row | null) => {
    if (!src) return;
    const need = numOrNull(src.need ?? src.need_min);
    const have = numOrNull(src.have);
    const missing = numOrNull(src.missing);
    if (need === null && have === null && missing === null) return;
    counted.push({ code, have, need, missing });
  };
  push('months', months);
  push('badges', badges);
  push('steps', steps);
  return {
    code: text(row.code),
    nameAr: text(row.name_ar),
    nameEn: textOrNull(row.name_en),
    eligible: row.eligible === true,
    blockers: counted,
  };
}

export class UnconfiguredProgrammeRepository implements ProgrammeRepository {
  readonly isConfigured = false;
  async load() { return failure('not_configured'); }
}

export class SupabaseProgrammeRepository implements ProgrammeRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async load(): Promise<MemberPortalRead<MemberProgramme>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');
    const { data, error } = await db.rpc('my_programme');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Row;
    const stageDue = (body.stage_due ?? {}) as Row;
    return {
      ok: true,
      data: {
        level: numOrNull(body.level),
        rank: toRank(body.rank),
        next: toNext(body.next),
        badges: rows(body.badges).map((b) => ({
          id: text(b.id),
          code: text(b.code),
          nameAr: text(b.name_ar),
          earned: b.earned === true,
          awardedOn: textOrNull(b.awarded_on),
        })),
        stageBadgesMin: numOrNull(body.stage_badges_min),
        badgesTotal: num(body.badges_total),
        stepsTotal: num(body.steps_total),
        stageDue: stageDue.due === true,
      },
    };
  }
}

let cached: ProgrammeRepository | null = null;

export function getProgrammeRepository(): ProgrammeRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseProgrammeRepository(env) : new UnconfiguredProgrammeRepository();
  return cached;
}

export function setProgrammeRepository(repository: ProgrammeRepository | null): void {
  cached = repository;
}
