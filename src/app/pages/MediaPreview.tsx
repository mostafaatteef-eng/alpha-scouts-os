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
    id: '1', privatePath: 'bazaar-alpha.jpg', byteSize: 169100, kind: 'poster', titleAr: 'بازار ألفا', titleEn: 'Alpha Bazaar',
    descriptionAr: 'بازار خيري ينظمه الأعضاء وأولياء الأمور، والدخل يذهب إلى أنشطة المجموعات.', descriptionEn: null,
    altAr: 'بوستر بازار ألفا', altEn: null, storagePath: 'bazaar-alpha.jpg', publicUrl: `${base}bazaar-alpha.jpg`,
    displayOrder: 10, status: 'published', consentBasis: 'organization_owner', consentGivenBy: 'Mostafa Atef',
    consentRecordedOn: '2026-12-26', publishedAt: '2026-12-26T18:00:00Z', unpublishedReason: null,
  },
  {
    id: '2', privatePath: 'activity-kayak.jpg', byteSize: 160582, kind: 'image', titleAr: 'رحلة تجديف', titleEn: 'A kayaking day',
    descriptionAr: 'من أنشطة المجموعة: التدريب على الماء والثقة بالنفس.', descriptionEn: null,
    altAr: 'فتاة في قارب تجديف', altEn: null, storagePath: 'activity-kayak.jpg', publicUrl: `${base}activity-kayak.jpg`,
    displayOrder: 20, status: 'published', consentBasis: 'organization_owner', consentGivenBy: 'Mostafa Atef',
    consentRecordedOn: '2026-12-26', publishedAt: '2026-12-26T18:00:00Z', unpublishedReason: null,
  },
  {
    id: '3', privatePath: 'activity-leader-circle.jpg', byteSize: 169242, kind: 'image', titleAr: 'حلقة القادة', titleEn: 'The leaders circle',
    descriptionAr: 'قائد يتحدث مع الأعضاء في اجتماع المجموعة.', descriptionEn: null,
    altAr: 'قائد يتحدث مع أعضاء', altEn: null, storagePath: 'activity-leader-circle.jpg', publicUrl: `${base}activity-leader-circle.jpg`,
    displayOrder: 30, status: 'published', consentBasis: 'organization_owner', consentGivenBy: 'Mostafa Atef',
    consentRecordedOn: '2026-12-26', publishedAt: '2026-12-26T18:00:00Z', unpublishedReason: null,
  },
  {
    id: '4', privatePath: 'activity-conversation.jpg', byteSize: 110516, kind: 'image', titleAr: 'حوار في الاجتماع', titleEn: 'A conversation',
    descriptionAr: 'أعضاء يتحدثون في لقاء المجموعة.', descriptionEn: null,
    // A draft: the original is in the private bucket and there is no public copy, so the screen shows the
    // "not public yet" cell rather than a broken picture.
    altAr: 'عضوتان في حوار', altEn: null, storagePath: null, publicUrl: '',
    displayOrder: 40, status: 'draft', consentBasis: null, consentGivenBy: null,
    consentRecordedOn: null, publishedAt: null, unpublishedReason: null,
  },
  {
    id: '5', privatePath: 'activity-drawing.jpg', byteSize: 109539, kind: 'image', titleAr: 'ورشة الرسم', titleEn: 'A drawing workshop',
    descriptionAr: 'كل عضو يحكي جزء من عالمه، بطريقته الخاصة.', descriptionEn: null,
    // Withdrawn: the public copy was deleted when it was unpublished, so there is nothing public to show.
    altAr: 'طفل يرسم', altEn: null, storagePath: null, publicUrl: '',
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
    return { ok: true as const, storagePath: 'uploaded.jpg', byteSize: 4096, contentSha256: null };
  },
  async create() {
    return { ok: true };
  },
  async publish() {
    return { ok: true as const };
  },
  async unpublish() {
    return { ok: true as const };
  },
};

export function MediaPreview() {
  // Set here, not at module scope: both harnesses are imported together and the last import would win.
  setMediaRepository(fixture);
  return <Media />;
}
