/**
 * Development harness for the reference library: the real component over a fixed repository.
 *
 * Two rows, because the screen has to be judged on both: an approved source with a link and two citations, and a draft
 * with neither a link nor a document — where the approve button must be drawn disabled, since the server would refuse
 * it. The titles are the movement's own documents, not invented ones.
 */
import { setContentRepository, type ContentRepository, type ContentRead, type ReferenceSource } from '../../core/content';
import { References } from './References';

const rows: ReferenceSource[] = [
  {
    id: 'r-1', body: 'alpha_group', titleAr: 'الدليل التربوي لمجموعة ألفا', titleEn: null, issuedOn: '2026-09-01',
    versionLabel: '2026', sourceUrl: 'https://example.org/alpha-guide-2026.pdf', documentPath: null,
    status: 'approved', reviewedOn: '2026-12-20', citations: 2, stages: [{ id: 's-scouts', nameAr: 'الكشافة' }],
  },
  {
    id: 'r-2', body: 'wosm', titleAr: 'وثيقة المنهج الكشفي', titleEn: null, issuedOn: null,
    versionLabel: null, sourceUrl: null, documentPath: null,
    status: 'draft', reviewedOn: null, citations: 0, stages: [],
  },
];

const ok = <T,>(data: T): ContentRead<T> => ({ ok: true, data });

const repository: ContentRepository = {
  isConfigured: true,
  capabilities: async () => ok({ view: true, manage: true, submit: true, review: true, approve: true, admin: false }),
  board: async () => ok({ texts: [], uncoveredStages: [], stages: [], written: 0, published: 0 }),
  queue: async () => ok([]),
  myPromise: async () => ok([]),
  references: async () => ok(rows),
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

export function ReferencesPreview() {
  return <References />;
}

export default ReferencesPreview;
