import { useId, type ReactNode, type SelectHTMLAttributes } from 'react';

export interface SelectOption { value: string; label: ReactNode }

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'children'> {
  label: ReactNode;
  options: SelectOption[];
  hint?: ReactNode;
  anyLabel?: ReactNode;
}

/** A labelled native select: the platform's own control, so a phone gets its own picker. */
export function Select({ label, options, hint, anyLabel, className, ...rest }: SelectProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="as-field">
      <label className="as-label" htmlFor={id}>{label}</label>
      <select id={id} className={`as-select ${className ?? ''}`.trim()} aria-describedby={hintId} {...rest}>
        {anyLabel ? <option value="">{anyLabel}</option> : null}
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      {hint ? <p className="as-hint" id={hintId}>{hint}</p> : null}
    </div>
  );
}
