import { useTranslation } from 'react-i18next';

/** Page controls for a list read a page at a time; it states where the reader is, not just arrows. */
export function Pagination({ page, pageCount, onChange, label }: { page: number; pageCount: number; onChange: (page: number) => void; label: string }) {
  const { t } = useTranslation();
  if (pageCount <= 1) return null;
  const pages = Array.from({ length: pageCount }, (_, index) => index + 1);
  return (
    <nav className="as-pagination" aria-label={label}>
      <button type="button" className="as-btn as-btn--sm" onClick={() => onChange(page - 1)} disabled={page <= 1}>{t('actions.previous')}</button>
      <div className="as-pagination__pages">
        {pages.map((number) => (
          <button
            key={number}
            type="button"
            className="as-pagination__page"
            aria-current={number === page ? 'page' : undefined}
            aria-label={`${t('actions.page')} ${number}`}
            onClick={() => onChange(number)}
          >
            {number}
          </button>
        ))}
      </div>
      <button type="button" className="as-btn as-btn--sm" onClick={() => onChange(page + 1)} disabled={page >= pageCount}>{t('actions.next')}</button>
    </nav>
  );
}
