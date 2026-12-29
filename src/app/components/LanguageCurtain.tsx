import { useTranslation } from 'react-i18next';
import './language-curtain.css';

/**
 * The curtain that covers the redraw when the language changes.
 *
 * Switching language rebuilds every string on the page at once. Without a cover the screen is visible through that
 * rebuild: half the page in the old language, half in the new, labels changing width and rows reflowing under the
 * reader's eye. The curtain is a plain veil in the brand's own ink with the organisation's name on it and a gold line
 * that says work is happening — no logo file to fetch, no animation beyond one line, and nothing at all for anyone who
 * asked their system to reduce motion.
 */
export function LanguageCurtain({ show }: { show: boolean }) {
  const { t } = useTranslation();
  if (!show) return null;
  return (
    <div className="lc-veil" role="status" aria-live="polite" aria-label={t('shell.switchingLanguage')}>
      <p className="lc-word">{t('app.name')}</p>
      <span className="lc-bar" aria-hidden="true" />
    </div>
  );
}
