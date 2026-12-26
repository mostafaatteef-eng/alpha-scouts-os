/**
 * Development harness for the media screen: the real component, a fixed repository.
 *
 * It exists because the screen is behind a session and a permission, and a screenshot of an empty table
 * would prove nothing about how the table reads. The rows here are the five real seed publications plus
 * one withdrawn example, so what the screenshot shows is the layout, not invented data pretending to be
 * live.
 */
import { setMediaRepository, type MediaRepository, type MediaRow } from '../../core/media';
import { Media } from './Media';

const base = '/tmp-fixtures/';

const rows: MediaRow[] = [
  {
    id: '1', kind: 'poster', titleAr: 'بازار ألفا', titleEn: 'Alpha Bazaar',
    descriptionAr: 'بازار خيري ينظمه الأعضاء وأولياء الأمور، والدخل يذهب إلى أنشطة المجموعات.', descriptionEn: null,
    altAr: 'بوستر بازار ألفا', altEn: null, storagePath: 'bazaar-alpha.jpg', publicUrl: `${base}bazaar-alpha.jpg`,
    displayOrder: 10, status: 'published', consentBasis: 'organization_owner', consentGivenBy: 'Mostafa Atef',
    consentRecordedOn: '2026-12-26', publishedAt: '2026-12-26T18:00:00Z', unpublishedReason: null,
  },
  {
    id: '2', kind: 'image', titleAr: 'رحلة تجديف', titleEn: 'A kayaking day',
    descriptionAr: 'من أنشطة المجموعة: التدريب على الماء والثقة بالنفس.', descriptionEn: null,
    altAr: 'فتاة في قارب تجديف', altEn: null, storagePath: 'activity-kayak.jpg', publicUrl: `${base}activity-kayak.jpg`,
    displayOrder: 20, status: 'published', consentBasis: 'organization_owner', consentGivenBy: 'Mostafa Atef',
    consentRecordedOn: '2026-12-26', publishedAt: '2026-12-26T18:00:00Z', unpublishedReason: null,
  },
  {
    id: '3', kind: 'image', titleAr: 'حلقة القادة', titleEn: 'The leaders circle',
    descriptionAr: 'قائد يتحدث مع الأعضاء في اجتماع المجموعة.', descriptionEn: null,
    altAr: 'قائد يتحدث مع أعضاء', altEn: null, storagePath: 'activity-leader-circle.jpg', publicUrl: `${base}activity-leader-circle.jpg`,
    displayOrder: 30, status: 'published', consentBasis: 'organization_owner', consentGivenBy: 'Mostafa Atef',
    consentRecordedOn: '2026-12-26', publishedAt: '2026-12-26T18:00:00Z', unpublishedReason: null,
  },
  {
    id: '4', kind: 'image', titleAr: 'حوار في الاجتماع', titleEn: 'A conversation',
    descriptionAr: 'أعضاء يتحدثون في لقاء المجموعة.', descriptionEn: null,
    altAr: 'عضوتان في حوار', altEn: null, storagePath: 'activity-conversation.jpg', publicUrl: `${base}activity-conversation.jpg`,
    displayOrder: 40, status: 'draft', consentBasis: null, consentGivenBy: null,
    consentRecordedOn: null, publishedAt: null, unpublishedReason: null,
  },
  {
    id: '5', kind: 'image', titleAr: 'ورشة الرسم', titleEn: 'A drawing workshop',
    descriptionAr: 'كل عضو يحكي جزء من عالمه، بطريقته الخاصة.', descriptionEn: null,
    altAr: 'طفل يرسم', altEn: null, storagePath: 'activity-drawing.jpg', publicUrl: `${base}activity-drawing.jpg`,
    displayOrder: 50, status: 'unpublished', consentBasis: 'organization_owner', consentGivenBy: 'Mostafa Atef',
    consentRecordedOn: '2026-12-26', publishedAt: null, unpublishedReason: 'طلب ولي أمر إيقاف النشر مؤقتًا',
  },
];

const fixture: MediaRepository = {
  isConfigured: true,
  async loadPublic() {
    return { ok: true, items: rows.filter((r) => r.status === 'published') };
  },
  async loadAdmin() {
    return { ok: true, rows, canCreate: true, canApprove: true };
  },
  async upload() {
    return { ok: true, storagePath: 'uploaded.jpg' };
  },
  async create() {
    return { ok: true };
  },
  async publish() {
    return { ok: true };
  },
  async unpublish() {
    return { ok: true };
  },
};

export function MediaPreview() {
  // Set here, not at module scope: both harnesses are imported together and the last import would win.
  setMediaRepository(fixture);
  return <Media />;
}
