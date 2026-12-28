/**
 * Development harness for the progression ladder: the real component over a fixed repository.
 *
 * The fixture is the state this phase starts in — five levels, nine stages, one cell written and none approved — so the
 * screen is judged on the thing that matters: an empty grid that says how empty it is, with the two controls that fill
 * it (save a draft, approve against a source) and no invented behaviour anywhere.
 */
import {
  setContentRepository,
  type ContentRepository,
  type ContentRead,
  type ProgressionBoard,
  type ReferenceSource,
} from '../../core/content';
import { ProgressionLevels } from './ProgressionLevels';

const stages = [
  ['s-cubs', 'البراعم'], ['s-ashbal', 'الأشبال'], ['s-zahrat', 'الزهرات'], ['s-scouts', 'الكشافة'],
  ['s-murshidat', 'المرشدات'], ['s-mutaqaddim', 'الكشاف المتقدم'], ['s-mutaqaddimat', 'المرشدات المتقدمات'],
  ['s-jawala', 'الجوالة'], ['s-jawalat', 'الجوالات'],
];

const levels = [
  { code: 'exploration', nameAr: 'الاستكشاف والتعرف', nameEn: 'Exploration', sortOrder: 10 },
  { code: 'guided_practice', nameAr: 'الممارسة بمساعدة', nameEn: 'Guided practice', sortOrder: 20 },
  { code: 'independent_practice', nameAr: 'الممارسة باستقلالية', nameEn: 'Independent practice', sortOrder: 30 },
  { code: 'demonstrated_competency', nameAr: 'إثبات تحقق الكفاية', nameEn: 'Demonstrated competency', sortOrder: 40 },
  { code: 'leadership_transfer', nameAr: 'نقل الخبرة ومساعدة الآخرين', nameEn: 'Leadership and transfer', sortOrder: 50 },
];

const cells = levels.flatMap((level) =>
  stages.map(([id, nameAr]) => ({
    levelCode: level.code,
    stageId: id,
    stageAr: nameAr,
    status: level.code === 'guided_practice' && id === 's-scouts' ? ('draft' as const) : null,
    behaviourAr: level.code === 'guided_practice' && id === 's-scouts' ? 'يمارس العقدة بمساعدة القائد.' : null,
    hasSource: false,
  })),
);

const board: ProgressionBoard = { levels, cells, cellsTotal: levels.length * stages.length, cellsApproved: 0 };

const refs: ReferenceSource[] = [
  {
    id: 'r-1', body: 'alpha_group', titleAr: 'الدليل التربوي لمجموعة ألفا', titleEn: null, issuedOn: '2026-09-01',
    versionLabel: '2026', sourceUrl: 'https://example.org/alpha-guide-2026.pdf', documentPath: null,
    status: 'approved', reviewedOn: '2026-12-20', citations: 2, stages: [],
  },
];

const ok = <T,>(data: T): ContentRead<T> => ({ ok: true, data });

const repository: ContentRepository = {
  isConfigured: true,
  capabilities: async () => ok({ view: true, manage: true, submit: true, review: true, approve: true, admin: false }),
  board: async () => ok({ texts: [], uncoveredStages: [], stages: [], written: 0, published: 0 }),
  queue: async () => ok([]),
  myPromise: async () => ok([]),
  references: async () => ok(refs),
  saveReference: async () => ok(null),
  approveReference: async () => ok(null),
  progression: async () => ok(board),
  saveBehaviour: async () => ok(null),
  approveBehaviour: async () => ok(null),
  exportCsv: async () => ok(""),
  saveText: async () => ok(null),
  assignStages: async () => ok(null),
  transition: async () => ok(null),
};

setContentRepository(repository);

export function ProgressionLevelsPreview() {
  return <ProgressionLevels />;
}

export default ProgressionLevelsPreview;
