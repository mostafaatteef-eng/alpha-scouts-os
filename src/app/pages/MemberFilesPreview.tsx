/** M19 over fixed rows: one valid, one expiring, one expired, one archived — the four states the tabs divide. */
import { setMemberFilesRepository, type MemberFileRow, type MemberFilesRepository } from '../../core/memberFiles';
import { MemberFiles } from './MemberFiles';

const rows: MemberFileRow[] = [
  { documentId: 'd-1', memberId: 'm-1', memberNameAr: 'يوسف أحمد محمود علي', scoutCode: 'AS-2026-0007', unitAr: 'فرقة النيل أ', kind: 'birth_certificate', description: 'شهادة ميلاد مميكنة', externalUrl: 'https://example.org/birth.pdf', documentDate: '2026-09-01', expiresOn: null, state: 'valid', daysLeft: null, createdByName: 'منى عبد الرحمن', archivedReason: null },
  { documentId: 'd-2', memberId: 'm-2', memberNameAr: 'ملك سمير فؤاد حسن', scoutCode: 'AS-2026-0011', unitAr: 'فرقة الزهرات ب', kind: 'identity_document', description: 'صورة بطاقة ولي الأمر', externalUrl: 'https://example.org/id.pdf', documentDate: '2025-11-01', expiresOn: '2027-01-20', state: 'expiring', daysLeft: 24, createdByName: 'منى عبد الرحمن', archivedReason: null },
  { documentId: 'd-3', memberId: 'm-3', memberNameAr: 'طه رمضان عبد الله', scoutCode: 'AS-2026-0015', unitAr: 'فرقة البراعم أ', kind: 'personal_photo', description: 'صورة شخصية', externalUrl: 'https://example.org/photo.jpg', documentDate: '2025-01-10', expiresOn: '2026-01-10', state: 'expired', daysLeft: -351, createdByName: 'منى عبد الرحمن', archivedReason: null },
  { documentId: 'd-4', memberId: 'm-4', memberNameAr: 'حسين عمرو سيد', scoutCode: 'AS-2026-0019', unitAr: 'فرقة الكشافة أ', kind: 'other', description: 'رابط خاطئ', externalUrl: 'https://example.org/wrong.pdf', documentDate: '2026-02-02', expiresOn: null, state: 'archived', daysLeft: null, createdByName: 'منى عبد الرحمن', archivedReason: 'رُبط بعضو آخر بالخطأ' },
];

const fixture: MemberFilesRepository = {
  isConfigured: true,
  async capabilities() { return { ok: true, data: { view: true, update: true } }; },
  async overview() { return { ok: true, data: rows }; },
  async archive() { return { ok: true, data: true }; },
};

export function MemberFilesPreview() {
  setMemberFilesRepository(fixture);
  return <div style={{ padding: 16, minHeight: '100vh' }}><MemberFiles /></div>;
}
