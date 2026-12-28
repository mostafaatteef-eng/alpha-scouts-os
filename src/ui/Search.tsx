import { Search as SearchIcon } from 'lucide-react';
import type { InputHTMLAttributes } from 'react';

/** The list's search field: a labelled form control with a magnifier, not a decorated div. */
export function Search({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <div className={`as-search ${className ?? ''}`.trim()}>
      <SearchIcon aria-hidden="true" />
      <input type="search" className="as-input" aria-label={label} {...rest} />
    </div>
  );
}
