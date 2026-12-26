/**
 * Development harness for the field screen: the real component over a fixed repository.
 *
 * It exists because the screen needs a session, `configuration.propose` and a published configuration to say
 * anything at all. The definitions below are the shape a real group ends up with after a season: a required text, a
 * number, a choice, a yes/no, a date and a file. Anything captured here is a harness, not live data.
 */
import { setFieldsRepository, type FieldDefinition, type FieldsRepository, type FieldVersion } from '../../core/fields';
import { ActivityFields } from './ActivityFields';

const published: FieldDefinition[] = [
  { code: 'meeting_point', labelAr: 'نقطة التجمع', labelEn: 'Meeting point', type: 'text', required: true, enabled: true, options: [], sort: 10 },
  { code: 'seats', labelAr: 'عدد المقاعد', labelEn: 'Seats', type: 'number', required: false, enabled: true, options: [], sort: 20 },
  { code: 'level', labelAr: 'المستوى', labelEn: 'Level', type: 'select', required: false, enabled: true, options: ['beginner', 'advanced'], sort: 30 },
  { code: 'bus', labelAr: 'أتوبيس', labelEn: 'Bus', type: 'boolean', required: false, enabled: true, options: [], sort: 40 },
  { code: 'alt_date', labelAr: 'تاريخ بديل', labelEn: 'Alternative date', type: 'date', required: false, enabled: true, options: [], sort: 50 },
  { code: 'packing', labelAr: 'قائمة التجهيز', labelEn: 'Packing list', type: 'file', required: false, enabled: true, options: [], sort: 60 },
];

const versions: FieldVersion[] = [
  { id: 'v-4', revision: 4, status: 'validated', changeReason: 'ضفنا سؤال الأتوبيس', createdAt: '2026-12-26T20:10:00Z', isActive: false, fields: [...published, { code: 'notes', labelAr: 'ملاحظات', labelEn: 'Notes', type: 'text', required: false, enabled: true, options: [], sort: 70 }] },
  { id: 'v-3', revision: 3, status: 'published', changeReason: 'قائمة التجهيز', createdAt: '2026-12-20T18:00:00Z', isActive: true, fields: published },
  // Two shapes of "replaced", on purpose: one the store already marks `superseded`, and one it still calls
  // `published` because that is what it was when it was published. Both read «متجاوَز» on the screen, because the
  // label comes from which version is live — not from a stored value that is true of every version ever published.
  { id: 'v-2', revision: 2, status: 'superseded', changeReason: 'قبل قائمة التجهيز', createdAt: '2026-12-16T12:00:00Z', isActive: false, fields: published.slice(0, 4) },
  { id: 'v-1', revision: 1, status: 'published', changeReason: 'أول تعريف', createdAt: '2026-12-12T09:00:00Z', isActive: false, fields: published.slice(0, 3) },
];

const fixture: FieldsRepository = {
  isConfigured: true,
  async read() {
    return { ok: true as const, fields: published, values: {} };
  },
  async versions() {
    return { ok: true as const, versions, canPublish: true };
  },
  async propose() {
    return { ok: true as const, id: 'v-4' };
  },
  async publish() {
    return { ok: true as const };
  },
  async saveValues() {
    return { ok: true as const };
  },
};

export function ActivityFieldsPreview() {
  setFieldsRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <ActivityFields />
    </div>
  );
}
