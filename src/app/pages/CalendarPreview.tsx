/**
 * Development harness for the calendar: the real screen over fixed moments around today.
 *
 * The moments are derived from the Cairo day the preview opens on, so the month, the week and the day views all have
 * something in them on any date — and the numbers still come from one list, which is the only way a preview of a
 * calendar is worth looking at.
 */
import { setCalendarRepository, type CalendarRepository, type CalendarEntry, type CalendarKindOption } from '../../core/calendar';
import { addDays, cairoDay, cairoWallToUtc } from '../../core/calendar/week';
import { Calendar } from './Calendar';

const UNITS = [
  { id: 'u-1', nameAr: 'وحدة الكشافة', scope: 'unit' },
  { id: 'u-2', nameAr: 'وحدة الزهرات', scope: 'unit' },
];

const PEOPLE = [
  { id: 'p-1', nameAr: 'أحمد علي' },
  { id: 'p-2', nameAr: 'سارة محمد' },
];

/**
 * The kinds, as the database holds them — the four the organisation uses, with their own two names. The form reads this
 * list and never a constant in the code: a fifth kind is a row, and it shows up here without a deployment.
 */
const KINDS: CalendarKindOption[] = [
  { code: 'meeting', nameAr: 'اجتماع', nameEn: 'Meeting', isActive: true },
  { code: 'activity', nameAr: 'نشاط', nameEn: 'Activity', isActive: true },
  { code: 'event', nameAr: 'مناسبة', nameEn: 'Occasion', isActive: true },
  { code: 'training', nameAr: 'تدريب', nameEn: 'Training', isActive: true },
];

const today = cairoDay(new Date().toISOString());

const at = (day: string, time: string) => cairoWallToUtc(`${day}T${time}`);

const ENTRIES: CalendarEntry[] = [
  {
    id: 'c-1', kind: 'meeting', source: 'meeting', unitId: 'u-1', unitName: 'وحدة الكشافة',
    titleAr: 'اجتماع وحدة الكشافة', titleEn: null, startsAt: at(today, '17:00'), endsAt: at(today, '18:30'),
    place: 'مقر المجموعة', leaderId: 'p-1', leaderName: 'أحمد علي', notes: null,
    cancelled: false, cancelReason: null, canManage: false,
  },
  {
    id: 'c-2', kind: 'event', source: 'manual', unitId: null, unitName: null,
    titleAr: 'حفل تكريم الشارات', titleEn: null, startsAt: at(addDays(today, 2), '19:00'), endsAt: at(addDays(today, 2), '21:00'),
    place: 'قاعة النشاط', leaderId: 'p-2', leaderName: 'سارة محمد', notes: null,
    cancelled: false, cancelReason: null, canManage: true,
  },
  {
    id: 'c-3', kind: 'training', source: 'manual', unitId: 'u-2', unitName: 'وحدة الزهرات',
    titleAr: 'تدريب القيادات الصغيرة', titleEn: null, startsAt: at(addDays(today, 5), '10:00'), endsAt: at(addDays(today, 5), '13:00'),
    place: 'مقر المجموعة', leaderId: 'p-2', leaderName: 'سارة محمد', notes: null,
    cancelled: false, cancelReason: null, canManage: true,
  },
  {
    id: 'c-4', kind: 'activity', source: 'activity', unitId: 'u-1', unitName: 'وحدة الكشافة',
    titleAr: 'معسكر الأشبال', titleEn: null, startsAt: at(addDays(today, -3), '08:00'), endsAt: at(addDays(today, -3), '16:00'),
    place: 'معسكر الهرم', leaderId: null, leaderName: null, notes: null,
    cancelled: false, cancelReason: null, canManage: false,
  },
  {
    id: 'c-5', kind: 'event', source: 'manual', unitId: 'u-1', unitName: 'وحدة الكشافة',
    titleAr: 'تنظيف الكورنيش', titleEn: null, startsAt: at(today, '09:00'), endsAt: at(today, '11:00'),
    place: 'كورنيش النيل', leaderId: 'p-1', leaderName: 'أحمد علي', notes: null,
    cancelled: false, cancelReason: null, canManage: true,
  },
];

const fixture: CalendarRepository = {
  isConfigured: true,
  async settings() {
    return { ok: true as const, data: { weekStart: 6, dayStartHour: 8, dayEndHour: 21 } };
  },
  async units() {
    return { ok: true as const, data: UNITS };
  },
  async people() {
    return { ok: true as const, data: PEOPLE };
  },
  async kinds() {
    return { ok: true as const, data: KINDS };
  },
  async range(from, to, unitId) {
    const inside = ENTRIES.filter((entry) => entry.startsAt < to && (entry.endsAt ?? entry.startsAt) >= from);
    return { ok: true as const, data: unitId === null ? inside : inside.filter((entry) => entry.unitId === unitId) };
  },
  async conflicts(input, excludeId) {
    const start = input.startsAt;
    const end = input.endsAt === '' ? start : input.endsAt;
    const clash = ENTRIES.filter(
      (entry) =>
        entry.id !== excludeId &&
        entry.startsAt < end &&
        start < (entry.endsAt ?? entry.startsAt) &&
        ((input.unitId !== '' && entry.unitId === input.unitId) ||
          (input.place.trim() !== '' && entry.place === input.place.trim())),
    ).map((entry) => ({
      kind: (input.place.trim() !== '' && entry.place === input.place.trim() ? 'place' : 'unit') as 'place' | 'unit',
      entryId: entry.id,
      titleAr: entry.titleAr,
      startsAt: entry.startsAt,
      endsAt: entry.endsAt,
      place: entry.place,
    }));
    return { ok: true as const, data: clash };
  },
  async save() {
    return { ok: true as const, entryId: 'c-new' };
  },
  async cancel() {
    return { ok: true as const };
  },
};

export function CalendarPreview() {
  setCalendarRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Calendar />
    </div>
  );
}
