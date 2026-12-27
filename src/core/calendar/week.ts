/**
 * The calendar's arithmetic: which day a moment belongs to, which week contains a day, and where a Cairo day starts
 * and ends in UTC.
 *
 * Everything here is pure and takes `YYYY-MM-DD` days or ISO instants, so the rules are tested without a browser. Two
 * decisions run through the whole file:
 *
 *  * **A day is a Cairo day.** The database stores instants in UTC; a meeting at 22:30 UTC on 23 April is 00:30 on 24
 *    April in Cairo, and a calendar that groups by the UTC date puts it on the wrong row. `cairoDay` is the only place
 *    that conversion happens.
 *  * **Cairo's offset is read from the time zone, never added as +2.** Egypt reinstated daylight saving in 2023:
 *    clocks move forward on the last Friday of April and back on the last Thursday of October. `cairoOffsetMinutes`
 *    asks the tz database through `Intl`, so the same code is right in both halves of the year — and the two days a
 *    year when a wall clock happens twice or not at all are covered by tests rather than by hope.
 */

/** 0 = Sunday … 6 = Saturday, the numbering Postgres uses for `extract(dow)`. */
export type WeekStart = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const CAIRO = 'Africa/Cairo';

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

const formatter = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, ...options });

const DAY_FORMAT = formatter({ year: 'numeric', month: '2-digit', day: '2-digit' });
const CLOCK_FORMAT = formatter({ hour: '2-digit', minute: '2-digit', hour12: false });
const OFFSET_FORMAT = formatter({
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** The Cairo calendar day an instant falls on, as `YYYY-MM-DD`. */
export function cairoDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  // en-CA formats as YYYY-MM-DD, which is the shape the rest of this file and the database use.
  return DAY_FORMAT.format(date);
}

/** The Cairo wall clock of an instant, as `HH:mm`. Twice a year the same clock reads twice; this is what a person sees. */
export function cairoClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return CLOCK_FORMAT.format(date);
}

/** How far ahead of UTC Cairo is at an instant, in minutes (120 in winter, 180 in summer). */
export function cairoOffsetMinutes(instantMs: number): number {
  const parts = OFFSET_FORMAT.formatToParts(new Date(instantMs));
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? '0');
  // `hour` can come back as 24 for midnight in some ICU builds; the day arithmetic below tolerates it because the
  // difference is taken against the same wall clock, not against a date.
  const wall = Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second'));
  return Math.round((wall - instantMs) / 60000);
}

/**
 * The first instant of a Cairo day, as an ISO string.
 *
 * A local midnight is not always a real time: on the day the clocks go forward, Cairo's 00:00 does not exist and the
 * day begins at 01:00. So the two offsets Cairo can have are both tried and the **earliest** instant that Cairo reads
 * as that day wins. Iterating an offset converges on ordinary days and oscillates on the two days a year that matter,
 * which is exactly the kind of bug that only appears twice annually.
 */
export function cairoMidnightUtc(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  if (!year || !month || !date) return '';
  const target = Date.UTC(year, month - 1, date, 0, 0, 0);
  const valid = [target - 120 * 60000, target - 180 * 60000]
    .filter((candidate) => cairoDay(new Date(candidate).toISOString()) === day)
    .sort((a, b) => a - b);
  return new Date(valid[0] ?? target - 120 * 60000).toISOString();
}

/** A day plus a number of days, in day arithmetic with no time zone involved. */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const moved = new Date(Date.UTC(year, month - 1, date + days));
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
}

/** 0 = Sunday … 6 = Saturday for a `YYYY-MM-DD` day. */
export function weekdayIndex(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date)).getUTCDay();
}

/** The first day of the week that contains `day`, under a given first day of the week. */
export function startOfWeek(day: string, weekStart: number): string {
  const offset = (weekdayIndex(day) - weekStart + 7) % 7;
  return addDays(day, -offset);
}

/** The seven days of the week that contains `day`. */
export function weekDays(day: string, weekStart: number): string[] {
  const first = startOfWeek(day, weekStart);
  return Array.from({ length: 7 }, (_, index) => addDays(first, index));
}

/** The first day of the month a day belongs to. */
export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/**
 * Six weeks of seven days, starting on the configured first day, that cover the month a day belongs to.
 *
 * Always six rows: a month that needs five would otherwise make the grid change height between months, and a calendar
 * that jumps under the pointer is a calendar people misread.
 */
export function monthGrid(day: string, weekStart: number): string[][] {
  const first = startOfWeek(startOfMonth(day), weekStart);
  return Array.from({ length: 6 }, (_, row) =>
    Array.from({ length: 7 }, (_, column) => addDays(first, row * 7 + column)),
  );
}

/** The month a day belongs to, as `YYYY-MM`. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** The month before or after the one a day belongs to, keeping the first of the month. */
export function shiftMonth(day: string, months: number): string {
  const [year, month] = day.split('-').map(Number);
  const moved = new Date(Date.UTC(year, month - 1 + months, 1));
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-01`;
}

/** The UTC window of a Cairo day: `[start, end)`. */
export function dayBoundsUtc(day: string): { from: string; to: string } {
  return { from: cairoMidnightUtc(day), to: cairoMidnightUtc(addDays(day, 1)) };
}

/** The UTC window of the week containing a day. */
export function weekBoundsUtc(day: string, weekStart: number): { from: string; to: string } {
  const first = startOfWeek(day, weekStart);
  return { from: cairoMidnightUtc(first), to: cairoMidnightUtc(addDays(first, 7)) };
}

/** The UTC window of the six-week grid that draws the month containing a day. */
export function monthBoundsUtc(day: string, weekStart: number): { from: string; to: string } {
  const grid = monthGrid(day, weekStart);
  return {
    from: cairoMidnightUtc(grid[0][0]),
    to: cairoMidnightUtc(addDays(grid[5][6], 1)),
  };
}

/** A day as a person reads it, without the time zone: `2026-04-24` → `24 أبريل 2026` in Arabic. */
export function formatCairoDay(day: string, locale: 'ar' | 'en'): string {
  const [year, month, date] = day.split('-').map(Number);
  if (!year) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB-u-nu-latn', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

/** The name of a weekday, for the grid's header row. */
export function weekdayName(day: string, locale: 'ar' | 'en'): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB-u-nu-latn', {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

/**
 * A Cairo wall clock typed into a form (`YYYY-MM-DDTHH:mm`) → the UTC instant to store.
 *
 * The form collects what a person reads off a clock in Cairo, and the database stores instants. Both offsets Cairo can
 * have are tried, and the one whose Cairo wall clock reads back as what was typed wins.
 *
 * Two hours a year there is no such instant, or two of them. In the spring the clock skips 00:00–00:59, so a time in
 * that hour is not a moment that exists: it becomes the moment the day began, which is what the person meant. In the
 * autumn the clock reads 23:00–23:59 twice, and the earlier of the two is chosen; the screen shows the stored instant
 * back in the same form, so the choice is visible rather than silent.
 */
export function cairoWallToUtc(local: string): string {
  const [datePart, timePart = '00:00'] = local.split('T');
  const [year, month, date] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  if (!year || !month || !date) return '';

  const target = Date.UTC(year, month - 1, date, hour || 0, minute || 0, 0);
  const wanted = `${datePart}T${pad(hour || 0)}:${pad(minute || 0)}`;
  const candidates = [target - 120 * 60000, target - 180 * 60000].sort((a, b) => a - b);
  const exact = candidates.filter((candidate) => utcToCairoWall(new Date(candidate).toISOString()) === wanted);
  if (exact.length > 0) return new Date(exact[0]).toISOString();

  // The hour the clocks skipped: the first instant of that Cairo day is the honest reading.
  const dayStart = candidates
    .filter((candidate) => cairoDay(new Date(candidate).toISOString()) === datePart)
    .sort((a, b) => a - b);
  return new Date(dayStart[0] ?? target - 120 * 60000).toISOString();
}

/** A stored instant → the `YYYY-MM-DDTHH:mm` a form edits, in Cairo's wall clock. */
export function utcToCairoWall(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = formatter({
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${read('year')}-${read('month')}-${read('day')}T${read('hour') === '24' ? '00' : read('hour')}:${read('minute')}`;
}
