import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  success?: boolean;
  requiredMark?: boolean;
}

/**
 * One labelled input with its hint and its error, wired together by ids so a screen reader reads the message
 * with the field. The error is announced (role="alert"), the input carries aria-invalid, and the label is
 * never a placeholder.
 */
export function Field({ label, hint, error, success = false, requiredMark = false, className, ...rest }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={`as-field ${success ? 'as-field--success' : ''}`.trim()}>
      <label className="as-label" htmlFor={id}>
        {label}
        {requiredMark ? <span className="as-required" aria-hidden="true">*</span> : null}
      </label>
      <input
        id={id}
        className={`as-input ${className ?? ''}`.trim()}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        required={requiredMark || rest.required}
        {...rest}
      />
      {hint ? <p className="as-hint" id={hintId}>{hint}</p> : null}
      {error ? <p className="as-error-text" id={errorId} role="alert">{error}</p> : null}
    </div>
  );
}
