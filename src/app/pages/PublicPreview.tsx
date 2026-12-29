/**
 * Development harness for the public page: the real component, a fixed repository.
 *
 * The public page reads publications from the database, which a local build has no session for. This
 * harness feeds it the five seed publications so the gallery can be seen and measured at both widths.
 */
import { setMediaRepository, type MediaItem, type MediaRepository } from '../../core/media';
import { PublicHome } from './PublicHome';

const base = '/tmp-fixtures/';

const items: MediaItem[] = [
  {
    id: '1', kind: 'poster', titleAr: 'بازار ألفا', titleEn: 'Alpha Bazaar',
    descriptionAr: 'بازار خيري ينظمه الأعضاء وأولياء الأمور، والدخل يذهب إلى أنشطة المجموعات.', descriptionEn: null,
    altAr: 'بوستر بازار ألفا', altEn: null, storagePath: 'bazaar-alpha.jpg', privatePath: 'bazaar-alpha.jpg', byteSize: 169100, publicUrl: 'https://stuqksfglmttcgidjbhs.supabase.co/storage/v1/object/public/media-public/bazaar-alpha.jpg', displayOrder: 10,
  },
  {
    id: '2', kind: 'image', titleAr: 'رحلة تجديف', titleEn: 'A kayaking day',
    descriptionAr: 'من أنشطة المجموعة: التدريب على الماء والثقة بالنفس.', descriptionEn: null,
    altAr: 'فتاة في قارب تجديف', altEn: null, storagePath: 'activity-kayak.jpg', privatePath: 'activity-kayak.jpg', byteSize: 160582, publicUrl: 'https://stuqksfglmttcgidjbhs.supabase.co/storage/v1/object/public/media-public/activity-kayak.jpg', displayOrder: 20,
  },
  {
    id: '3', kind: 'image', titleAr: 'حلقة القادة', titleEn: 'The leaders circle',
    descriptionAr: 'قائد يتحدث مع الأعضاء في اجتماع المجموعة.', descriptionEn: null,
    altAr: 'قائد يتحدث مع أعضاء', altEn: null, storagePath: 'activity-leader-circle.jpg', privatePath: 'activity-leader-circle.jpg', byteSize: 169242, publicUrl: 'https://stuqksfglmttcgidjbhs.supabase.co/storage/v1/object/public/media-public/activity-leader-circle.jpg', displayOrder: 30,
  },
  {
    id: '4', kind: 'image', titleAr: 'حوار في الاجتماع', titleEn: 'A conversation',
    descriptionAr: 'أعضاء يتحدثون في لقاء المجموعة.', descriptionEn: null,
    altAr: 'عضوتان في حوار', altEn: null, storagePath: 'activity-conversation.jpg', privatePath: 'activity-conversation.jpg', byteSize: 110516, publicUrl: 'https://stuqksfglmttcgidjbhs.supabase.co/storage/v1/object/public/media-public/activity-conversation.jpg', displayOrder: 40,
  },
  {
    id: '5', kind: 'image', titleAr: 'ورشة الرسم', titleEn: 'A drawing workshop',
    descriptionAr: 'كل عضو يحكي جزء من عالمه، بطريقته الخاصة.', descriptionEn: null,
    altAr: 'طفل يرسم', altEn: null, storagePath: 'activity-drawing.jpg', privatePath: 'activity-drawing.jpg', byteSize: 109539, publicUrl: 'https://stuqksfglmttcgidjbhs.supabase.co/storage/v1/object/public/media-public/activity-drawing.jpg', displayOrder: 50,
  },
];

const fixture: MediaRepository = {
  isConfigured: true,
  async loadPublic() {
    return { ok: true, items };
  },
  async loadAdmin() {
    return { ok: true, rows: [], canCreate: false, canApprove: false };
  },
  async upload() {
    return { ok: false, message: 'media.errors.image' };
  },
  async create() {
    return { ok: false, reason: 'not_configured', message: 'media.writes.error' };
  },
  async publish() {
    return { ok: false, reason: 'not_configured', message: 'media.writes.error' };
  },
  async unpublish() {
    return { ok: false, reason: 'not_configured', message: 'media.writes.error' };
  },
};

export function PublicPreview() {
  // Set here, not at module scope: both harnesses are imported together and the last import would win.
  setMediaRepository(fixture);
  return <PublicHome />;
}
