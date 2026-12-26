import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="as-state">
      <div className="as-state__title">{t('shell.notFoundTitle')}</div>
      <p className="as-state__body">{t('shell.notFoundBody')}</p>
      <Link className="as-btn as-btn--primary as-btn--sm" to="/admin">
        {t('shell.back')}
      </Link>
    </div>
  );
}
