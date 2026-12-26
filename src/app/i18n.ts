import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from './locales/ar.json';
import en from './locales/en.json';

export const SUPPORTED_LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export function directionFor(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

/** Applies lang + dir to the document. Arabic is the default and is RTL. */
export function applyDocumentLocale(locale: Locale): void {
  document.documentElement.setAttribute('lang', locale);
  document.documentElement.setAttribute('dir', directionFor(locale));
}

export async function initI18n(locale: Locale = 'ar') {
  if (!i18next.isInitialized) {
    await i18next.use(initReactI18next).init({
      resources: { ar: { translation: ar }, en: { translation: en } },
      lng: locale,
      fallbackLng: 'ar',
      supportedLngs: [...SUPPORTED_LOCALES],
      interpolation: { escapeValue: false },
      returnNull: false,
    });
  }
  applyDocumentLocale(locale);
  return i18next;
}

export default i18next;
