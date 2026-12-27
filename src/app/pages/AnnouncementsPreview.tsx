/**
 * Development harness for the announcements list: one row in each of the five states, over fixed data.
 *
 * The state on each row is what the server computes (`app.announcement_state`); the fixture never derives it, because a
 * second implementation of the state machine is exactly what this module refuses. What the fixture does do is keep its
 * dates relative to today, so the row that demonstrates "scheduled" is always in the future and the one that
 * demonstrates "expired" is always behind us — a fixture with fixed dates starts contradicting its own chips the month
 * after it is written, and a preview that lies about itself is worse than no preview.
 */
import { setAnnouncementRepository, type AnnouncementRepository, type AnnouncementRow } from '../../core/announcements';
import { Announcements } from './Announcements';

/** A day `offset` days from today, as `YYYY-MM-DD` — the shape the row carries. */
const day = (offset: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};

const rows: AnnouncementRow[] = [
  {
    id: 'an-1',
    titleAr: 'اجتماع قادة الفرق يوم السبت',
    titleEn: null,
    bodyAr: 'الاجتماع في مقر المجموعة الساعة العاشرة صباحًا. الحضور إلزامي لكل قائد فرقة، ويُحضر معه كشف الحضور الشهري.',
    bodyEn: null,
    audienceKind: 'role',
    audienceStageId: null,
    audienceUnitId: null,
    audienceRole: 'unit_leader',
    stageNameAr: null,
    unitNameAr: null,
    roleNameAr: 'قائد الفريق الكشفي',
    status: 'published',
    state: 'live',
    publishOn: day(-7),
    expiresOn: null,
    createdByName: 'مصطفى عاطف',
    createdAt: '2026-12-19T18:00:00Z',
    updatedAt: '2026-12-19T18:00:00Z',
    archivedAt: null,
    archiveReason: null,
  },
  {
    id: 'an-2',
    titleAr: 'رحلة فرقة النيل أ إلى الفيوم',
    titleEn: null,
    bodyAr: 'التجمع أمام المقر الساعة السابعة صباحًا. يُرجى إحضار زجاجة مياه وقبعة، ومن لم يسلم إقرار ولي الأمر لا يُصعد.',
    bodyEn: null,
    audienceKind: 'unit',
    audienceStageId: null,
    audienceUnitId: 'unit-n1-a',
    audienceRole: null,
    stageNameAr: null,
    unitNameAr: 'فرقة النيل أ',
    roleNameAr: null,
    status: 'published',
    state: 'scheduled',
    publishOn: day(7),
    expiresOn: day(13),
    createdByName: 'مريم حسن',
    createdAt: '2026-12-22T09:30:00Z',
    updatedAt: '2026-12-22T09:30:00Z',
    archivedAt: null,
    archiveReason: null,
  },
  {
    id: 'an-3',
    titleAr: 'تعميم على مرحلة الأشبال',
    titleEn: null,
    bodyAr: 'تم تعديل موعد الاجتماع الأسبوعي إلى الخميس بدلًا من السبت، بدءًا من الأسبوع القادم.',
    bodyEn: null,
    audienceKind: 'stage',
    audienceStageId: 'stage-ashbal',
    audienceUnitId: null,
    audienceRole: null,
    stageNameAr: 'الأشبال',
    unitNameAr: null,
    roleNameAr: null,
    status: 'draft',
    state: 'draft',
    publishOn: day(1),
    expiresOn: null,
    createdByName: 'مصطفى عاطف',
    createdAt: '2026-12-26T20:10:00Z',
    updatedAt: '2026-12-26T20:10:00Z',
    archivedAt: null,
    archiveReason: null,
  },
  {
    id: 'an-4',
    titleAr: 'فتح باب التطوع في معسكر الشتاء',
    titleEn: null,
    bodyAr: 'من يرغب في المشاركة في تنظيم المعسكر يسجل اسمه لدى مفوض البرامج قبل نهاية الشهر.',
    bodyEn: null,
    audienceKind: 'all',
    audienceStageId: null,
    audienceUnitId: null,
    audienceRole: null,
    stageNameAr: null,
    unitNameAr: null,
    roleNameAr: null,
    status: 'published',
    state: 'expired',
    publishOn: day(-30),
    expiresOn: day(-10),
    createdByName: 'سارة محمد',
    createdAt: '2026-11-28T11:00:00Z',
    updatedAt: '2026-11-28T11:00:00Z',
    archivedAt: null,
    archiveReason: null,
  },
  {
    id: 'an-5',
    titleAr: 'تغيير موعد حفل نهاية العام',
    titleEn: null,
    bodyAr: 'تم تأجيل الحفل أسبوعًا بناءً على طلب أولياء الأمور.',
    bodyEn: null,
    audienceKind: 'all',
    audienceStageId: null,
    audienceUnitId: null,
    audienceRole: null,
    stageNameAr: null,
    unitNameAr: null,
    roleNameAr: null,
    status: 'archived',
    state: 'archived',
    publishOn: day(-40),
    expiresOn: null,
    createdByName: 'مصطفى عاطف',
    createdAt: '2026-11-25T08:00:00Z',
    updatedAt: '2026-12-02T08:00:00Z',
    archivedAt: '2026-12-02T08:00:00Z',
    archiveReason: 'صدر تعميم جديد يحل محله',
  },
];

const fixture: AnnouncementRepository = {
  isConfigured: true,
  async loadAdmin() {
    return { ok: true as const, data: { rows, canManage: true } };
  },
  async loadOptions() {
    return {
      ok: true as const,
      data: {
        stages: [
          { id: 'stage-baraem', code: 'baraem', nameAr: 'البراعم', gender: 'mixed' },
          { id: 'stage-ashbal', code: 'ashbal', nameAr: 'الأشبال', gender: 'male' },
          { id: 'stage-murshidat', code: 'murshidat', nameAr: 'المرشدات', gender: 'female' },
        ],
        units: [
          { id: 'unit-n1-a', code: 'n1-a', nameAr: 'فرقة النيل أ', stageId: 'stage-baraem', sectionNameAr: 'شمال' },
          { id: 'unit-a1', code: 'a1', nameAr: 'فرقة الأشبال أ', stageId: 'stage-ashbal', sectionNameAr: 'شمال' },
        ],
        roles: [
          { code: 'unit_leader', nameAr: 'قائد الفريق الكشفي' },
          { code: 'parent', nameAr: 'ولي أمر' },
          { code: 'member', nameAr: 'عضو' },
        ],
      },
    };
  },
  async save() {
    return { ok: true as const, data: { id: 'an-6', status: 'published', state: 'live' as const } };
  },
  async archive() {
    return { ok: true as const, data: { id: 'an-1', status: 'archived', state: 'archived' as const } };
  },
  async loadFeed() {
    return { ok: true as const, data: [] };
  },
};

export function AnnouncementsPreview() {
  setAnnouncementRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Announcements />
    </div>
  );
}
