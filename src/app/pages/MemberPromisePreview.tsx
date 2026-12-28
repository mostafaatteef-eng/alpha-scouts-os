/**
 * Development harness for the member's promise page: the real component over a fixed repository.
 *
 * The fixtures are what a scout in الكشافة sees once the promise and the law are published and assigned to their
 * stage. Anything captured here is a harness: the words below are the review fixture's own text, not an official
 * wording, and the page they are shown on reads only what the database has published.
 */
import { setContentRepository, type ContentRepository, type ContentRead, type MemberPromiseText } from '../../core/content';
import { MemberPromise } from './MemberPromise';

const texts: MemberPromiseText[] = [
  {
    itemId: 'i-promise', subkind: 'promise', titleAr: 'الوعد الكشفي', titleEn: 'The Scout Promise',
    textAr: 'أعدك أن أبذل جهدي في أداء واجبي نحو الله والوطن والقائد، وأن أساعد الناس في كل وقت، وأن أعمل بقانون الكشافة.',
    textEn: null, educationalNote: 'يُشرح الوعد للشبل بلغته: وعدٌ يعرفه ويستطيع أن يقوله، لا نصٌّ يُحفظ بلا معنى.',
    applications: ['أحترم الكبير', 'أساعد في البيت', 'أصدق في كلامي'],
    revision: 2, effectiveFrom: '2026-12-20', reference: 'الدليل التربوي',
  },
  {
    itemId: 'i-law', subkind: 'law', titleAr: 'القانون الكشفي', titleEn: 'The Scout Law',
    textAr: 'الكشاف صادق، مخلص، نافع، أخ لكل الناس، رفيق، رحيم بالحيوان، مطيع، بشوش، مقتصد، طاهر الفكر واللسان والجسد.',
    textEn: null, educationalNote: 'لكل بند مثال من حياة الطليعة، ويُسأل الشبل عن بند واحد في كل اجتماع.',
    applications: ['أقول الحق ولو كان صعبًا'],
    revision: 1, effectiveFrom: '2026-12-20', reference: 'الدليل التربوي',
  },
];

const ok = <T,>(data: T): ContentRead<T> => ({ ok: true, data });

const repository: ContentRepository = {
  isConfigured: true,
  capabilities: async () => ok({ view: true, manage: false, submit: false, review: false, approve: false, admin: false }),
  board: async () => ok({ texts: [], uncoveredStages: [], stages: [], written: 0, published: 0 }),
  queue: async () => ok([]),
  myPromise: async () => ok(texts),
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

export function MemberPromisePreview() {
  return <MemberPromise />;
}

export default MemberPromisePreview;
