/**
 * Development harness for the reader's feed: three live announcements, over fixed data.
 *
 * The dates are relative to today, so a card always shows something published and still running: a feed of fixed dates
 * would eventually demonstrate an announcement that should have expired.
 */
import { setAnnouncementRepository, type AnnouncementRepository } from '../../core/announcements';
import { AnnouncementFeed } from './AnnouncementFeed';

/** A day `offset` days from today, as `YYYY-MM-DD` — the shape the row carries. */
const day = (offset: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};

const fixture: AnnouncementRepository = {
  isConfigured: true,
  async loadAdmin() {
    return { ok: true as const, data: { rows: [], canManage: false } };
  },
  async loadOptions() {
    return { ok: true as const, data: { stages: [], units: [], roles: [] } };
  },
  async save() {
    return { ok: false as const, problem: { code: 'not_configured', params: {} } };
  },
  async archive() {
    return { ok: false as const, problem: { code: 'not_configured', params: {} } };
  },
  async loadFeed() {
    return {
      ok: true as const,
      data: [
        {
          id: 'an-1',
          titleAr: 'اجتماع قادة الفرق يوم السبت',
          titleEn: null,
          bodyAr: 'الاجتماع في مقر المجموعة الساعة العاشرة صباحًا. الحضور إلزامي لكل قائد فرقة، ويُحضر معه كشف الحضور الشهري.',
          bodyEn: null,
          audienceKind: 'role' as const,
          publishOn: day(-7),
          expiresOn: null,
        },
        {
          id: 'an-2',
          titleAr: 'رحلة فرقة النيل أ إلى الفيوم',
          titleEn: null,
          bodyAr: 'التجمع أمام المقر الساعة السابعة صباحًا. يُرجى إحضار زجاجة مياه وقبعة، ومن لم يسلم إقرار ولي الأمر لا يُصعد.',
          bodyEn: null,
          audienceKind: 'unit' as const,
          publishOn: day(-1),
          expiresOn: day(13),
        },
        {
          id: 'an-3',
          titleAr: 'فتح باب التطوع في معسكر الشتاء',
          titleEn: null,
          bodyAr: 'من يرغب في المشاركة في تنظيم المعسكر يسجل اسمه لدى مفوض البرامج قبل نهاية الشهر.',
          bodyEn: null,
          audienceKind: 'all' as const,
          publishOn: day(-3),
          expiresOn: day(4),
        },
      ],
    };
  },
};

export function AnnouncementFeedPreview() {
  setAnnouncementRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <AnnouncementFeed />
    </div>
  );
}
