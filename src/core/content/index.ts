/**
 * The promise and the law: the register the reviewer works from, and the one content type that exists in 03.1's
 * workflow today.
 *
 * Four rules this module keeps, and why:
 *  * **it decides nothing about who may do what.** `promiseLawCapabilities` comes from `app.promise_law_capabilities()`,
 *    which answers with the same expressions the write functions ask. A control the person cannot use is not drawn.
 *  * **it never writes a sentence the server sent.** A refusal arrives as a code, and the screen translates
 *    `content.problem.<code>`; a rule changes in one place and a wording change is never a migration.
 *  * **it keeps no copy of a number.** The counts on the board — written, published, uncovered stages — come from the
 *    server, so the screen cannot report a completeness the database does not have.
 *  * **an absence is data.** A text with no words is `hasText: false`, not an empty string to be interpreted; a stage
 *    no published text reaches is on `uncoveredStages`, not missing from a list.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { withDeadline, READ_TIMEOUT_MS } from '../badges';
import { currentSession } from '../supabase/session';

export type ContentFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error' | 'timeout';

export type ContentRead<T> = { ok: true; data: T } | { ok: false; reason: ContentFailure; messageKey: string };

export interface ContentProblem {
  code: string;
  params: Record<string, unknown>;
}

/** The questions the screen asks before it draws a control. Answered in SQL, never interpreted here. */
export interface PromiseLawCapabilities {
  view: boolean;
  manage: boolean;
  submit: boolean;
  review: boolean;
  approve: boolean;
  admin: boolean;
}

export const NO_CONTENT_CAPABILITIES: PromiseLawCapabilities = {
  view: false, manage: false, submit: false, review: false, approve: false, admin: false,
};

/** Everything visible: the answer used when there is no answer, so a network blink does not take a button away. */
export const ALL_CONTENT_CAPABILITIES: PromiseLawCapabilities = {
  view: true, manage: true, submit: true, review: true, approve: true, admin: false,
};

export type ContentStatus = 'draft' | 'technical_review' | 'educational_review' | 'approved' | 'published' | 'archived';

export interface StageRef { id: string; nameAr: string }

export interface PromiseLawText {
  itemId: string;
  versionId: string | null;
  subkind: 'promise' | 'law' | 'motto' | 'principles' | string;
  titleAr: string;
  titleEn: string | null;
  status: ContentStatus;
  revision: number;
  hasText: boolean;
  hasReference: boolean;
  reference: string | null;
  effectiveFrom: string | null;
  currentVersionId: string | null;
  stages: StageRef[];
}

export interface PromiseLawBoard {
  texts: PromiseLawText[];
  uncoveredStages: StageRef[];
  stages: StageRef[];
  written: number;
  published: number;
}

/** One version waiting for a human, as the queue answers it. */
export interface ReviewQueueItem {
  versionId: string;
  itemId: string;
  kind: string;
  code: string;
  titleAr: string;
  stageAr: string | null;
  status: ContentStatus;
  revision: number;
  changeReason: string | null;
  author: string | null;
  submittedAt: string | null;
  hasReference: boolean;
  daysWaiting: number;
}

/** One text as the member's own page reads it: published, assigned to their stage, and nothing else. */
export interface MemberPromiseText {
  itemId: string;
  subkind: string;
  titleAr: string;
  titleEn: string | null;
  textAr: string | null;
  textEn: string | null;
  educationalNote: string | null;
  applications: string[];
  revision: number;
  effectiveFrom: string | null;
  reference: string | null;
}

type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const bool = (v: unknown): boolean => v === true;
const list = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);

const STATUSES: ContentStatus[] = ['draft', 'technical_review', 'educational_review', 'approved', 'published', 'archived'];
const toStatus = (raw: unknown): ContentStatus => {
  const value = text(raw) as ContentStatus;
  return STATUSES.includes(value) ? value : 'draft';
};

const toStage = (row: Row): StageRef => ({ id: text(row.id), nameAr: text(row.name_ar) });

export function toPromiseLawBoard(raw: Row): PromiseLawBoard {
  return {
    texts: list(raw.texts).map((row) => ({
      itemId: text(row.item_id),
      versionId: textOrNull(row.version_id),
      subkind: text(row.subkind),
      titleAr: text(row.title_ar),
      titleEn: textOrNull(row.title_en),
      status: toStatus(row.status),
      revision: num(row.revision),
      hasText: bool(row.has_text),
      hasReference: bool(row.has_reference),
      reference: textOrNull(row.reference),
      effectiveFrom: textOrNull(row.effective_from)?.slice(0, 10) ?? null,
      currentVersionId: textOrNull(row.current_version_id),
      stages: list(row.stages).map(toStage),
    })),
    uncoveredStages: list(raw.uncovered_stages).map(toStage),
    stages: list(raw.stages).map(toStage),
    written: num(raw.written),
    published: num(raw.published),
  };
}

/** What the server refused, as a code. The screen turns it into a sentence. */export function contentProblem(error: { message?: string; details?: string; hint?: string }): ContentProblem {
  const message = error.message ?? '';
  const code = /^[a-z0-9_]{3,64}$/.test(message.trim()) ? message.trim() : 'unknown';
  let params: Record<string, unknown> = {};
  try {
    params = error.details ? (JSON.parse(error.details) as Record<string, unknown>) : {};
  } catch {
    params = {};
  }
  return { code, params };
}

export interface ContentRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<ContentRead<PromiseLawCapabilities>>;
  board(): Promise<ContentRead<PromiseLawBoard>>;
  queue(): Promise<ContentRead<ReviewQueueItem[]>>;
  myPromise(): Promise<ContentRead<MemberPromiseText[]>>;
  references(): Promise<ContentRead<ReferenceSource[]>>;
  saveReference(draft: ReferenceDraft): Promise<ContentRead<null>>;
  approveReference(id: string): Promise<ContentRead<null>>;
  progression(): Promise<ContentRead<ProgressionBoard>>;
  saveBehaviour(level: string, stage: string, behaviourAr: string): Promise<ContentRead<null>>;
  approveBehaviour(level: string, stage: string, referenceId: string): Promise<ContentRead<null>>;
  exportCsv(kind: 'references' | 'promise_law' | 'progression'): Promise<ContentRead<string>>;
  saveText(itemId: string, textAr: string, note: string, changeReason: string): Promise<ContentRead<null>>;
  assignStages(itemId: string, stageIds: string[]): Promise<ContentRead<null>>;
  transition(versionId: string, to: ContentStatus, reason?: string): Promise<ContentRead<null>>;
}

class UnconfiguredContentRepository implements ContentRepository {
  readonly isConfigured = false;
  private readonly failed = <T>(): ContentRead<T> => ({ ok: false, reason: 'not_configured', messageKey: 'content.states.notConfigured' });
  capabilities = async () => this.failed<PromiseLawCapabilities>();
  board = async () => this.failed<PromiseLawBoard>();
  queue = async () => this.failed<ReviewQueueItem[]>();
  myPromise = async () => this.failed<MemberPromiseText[]>();
  references = async () => this.failed<ReferenceSource[]>();
  saveReference = async () => this.failed<null>();
  approveReference = async () => this.failed<null>();
  progression = async () => this.failed<ProgressionBoard>();
  saveBehaviour = async () => this.failed<null>();
  approveBehaviour = async () => this.failed<null>();
  exportCsv = async () => this.failed<string>();
  saveText = async () => this.failed<null>();
  assignStages = async () => this.failed<null>();
  transition = async () => this.failed<null>();
}

class SupabaseContentRepository implements ContentRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  /** Every call is bounded: a screen may wait, but it may not wait for ever. */
  /**
   * Every read goes through here, and this method never throws.
   *
   * It used to: `getSupabaseClient` could throw before the first await, and `map` ran outside any guard, so a single
   * malformed row turned into a rejected promise. The screen's `load()` awaits the answer and only then sets state, so a
   * rejection left it in `loading` forever - «جارٍ تحميل السجل…» with no end, which tells the reader their data is still
   * coming when it is not. A read that cannot answer says so; it does not wait.
   */
  private async call<T>(fn: string, args: Record<string, unknown>, map: (data: unknown) => T): Promise<ContentRead<T>> {
    try {
      return await this.callOnce(fn, args, map);
    } catch {
      return { ok: false, reason: 'error', messageKey: 'content.problem.unknown' };
    }
  }

  private async callOnce<T>(fn: string, args: Record<string, unknown>, map: (data: unknown) => T): Promise<ContentRead<T>> {
    const db = getSupabaseClient(this.env);
    // The session is read through its own short deadline, not the read deadline: a stuck auth lock must not consume
    // the whole budget and must not stop the request from being sent at all.
    const session = await currentSession(db);
    if (!session) return { ok: false, reason: 'no_session', messageKey: 'content.states.noSession' };

    const answer = await withDeadline(db.rpc(fn, args), READ_TIMEOUT_MS);
    if (!answer) return { ok: false, reason: 'timeout', messageKey: 'content.states.timeout' };
    const { data, error } = answer;
    if (error) {
      if (error.code === '42501') return { ok: false, reason: 'forbidden', messageKey: 'content.states.forbidden' };
      const problem = contentProblem(error);
      return { ok: false, reason: 'error', messageKey: `content.problem.${problem.code}` };
    }
    let mapped: T;
    try {
      mapped = map(data);
    } catch {
      return { ok: false, reason: 'error', messageKey: 'content.problem.unknown' };
    }
    return { ok: true, data: mapped };
  }

  capabilities = () =>
    this.call('promise_law_capabilities', {}, (data) => {
      const raw = (data ?? {}) as Row;
      return {
        view: bool(raw.view), manage: bool(raw.manage), submit: bool(raw.submit),
        review: bool(raw.review), approve: bool(raw.approve), admin: bool(raw.admin),
      };
    });

  board = () => this.call('promise_law_board', { p_org: null }, (data) => toPromiseLawBoard((data ?? {}) as Row));

  queue = () =>
    this.call('content_review_queue', {}, (data) =>
      list(data).map((row) => ({
        versionId: text(row.version_id),
        itemId: text(row.item_id),
        kind: text(row.kind),
        code: text(row.code),
        titleAr: text(row.title_ar),
        stageAr: textOrNull(row.stage_ar),
        status: toStatus(row.status),
        revision: num(row.revision),
        changeReason: textOrNull(row.change_reason),
        author: textOrNull(row.author),
        submittedAt: textOrNull(row.submitted_at),
        hasReference: bool(row.has_reference),
        daysWaiting: num(row.days_waiting),
      })),
    );

  myPromise = () =>
    this.call('my_promise_law', {}, (data) =>
      list(data).map((row) => ({
        itemId: text(row.item_id),
        subkind: text(row.subkind),
        titleAr: text(row.title_ar),
        titleEn: textOrNull(row.title_en),
        textAr: textOrNull(row.text_ar),
        textEn: textOrNull(row.text_en),
        educationalNote: textOrNull(row.educational_note),
        applications: Array.isArray(row.behavioural_applications)
          ? (row.behavioural_applications as unknown[]).map(text)
          : [],
        revision: num(row.revision),
        effectiveFrom: textOrNull(row.effective_from)?.slice(0, 10) ?? null,
        reference: textOrNull(row.reference),
      })),
    );

  references = () => this.call('list_references', { p_body: null }, (data) => toReferences(data));

  saveReference = (draft: ReferenceDraft) =>
    this.call('save_reference', {
      p_payload: {
        body: draft.body,
        title_ar: draft.titleAr,
        title_en: draft.titleEn ?? null,
        issued_on: draft.issuedOn ?? null,
        version_label: draft.versionLabel ?? null,
        source_url: draft.sourceUrl ?? null,
        stage_ids: draft.stageIds ?? [],
      },
    }, () => null);

  approveReference = (id: string) => this.call('approve_reference', { p_id: id }, () => null);

  progression = () => this.call('competency_progression_board', { p_org: null }, (data) => toProgressionBoard((data ?? {}) as Row));

  saveBehaviour = (level: string, stage: string, behaviourAr: string) =>
    this.call('save_progression_behaviour', { p_level: level, p_stage: stage, p_behaviour_ar: behaviourAr }, () => null);

  approveBehaviour = (level: string, stage: string, referenceId: string) =>
    this.call('approve_progression_behaviour', { p_level: level, p_stage: stage, p_reference: referenceId }, () => null);

  saveText = (itemId: string, textAr: string, note: string, changeReason: string) =>
    this.call('save_content_item', {
      p_payload: {
        id: itemId,
        content: { text_ar: textAr, educational_note: note },
        change_reason: changeReason,
      },
    }, () => null);

  assignStages = (itemId: string, stageIds: string[]) =>
    this.call('set_promise_law_stages', { p_item: itemId, p_stages: stageIds }, () => null);

  exportCsv = (kind: 'references' | 'promise_law' | 'progression') =>
    this.call('export_content_csv', { p_kind: kind, p_org: null }, (data) => (typeof data === 'string' ? data : ''));

  transition = (versionId: string, to: ContentStatus, reason?: string) =>
    this.call('transition_content', { p_version: versionId, p_to: to, p_reason: reason ?? null }, () => null);
}

let injected: ContentRepository | null = null;
let built: ContentRepository | null = null;

export function setContentRepository(repository: ContentRepository | null): void {
  injected = repository;
  built = null;
}

/**
 * One repository per application, not one per render.
 *
 * A screen writes `const repo = getContentRepository()` in its body and `useCallback(load, [repo])` below it. Building
 * a new instance on every call gave that callback a new identity on every render, so `useEffect(load, [load])` fired
 * again after every render: the screen re-entered `loading` for ever, and «تحديث» started a load that started another.
 * Measured on the live build on 30 December: «الوعد والقانون» still on «جارٍ تحميل السجل…» after several refreshes.
 */
export function getContentRepository(): ContentRepository {
  if (injected) return injected;
  if (!built) {
    const env = readAuthEnv();
    built = isAuthConfigured(env) ? new SupabaseContentRepository(env) : new UnconfiguredContentRepository();
  }
  return built;
}

/** The steps the screen offers, in the order the workflow allows them. */
export function nextSteps(status: ContentStatus): ContentStatus[] {
  if (status === 'draft') return ['technical_review'];
  if (status === 'technical_review') return ['educational_review', 'draft'];
  if (status === 'educational_review') return ['approved', 'draft'];
  if (status === 'approved') return ['published'];
  return [];
}

/** One row of the reference register, as the library screen reads it. */
export interface ReferenceSource {
  id: string;
  body: string;
  titleAr: string;
  titleEn: string | null;
  issuedOn: string | null;
  versionLabel: string | null;
  sourceUrl: string | null;
  documentPath: string | null;
  status: 'draft' | 'approved' | 'retired';
  reviewedOn: string | null;
  citations: number;
  stages: StageRef[];
}

export interface ReferenceDraft {
  body: string;
  titleAr: string;
  titleEn?: string;
  issuedOn?: string;
  versionLabel?: string;
  sourceUrl?: string;
  stageIds?: string[];
}

export function toReferences(raw: unknown): ReferenceSource[] {
  return list(raw).map((row) => ({
    id: text(row.id),
    body: text(row.body),
    titleAr: text(row.title_ar),
    titleEn: textOrNull(row.title_en),
    issuedOn: textOrNull(row.issued_on)?.slice(0, 10) ?? null,
    versionLabel: textOrNull(row.version_label),
    sourceUrl: textOrNull(row.source_url),
    documentPath: textOrNull(row.document_path),
    status: (text(row.status) as ReferenceSource['status']) ?? 'draft',
    reviewedOn: textOrNull(row.reviewed_on)?.slice(0, 10) ?? null,
    citations: num(row.citations),
    stages: list(row.stages).map(toStage),
  }));
}

/** The pedagogical ladder's coverage: every level against every stage, and how much of it is written. */
export interface ProgressionLevel {
  code: string;
  nameAr: string;
  nameEn: string | null;
  sortOrder: number;
}

export interface ProgressionCell {
  levelCode: string;
  stageId: string;
  stageAr: string;
  status: 'draft' | 'approved' | null;
  behaviourAr: string | null;
  hasSource: boolean;
}

export interface ProgressionBoard {
  levels: ProgressionLevel[];
  cells: ProgressionCell[];
  cellsTotal: number;
  cellsApproved: number;
}

export function toProgressionBoard(raw: Row): ProgressionBoard {
  return {
    levels: list(raw.levels).map((row) => ({
      code: text(row.code),
      nameAr: text(row.name_ar),
      nameEn: textOrNull(row.name_en),
      sortOrder: num(row.sort_order),
    })),
    cells: list(raw.cells).map((row) => ({
      levelCode: text(row.level_code),
      stageId: text(row.stage_id),
      stageAr: text(row.stage_ar),
      status: row.status === null || row.status === undefined ? null : (text(row.status) as 'draft' | 'approved'),
      behaviourAr: textOrNull(row.behaviour_ar),
      hasSource: bool(row.has_source),
    })),
    cellsTotal: num(raw.cells_total),
    cellsApproved: num(raw.cells_approved),
  };
}
