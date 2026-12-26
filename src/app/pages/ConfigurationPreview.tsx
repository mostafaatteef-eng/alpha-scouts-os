/**
 * Development harness for the configuration screen: the real component, a fixed repository.
 *
 * The screen is behind a session and two permissions, and its history only exists once something has been
 * published. The versions below mirror the state production is actually in after 0044 (revision 1 published
 * and active, the six activity types in order) plus one proposed revision, so a screenshot shows the layout
 * and the states, not invented data pretending to be live. `?mode=propose` renders the same screen for a
 * person who may propose and may not publish, which is the state that has no publish button at all.
 */
import { setConfigRepository, type ConfigRepository, type ConfigVersion } from '../../core/config';
import { Configuration } from './Configuration';
import { harnessFlag } from './harnessFlag';

const items = [
  { code: 'trip', labelAr: 'رحلة', labelEn: 'Trip', sort: 10, enabled: true },
  { code: 'camp', labelAr: 'معسكر', labelEn: 'Camp', sort: 20, enabled: true },
  { code: 'meeting', labelAr: 'اجتماع', labelEn: 'Meeting', sort: 30, enabled: true },
  { code: 'service', labelAr: 'خدمة', labelEn: 'Service', sort: 40, enabled: true },
  { code: 'training', labelAr: 'تدريب', labelEn: 'Training', sort: 50, enabled: true },
  { code: 'other', labelAr: 'أخرى', labelEn: 'Other', sort: 60, enabled: true },
];

const proposed = [
  { code: 'trip', labelAr: 'رحلة', labelEn: 'Trip', sort: 10, enabled: true },
  { code: 'camp', labelAr: 'معسكر تدريبي', labelEn: 'Training camp', sort: 20, enabled: true },
  { code: 'meeting', labelAr: 'اجتماع', labelEn: 'Meeting', sort: 30, enabled: true },
  { code: 'service', labelAr: 'خدمة مجتمعية', labelEn: 'Community service', sort: 40, enabled: true },
  { code: 'training', labelAr: 'تدريب', labelEn: 'Training', sort: 50, enabled: true },
  { code: 'workshop', labelAr: 'ورشة', labelEn: 'Workshop', sort: 60, enabled: true },
  { code: 'other', labelAr: 'أخرى', labelEn: 'Other', sort: 70, enabled: false },
];

const versions: ConfigVersion[] = [
  {
    // The shape production is in after the live acceptance test: a restore published as a new revision,
    // carrying the person's own words and the version it came from.
    id: 'v3', revision: 3, status: 'published', changeReason: 'اختبار قبول — الرجوع للستة',
    authorId: '9f3c1a2e-0000-4000-8000-000000000001', approvedBy: '9f3c1a2e-0000-4000-8000-000000000001',
    publishedAt: '2026-12-26T19:20:00Z', createdAt: '2026-12-26T19:19:00Z', payload: { items },
    isActive: true, restoredFromVersionId: 'v1',
  },
  {
    id: 'v2', revision: 2, status: 'superseded', changeReason: 'ضم ورشة، وتوضيح اسم المعسكر والخدمة',
    authorId: '9f3c1a2e-0000-4000-8000-000000000002', approvedBy: null, publishedAt: '2026-12-26T19:15:00Z',
    createdAt: '2026-12-26T19:10:00Z', payload: { items: proposed }, isActive: false, restoredFromVersionId: null,
  },
  {
    // Published once, then superseded by the restore — the state publish_configuration leaves behind.
    id: 'v1', revision: 1, status: 'superseded', changeReason: 'القائمة الأولى بعد تحويل الأنواع لإعداد',
    authorId: '9f3c1a2e-0000-4000-8000-000000000001', approvedBy: '9f3c1a2e-0000-4000-8000-000000000001',
    publishedAt: '2026-12-26T18:40:00Z', createdAt: '2026-12-26T18:39:00Z', payload: { items }, isActive: false,
    restoredFromVersionId: null,
  },
];

const fixture = (canPublish: boolean): ConfigRepository => ({
  isConfigured: true,
  async activityTypes() {
    return { items, source: 'published' as const };
  },
  async admin(domain: string, key: string) {
    return {
      ok: true as const,
      state: { domain, key, definitionId: 'def-1', activeVersionId: 'v3', versions, canPropose: true, canPublish },
    };
  },
  async propose() {
    return { ok: true as const };
  },
  async publish() {
    return { ok: true as const };
  },
  async rollback() {
    return { ok: true as const };
  },
});

export function ConfigurationPreview() {
  const proposeOnly = harnessFlag('mode') === 'propose';
  // Set here, not at module scope: both harnesses are imported together and the last import would win.
  setConfigRepository(fixture(!proposeOnly));
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Configuration />
    </div>
  );
}
