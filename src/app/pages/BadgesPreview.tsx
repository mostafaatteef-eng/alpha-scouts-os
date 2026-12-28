/**
 * Development harness for the badge screen: the real component over a fixed repository.
 *
 * The fixtures are the states the screen has to be judged on, and each one exists in the curriculum's own terms:
 * a badge already approved (with its certificate due), a claim waiting for a hand that may approve it, a badge the
 * extraction flagged (it cannot be granted at all), and the rest of the stage's catalogue still to be earned.
 */
import { useMemo } from 'react';
import {
  setBadgeRepository,
  type BadgeCapabilities,
  type BadgeLedger,
  type BadgeQueue,
  type BadgeRepository,
  type BadgeRule,
} from '../../core/badges';
import type { ProgrammeState } from '../../core/programme';
import { Badges } from './Badges';

const UNIT = { id: 'u-1', nameAr: 'فرقة الفتيان', scope: 'unit' };

const BARAEM = { code: 'baraem', nameAr: 'البراعم' };
const KASHAFA = { code: 'kashafa', nameAr: 'الكشافة' };

const state = (
  id: string,
  name: string,
  badges: number,
  stage: { code: string; nameAr: string } = KASHAFA,
): ProgrammeState => ({
  member: {
    id, scoutCode: `AS-2026-0${id.slice(-3)}`, firstNameAr: name, lastNameAr: 'سالم',
    firstNameEn: null, lastNameEn: null, birthDate: '2014-04-02', age: 12,
    unitId: UNIT.id, stageCode: stage.code, stageNameAr: stage.nameAr, stageNameEn: null, status: 'active',
  },
  level: 2,
  ladder: null,
  placedLevel: 2,
  rank: {
    order: 1, code: 'kashafa-beginner', nameAr: 'المبتدئ', nameEn: null, since: '2026-09-01',
    sinceSource: 'rank', monthsInRank: 3, monthsMin: 6, monthsMax: 9, badgesRequired: 3, stepsCount: null,
    sourceRef: 'منهج كشافة.pdf ص56',
  },
  next: {
    id: 'r-3', order: 2, code: 'kashafa-second', nameAr: 'الثاني', nameEn: null,
    months: { have: 3, need: 6, missing: 3 },
    badges: { have: badges, need: 4, missing: Math.max(4 - badges, 0), noteAr: null },
    steps: null, eligible: false, blockers: [],
  },
  badgesTotal: badges,
  stepsTotal: 0,
  stageDue: { nextLevel: 3, moveOnAge: 15, due: false },
});

/**
 * The four pages the extraction flagged for a human's eyes, in the guides' own words. Nothing here is reworded: the
 * point of the screen is that the owner reads exactly what the PDFs say and answers «مطابق» or corrects it.
 */
const REVIEW_PAGES: Record<string, { name: string; page: number; sourceRef: string; items: string[] }> = {
  'baraem-03': {
    name: 'شارة النافع',
    page: 8,
    sourceRef: 'دليل شارات مرحلة البراعم.pdf ص8',
    items: [
      'لكي يتحصل البرعم على شارة النافع أن يجتاز ما يلي:',
      '1. تهوية الأسرة و الفراش الخاص به وترتيبه.',
      '2. تهوية الحجرة التي يقيم بها وتنظيفها.',
      '3. يساعد في تنظيف الأثاث مثل (المقابض/خزائن الملابس/...الخ).',
      '4. يساعد في غسل وتنظيف أواني الطهو والأكل والمحافظة عليها.',
      '5. يقوم بغسل منديل اليد، فوطة الوجه والمائدة).',
      '6. تطبق هذه الشارة بمشاركة أولياء الأمور.',
    ],
  },
  'baraem-12': {
    name: 'شارة المتحدث',
    page: 12,
    sourceRef: 'دليل شارات مرحلة البراعم.pdf ص12',
    items: [
      'لكي يتحصل البرعم على شارة المتحدث عليه أن يجتاز ما يلي:',
      '1. يسير جلسة حوار أو ندوة مع زملائه حول أحد الموضوعات لمدة (5) دقائق على الأقل.',
      '2. يجيد إلقاء كلمة من إختياره.',
      '3. يجيد قراءة جزء من كتاب أو مجلة أو صحيفة بلغة عربية سليمة.',
      '4. يحسن التعبير عن موضوع يحدد له، وأن يتحدث باسم فرقته في إحدى المناسبات.',
    ],
  },
  'kashafa-78': {
    name: 'شارة دارس الثروات الطبيعية',
    page: 78,
    sourceRef: 'دليل شارات هوايات الكشافة.pdf ص78',
    items: [
      'لكي يتحصل الكشاف على شارة دارس الثروات الطبيعية 7 متطلبات مما يلي:',
      '1. يرسم خريطة وطنه ويوضح عليها أماكن ثروات باطن الأرض.',
      '2. يوضح أسباب وجود شعلات في نهاية مداخن حقول النفط.',
      '3. يذكر المواد التي تستخلص من النفط.',
      '4. يذكر الطرق التي ينقل بها النفط الخام من مكانه إلى أماكن تكريره واستهلاكه.',
      '5. يكتب خطوات استخراج ثروات باطن الأرض.',
      '6. يذكر طرق التنقيب عن النفط والغاز الطبيعي والمعادن وأهم استخداماتها.',
      '7. يذكر القيمة الاقتصادية لمنتجات النفط و/أو المعادن في بلاده.',
      '8. يدون تقريراً يتضمن: كمية ما ينتج و ما يستهلك من النفط والمعادن الطبيعية / احتياطي كل من النفط والغاز الطبيعي في بلاده / وسائل نقل النفط من الحقل الى مناطق تكريره وتصديره.',
    ],
  },
  'kashafa-87': {
    name: 'شارة هاوي الأشغال الفنية',
    page: 116,
    sourceRef: 'دليل شارات هوايات الكشافة.pdf ص116',
    items: [
      'لكي يتحصل الكشاف على شارة هاوي الأشغال الفنية 7 متطلبات مما يلي:',
      '1. يشارك في ورشة عمل فنية.',
      '2. يعرف تركيب الألوان وتكوين ألوان أخرى جديدة.',
      '3. يعرف كيفية تكبير وتصغير الرسومات.',
      '4. يمارس الرسم والحرق على الخشب.',
      '5. يعرف كيفية الرسم على الزجاج وتنسيق الألوان.',
      '6. يستخدم خامات البيئة في عمل لوحات فنية.',
      '7. يذكر كيفية الاستفادة من الأشياء المستهلكة في المنزل في أعمال فنية.',
      '8. ينتج أشكالا فنية (عجينة السيراميك....).',
    ],
  },
};

const reviewBadge = (code: string): BadgeLedger['badges'][number] => {
  const page = REVIEW_PAGES[code];
  return {
    id: code, code, nameAr: page.name, page: page.page, sourceRef: page.sourceRef,
    reviewState: 'needs_visual_review', items: page.items, itemCount: page.items.length, requiredCount: null, state: 'none',
    grantedOn: null, grantedBy: null, approvedOn: null, approvedBy: null, revokedOn: null, revokeReason: null,
    rejectedOn: null, rejectReason: null, evidence: null, certificateDueOn: null, certificateOverdue: null,
  };
};

const ROSTER = [
  state('m-001', 'ياسين', 1),
  state('m-002', 'زياد', 2),
  state('m-003', 'مروان', 0),
  state('m-101', 'نور', 2, BARAEM),
  state('m-102', 'آدم', 2, KASHAFA),
];

const badge = (
  id: string, name: string | null, page: number, review: 'verified' | 'needs_visual_review' | 'incomplete',
  patch: Partial<BadgeLedger['badges'][number]> = {},
): BadgeLedger['badges'][number] => ({
  id, code: `kashafa-${id}`, nameAr: name, page, sourceRef: `دليل شارات هوايات الكشافة.pdf ص${page}`,
  reviewState: review, items: ['1. يذكر ثلاث فوائد للرياضة', '2. يمارس النشاط أسبوعيًا لمدة شهر', '3. يشرح قواعد السلامة'],
  itemCount: 3, requiredCount: null, state: 'none', grantedOn: null, grantedBy: null, approvedOn: null, approvedBy: null,
  revokedOn: null, revokeReason: null, rejectedOn: null, rejectReason: null, evidence: null,
  certificateDueOn: null, certificateOverdue: null, ...patch,
});

const LEDGERS: Record<string, BadgeLedger> = {
  'm-001': {
    member: {
      id: 'm-001', scoutCode: 'AS-2026-0001', firstNameAr: 'ياسين', lastNameAr: 'سالم', firstNameEn: null,
      lastNameEn: null, unitId: UNIT.id, unitNameAr: UNIT.nameAr, stageNameAr: 'الكشافة', status: 'active',
    },
    level: 2,
    counts: { approved: 1, pending: 1, rejected: 0, revoked: 0, available: 3 },
    rank: { nameAr: 'المبتدئ', nextNameAr: 'الثاني', badgesHave: 1, badgesNeed: 4, badgesNoteAr: null, badgesInRank: 1 },
    badges: [
      badge('01', 'شارة الرياضة', 12, 'verified', {
        state: 'approved', grantedOn: '2026-11-02', grantedBy: 'قائد الفرقة', approvedOn: '2026-11-05',
        approvedBy: 'المدير', evidence: 'أدى الاختبار أمام الفرقة في المخيم', certificateDueOn: '2026-12-05',
        certificateOverdue: false,
      }),
      badge('02', 'شارة السباحة', 14, 'verified', {
        state: 'pending', grantedOn: '2026-12-20', grantedBy: 'قائد الفرقة',
        evidence: 'اجتاز اختبار السباحة 50 مترًا',
      }),
      // The one badge whose guide prints more lines than it asks for (0247: «اختر خمسة من ثمانية»), so the preview
      // shows the count beside the lines.
      badge('03', 'شارة الغواص', 15, 'verified', { requiredCount: 2 }),
      badge('04', 'شارة المراسلة', 18, 'needs_visual_review'),
      badge('05', null, 49, 'incomplete'),
    ],
    events: [
      { badgeId: 'b1', badgeName: 'شارة الرياضة', action: 'approved', actor: 'المدير', actedAt: '2026-11-05T09:12:00Z', reason: null },
      { badgeId: 'b2', badgeName: 'شارة السباحة', action: 'granted', actor: 'قائد الفرقة', actedAt: '2026-12-20T16:40:00Z', reason: null },
    ],
  },
  'm-002': {
    member: {
      id: 'm-002', scoutCode: 'AS-2026-0002', firstNameAr: 'زياد', lastNameAr: 'سالم', firstNameEn: null,
      lastNameEn: null, unitId: UNIT.id, unitNameAr: UNIT.nameAr, stageNameAr: 'الكشافة', status: 'active',
    },
    level: 2,
    counts: { approved: 2, pending: 0, rejected: 1, revoked: 0, available: 2 },
    rank: { nameAr: 'المبتدئ', nextNameAr: 'الثاني', badgesHave: 2, badgesNeed: 4, badgesNoteAr: null, badgesInRank: 2 },
    badges: [
      badge('01', 'شارة الرياضة', 12, 'verified', {
        state: 'approved', grantedOn: '2026-10-01', grantedBy: 'قائد الفرقة', approvedOn: '2026-10-04',
        approvedBy: 'المدير', evidence: 'اجتاز الاختبار', certificateDueOn: '2026-11-04', certificateOverdue: true,
      }),
      badge('02', 'شارة السباحة', 14, 'verified', {
        state: 'approved', grantedOn: '2026-10-10', grantedBy: 'قائد الفرقة', approvedOn: '2026-10-12',
        approvedBy: 'المدير', certificateDueOn: '2026-11-12', certificateOverdue: true,
      }),
      badge('03', 'شارة الغواص', 15, 'verified', {
        state: 'rejected', rejectedOn: '2026-11-20', rejectReason: 'لم تُستوفَ متطلبات الشارة السابقة',
      }),
      badge('04', 'شارة المراسلة', 18, 'verified'),
      badge('05', 'شارة الطبخ', 22, 'verified'),
    ],
    events: [
      { badgeId: 'b3', badgeName: 'شارة الغواص', action: 'rejected', actor: 'المدير', actedAt: '2026-11-20T11:00:00Z', reason: 'لم تُستوفَ متطلبات الشارة السابقة' },
    ],
  },
  'm-101': {
    member: {
      id: 'm-101', scoutCode: 'AS-2026-0101', firstNameAr: 'نور', lastNameAr: 'سالم', firstNameEn: null,
      lastNameEn: null, unitId: UNIT.id, unitNameAr: UNIT.nameAr, stageNameAr: BARAEM.nameAr, status: 'active',
    },
    level: 1,
    counts: { approved: 0, pending: 0, rejected: 0, revoked: 0, available: 2 },
    rank: { nameAr: 'البرعم', nextNameAr: 'البرعم المتقدم', badgesHave: 0, badgesNeed: 2, badgesNoteAr: null, badgesInRank: 0 },
    badges: [reviewBadge('baraem-03'), reviewBadge('baraem-12')],
    events: [],
  },
  'm-102': {
    member: {
      id: 'm-102', scoutCode: 'AS-2026-0102', firstNameAr: 'آدم', lastNameAr: 'سالم', firstNameEn: null,
      lastNameEn: null, unitId: UNIT.id, unitNameAr: UNIT.nameAr, stageNameAr: KASHAFA.nameAr, status: 'active',
    },
    level: 2,
    counts: { approved: 0, pending: 0, rejected: 0, revoked: 0, available: 2 },
    rank: { nameAr: 'المبتدئ', nextNameAr: 'الثاني', badgesHave: 0, badgesNeed: 4, badgesNoteAr: null, badgesInRank: 0 },
    badges: [reviewBadge('kashafa-78'), reviewBadge('kashafa-87')],
    events: [],
  },
  'm-003': {
    member: {
      id: 'm-003', scoutCode: 'AS-2026-0003', firstNameAr: 'مروان', lastNameAr: 'سالم', firstNameEn: null,
      lastNameEn: null, unitId: UNIT.id, unitNameAr: UNIT.nameAr, stageNameAr: 'الكشافة', status: 'active',
    },
    level: 2,
    counts: { approved: 0, pending: 0, rejected: 0, revoked: 0, available: 5 },
    rank: { nameAr: 'القبول', nextNameAr: 'المبتدئ', badgesHave: 0, badgesNeed: 3, badgesNoteAr: null, badgesInRank: 0 },
    badges: [badge('01', 'شارة الرياضة', 12, 'verified'), badge('02', 'شارة السباحة', 14, 'verified')],
    events: [],
  },
};

const QUEUE: BadgeQueue = {
  unit: { id: UNIT.id, nameAr: UNIT.nameAr },
  count: 2,
  rows: [
    {
      memberId: 'm-001', memberName: 'ياسين سالم', scoutCode: 'AS-2026-0001', badgeId: '02',
      badgeName: 'شارة السباحة', page: 14, grantedOn: '2026-12-20', grantedBy: 'قائد الفرقة',
      evidence: 'اجتاز اختبار السباحة 50 مترًا', daysWaiting: 7,
    },
    {
      memberId: 'm-003', memberName: 'مروان سالم', scoutCode: 'AS-2026-0003', badgeId: '01',
      badgeName: 'شارة الرياضة', page: 12, grantedOn: '2026-12-24', grantedBy: 'قائد الفرقة',
      evidence: 'مارس النشاط أسبوعيًا لشهر', daysWaiting: 3,
    },
  ],
};

const RULES: BadgeRule[] = [
  { code: 'requirements', ruleAr: 'لكل شارة متطلبات اجتياز خاصة بها', sourceRef: 'دليل شارات هوايات الجوالة.pdf ص5', sortOrder: 10 },
  { code: 'member_choice', ruleAr: 'اختيار شارة الهواية برغبة العضو دون تدخل القائد', sourceRef: 'دليل شارات هوايات الجوالة.pdf ص5', sortOrder: 30 },
  { code: 'certificate_month', ruleAr: 'تسليم الشهادة والشارة في مناسبة رسمية خلال مدة لا تتجاوز شهرًا من الحصول على الشارة', sourceRef: 'دليل شارات هوايات الجوالة.pdf ص5؛ الكشافة ص7', sortOrder: 60 },
  { code: 'medal_four', ruleAr: 'الأوسمة: يحصل الكشاف على الوسام بعد اجتيازه 4 شارات هواية من نفس المجموعة', sourceRef: 'دليل شارات هوايات الكشافة.pdf ص7-8', sortOrder: 90 },
];

function makeRepository(caps: BadgeCapabilities): BadgeRepository {
  const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
  return {
    isConfigured: true,
    capabilities: () => ok(caps),
    units: () => ok([UNIT]),
    roster: () => ok(ROSTER),
    ledger: (memberId: string) => ok(LEDGERS[memberId] ?? LEDGERS['m-001']),
    queue: () => ok(QUEUE),
    rules: () => ok(RULES),
    grant: (memberId: string) => ok(LEDGERS[memberId] ?? LEDGERS['m-001']),
    approve: (memberId: string) => ok(LEDGERS[memberId] ?? LEDGERS['m-001']),
    reject: (memberId: string) => ok(LEDGERS[memberId] ?? LEDGERS['m-001']),
    revoke: (memberId: string) => ok(LEDGERS[memberId] ?? LEDGERS['m-001']),
    withdraw: (memberId: string) => ok(LEDGERS[memberId] ?? LEDGERS['m-001']),
  };
}

export function BadgesPreview() {
  // The administrator's answer: every act is drawn, which is the state that has to be looked at.
  const repository = useMemo(() => makeRepository({ view: true, grant: true, approve: true, revoke: true, admin: true }), []);
  setBadgeRepository(repository);
  return <Badges />;
}
