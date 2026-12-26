/**
 * Number, date and money formatting — one place, one policy.
 *
 * The owner decided on 2026-12-26 that every figure in the interface uses Western digits
 * (0123), in Arabic and in English alike. That decision lives here and nowhere else: if the
 * printed reports ever switch to Arabic-Indic digits (U+0660 to U+0669), this file changes and the screens
 * follow. Components must not call `Intl` or `toLocaleString` directly.
 */
export const DIGITS = 'latn' as const;

/** A locale that forces Latin digits whatever the surrounding language is. */
const NUMERIC = 'en-US-u-nu-latn';
const ARABIC_WITH_LATIN_DIGITS = 'ar-EG-u-nu-latn';
const ENGLISH = 'en-GB-u-nu-latn';

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(NUMERIC).format(value);
}

/** Money is stored in minor units (piastres); this renders it for reading. */
export function formatMoneyMinor(minor: number, currency = 'EGP'): string {
  return new Intl.NumberFormat(NUMERIC, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

export function formatDate(iso: string, locale: 'ar' | 'en' = 'ar'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? ARABIC_WITH_LATIN_DIGITS : ENGLISH, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

/** Membership numbers and codes are identifiers, not quantities: never grouped, never localised. */
export function formatCode(value: string): string {
  return value.replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
}

/** A date with its time, for confirming what a person just entered in a form. */
export function formatDateTime(iso: string, locale: 'ar' | 'en' = 'ar'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? ARABIC_WITH_LATIN_DIGITS : ENGLISH, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

/** A clock time on its own, for a "saved at" line. */
export function formatTime(date: Date, locale: 'ar' | 'en' = 'ar'): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? ARABIC_WITH_LATIN_DIGITS : ENGLISH, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}
