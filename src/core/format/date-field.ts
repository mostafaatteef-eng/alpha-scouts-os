/**
 * The pieces of a date-and-time field that a person types into.
 *
 * The product shows dates in Arabic and stores them as `YYYY-MM-DDTHH:mm` — the same value a `datetime-local` input
 * carries, so nothing downstream changes when the control changes. The browser's own `datetime-local` renders its
 * placeholder in the browser's locale, not the page's, which is why an Arabic screen was showing `mm/dd/yyyy`. This
 * splits the value into the five numbers a person actually reads: day, month, year, hour, minute.
 *
 * Everything here is pure, so the rules are tested without a browser.
 */
export interface DateParts {
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
}

export const EMPTY_PARTS: DateParts = { day: '', month: '', year: '', hour: '', minute: '' };

const pad = (value: string, length = 2) => value.padStart(length, '0');

/** `YYYY-MM-DDTHH:mm` or `YYYY-MM-DD` → its parts. Anything unreadable becomes empty parts, never a guessed date. */
export function toParts(value: string | null | undefined): DateParts {
  if (!value) return { ...EMPTY_PARTS };
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!match) return { ...EMPTY_PARTS };
  const [, year, month, day, hour = '', minute = ''] = match;
  return { day, month, year, hour, minute };
}

/** The five parts → `YYYY-MM-DDTHH:mm`, or null when they do not make a real moment. */
export function fromParts(parts: DateParts): string | null {
  const day = Number(parts.day);
  const month = Number(parts.month);
  const year = Number(parts.year);
  const hour = parts.hour === '' ? 0 : Number(parts.hour);
  const minute = parts.minute === '' ? 0 : Number(parts.minute);

  if (!parts.day || !parts.month || !parts.year || String(parts.year).length !== 4) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (year < 1900 || year > 2200) return null;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;

  // A day that does not exist in that month is not a date: 31 February is refused, not rolled into March.
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;

  return `${pad(String(year), 4)}-${pad(String(month))}-${pad(String(day))}T${pad(String(hour))}:${pad(String(minute))}`;
}

/** Digits only, clipped to what the part can hold. Typing is never rejected mid-way; it is clipped. */
export function clean(part: keyof DateParts, raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (part === 'year') return digits.slice(0, 4);
  return digits.slice(0, 2);
}

/** The arrow keys step a part, wrapping inside its own range and carrying nothing into the next part. */
export function step(part: keyof DateParts, value: string, delta: number): string {
  const current = value === '' ? null : Number(value);
  const range: Record<keyof DateParts, [number, number]> = {
    day: [1, 31],
    month: [1, 12],
    year: [1900, 2200],
    hour: [0, 23],
    minute: [0, 59],
  };
  const [min, max] = range[part];
  if (current === null) return part === 'year' ? '' : '';
  const next = current + delta;
  if (next < min) return part === 'year' ? String(min) : pad(String(max));
  if (next > max) return part === 'year' ? String(max) : pad(String(min));
  return part === 'year' ? String(next) : pad(String(next));
}
