/**
 * Development harness for the review queue: the real component over a fixed repository.
 *
 * Two rows, because the screen has to be judged on both: a text waiting for its technical review with a source behind
 * it, and a text waiting for approval **without** one — where the approve button must be drawn disabled with the reason
 * beside it, rather than failing after the reviewer has read the whole thing.
 */
import { setContentRepository, type ContentRepository, type ContentRead, type ReviewQueueItem } from '../../core/content';
import { ContentReview } from './ContentReview';

const queue: ReviewQueueItem[] = [
  {
    versionId: 'v-law-2', itemId: 'i-law', kind: 'promise_law', code: 'promise_law.law', titleAr: 'القانون الكشفي',
    stageAr: 'الكشافة', status: 'technical_review', revision: 2, changeReason: 'النص الرسمي كما ورد في الدليل',
    author: 'أحمد محمود', submittedAt: '2026-12-26T09:00:00Z', hasReference: true, daysWaiting: 2,
  },
  {
    versionId: 'v-promise-1', itemId: 'i-promise', kind: 'promise_law', code: 'promise_law.promise', titleAr: 'الوعد الكشفي',
    stageAr: null, status: 'educational_review', revision: 1, changeReason: 'مسودة بلا مصدر',
    author: 'سارة علي', submittedAt: '2026-12-27T18:30:00Z', hasReference: false, daysWaiting: 1,
  },
];

const ok = <T,>(data: T): ContentRead<T> => ({ ok: true, data });

const repository: ContentRepository = {
  isConfigured: true,
  capabilities: async () => ok({ view: true, manage: true, submit: true, review: true, approve: true, admin: false }),
  board: async () => ok({ texts: [], uncoveredStages: [], stages: [], written: 0, published: 0 }),
  queue: async () => ok(queue),
  myPromise: async () => ok([]),
  references: async () => ok([]),
  saveReference: async () => ok(null),
  approveReference: async () => ok(null),
  progression: async () => ok({ levels: [], cells: [], cellsTotal: 0, cellsApproved: 0 }),
  saveBehaviour: async () => ok(null),
  approveBehaviour: async () => ok(null),
  exportCsv: async () => ok(''),
  saveText: async () => ok(null),
  assignStages: async () => ok(null),
  transition: async () => ok(null),
};

setContentRepository(repository);

export function ContentReviewPreview() {
  return <ContentReview />;
}

export default ContentReviewPreview;
