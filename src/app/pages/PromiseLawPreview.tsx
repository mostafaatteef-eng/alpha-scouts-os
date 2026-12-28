/**
 * Development harness for the promise-and-law board: the real component over a fixed repository.
 *
 * The fixtures are the state this phase actually starts in, and the state it is most important to look at: four texts
 * that exist as drafts with no words, no source and no stage assigned, and every stage uncovered. Anything captured
 * here is a harness, not live data — the words below are deliberately absent, because a fixture that invented a promise
 * would make the screen look finished when the work has not started.
 */
import { setContentRepository, type ContentRepository, type ContentRead, type PromiseLawBoard } from '../../core/content';
import { PromiseLaw } from './PromiseLaw';

const stage = (id: string, nameAr: string) => ({ id, nameAr });

const stages = [
  stage('s-cubs', 'البراعم'), stage('s-ashbal', 'الأشبال'), stage('s-zahrat', 'الزهرات'),
  stage('s-scouts', 'الكشافة'), stage('s-murshidat', 'المرشدات'), stage('s-mutaqaddim', 'الكشاف المتقدم'),
  stage('s-mutaqaddimat', 'المرشدات المتقدمات'), stage('s-jawala', 'الجوالة'), stage('s-jawalat', 'الجوالات'),
];

const empty: PromiseLawBoard = {
  texts: [
    { itemId: 'i-promise', versionId: 'v-promise', subkind: 'promise', titleAr: 'الوعد الكشفي', titleEn: 'The Scout Promise', status: 'draft', revision: 1, hasText: false, hasReference: false, reference: null, effectiveFrom: null, currentVersionId: null, stages: [] },
    { itemId: 'i-law', versionId: 'v-law', subkind: 'law', titleAr: 'القانون الكشفي', titleEn: 'The Scout Law', status: 'draft', revision: 1, hasText: false, hasReference: false, reference: null, effectiveFrom: null, currentVersionId: null, stages: [] },
    { itemId: 'i-motto', versionId: 'v-motto', subkind: 'motto', titleAr: 'الشعار الكشفي', titleEn: 'The Scout Motto', status: 'draft', revision: 1, hasText: false, hasReference: false, reference: null, effectiveFrom: null, currentVersionId: null, stages: [] },
    { itemId: 'i-principles', versionId: 'v-principles', subkind: 'principles', titleAr: 'مبادئ الحركة الكشفية', titleEn: 'Principles of the Movement', status: 'draft', revision: 1, hasText: false, hasReference: false, reference: null, effectiveFrom: null, currentVersionId: null, stages: [] },
  ],
  uncoveredStages: stages,
  stages,
  written: 0,
  published: 0,
};

const ok = <T,>(data: T): ContentRead<T> => ({ ok: true, data });

const repository: ContentRepository = {
  isConfigured: true,
  capabilities: async () => ok({ view: true, manage: true, submit: true, review: true, approve: true, admin: false }),
  board: async () => ok(empty),
  queue: async () => ok([]),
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

export function PromiseLawPreview() {
  return <PromiseLaw />;
}

export default PromiseLawPreview;
