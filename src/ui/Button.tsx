import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'quiet' | 'danger' | 'gold';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** The control is working: it keeps its width, drops its label for a spinner, and refuses a second press. */
  loading?: boolean;
  block?: boolean;
  icon?: ReactNode;
}

/**
 * The one button in the product. Variants map to the state set defined once in app.css, so a screen never
 * re-invents a hover, a focus ring or a disabled look. `loading` sets aria-busy and disables the control: a
 * second press while a write is in flight is the defect this exists to prevent.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, block = false, icon, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  const classes = [
    'as-btn',
    variant === 'primary' ? 'as-btn--primary' : '',
    variant === 'secondary' ? 'as-btn--secondary' : '',
    variant === 'ghost' ? 'as-btn--ghost' : '',
    variant === 'quiet' ? 'as-btn--quiet' : '',
    variant === 'danger' ? 'as-btn--danger' : '',
    variant === 'gold' ? 'as-btn--gold' : '',
    size === 'sm' ? 'as-btn--sm' : '',
    block ? 'as-btn--block' : '',
    loading ? 'as-btn--loading' : '',
    className ?? '',
  ].filter(Boolean).join(' ');
  return (
    <button ref={ref} type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {icon}
      {children}
    </button>
  );
});
