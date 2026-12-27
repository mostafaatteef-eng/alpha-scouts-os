import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays } from 'lucide-react';
import { EMPTY_PARTS, clean, fromParts, step, toParts, type DateParts } from '../../core/format/date-field';
import './date-field.css';

/**
 * The character between one box and the next, by the position of the box it follows: a slash inside the date, a space
 * between the date and the time, a colon inside the time. One table, so a box added later cannot silently take the
 * separator of the box before it (which is how `16/37` reached the screen).
 */
const SEPARATORS: Record<number, string> = { 0: '/', 1: '/', 2: ' ', 3: ':' };

/**
 * A date and time, in the order an Arabic reader expects: day, month, year, then hour and minute.
 *
 * It is not a `datetime-local`: the browser draws that control in the browser's own locale, so an Arabic screen showed
 * `mm/dd/yyyy` and there was no way to change it (`lang` is ignored for this input type). Five small boxes are typed
 * into directly, stepped with the arrow keys, and they produce exactly the string `datetime-local` produced, so
 * nothing downstream changed.
 */
export function DateField({
  value,
  onChange,
  label,
  hint,
  id,
  required,
  mode = 'datetime',
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  hint?: string;
  id?: string;
  required?: boolean;
  /** `date` drops the two time boxes and answers `YYYY-MM-DD`; the boxes and the order stay the same. */
  mode?: 'date' | 'datetime';
}) {
  const { t } = useTranslation();
  const generated = useId();
  const fieldId = id ?? generated;
  const partsOrder: (keyof DateParts)[] = mode === 'date' ? ['day', 'month', 'year'] : ['day', 'month', 'year', 'hour', 'minute'];
  const [parts, setParts] = useState<DateParts>(() => toParts(value));
  const [touched, setTouched] = useState(false);
  const inputs = useRef<Record<keyof DateParts, HTMLInputElement | null>>({ day: null, month: null, year: null, hour: null, minute: null });

  // The value can change from outside (a draft loaded, a reset): the boxes follow it, but not while typing.
  useEffect(() => {
    if (!touched) setParts(toParts(value));
  }, [value, touched]);

  const commit = (next: DateParts) => {
    setParts(next);
    setTouched(true);
    const assembled = fromParts(next);
    onChange(assembled ? (mode === 'date' ? assembled.slice(0, 10) : assembled) : '');
  };

  const set = (part: keyof DateParts, raw: string) => commit({ ...parts, [part]: clean(part, raw) });

  const onKeyDown = (part: keyof DateParts) => (event: React.KeyboardEvent<HTMLInputElement>) => {
    const order = partsOrder;
    const index = order.indexOf(part);
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      commit({ ...parts, [part]: step(part, parts[part], event.key === 'ArrowUp' ? 1 : -1) });
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // In a right-to-left layout the next box is to the left, so the keys follow the layout, not the numbers.
      event.preventDefault();
      const next = event.key === 'ArrowLeft' ? index + 1 : index - 1;
      const target = order[next];
      if (target) inputs.current[target]?.focus();
      return;
    }
    if (event.key === 'Backspace' && parts[part] === '' && index > 0) {
      const target = order[index - 1];
      inputs.current[target]?.focus();
    }
  };

  const invalid = touched && value === '';
  const order = partsOrder;

  return (
    <div className={`df${invalid ? ' is-invalid' : ''}`}>
      <span className="df__label" id={`${fieldId}-label`}>
        {label}
        {required ? <span className="df__req"> *</span> : null}
      </span>
      <div className="df__boxes" role="group" aria-labelledby={`${fieldId}-label`}>
        {order.map((part, index) => (
          <span className="df__part" key={part}>
            <input
              ref={(el) => {
                inputs.current[part] = el;
              }}
              id={index === 0 ? fieldId : `${fieldId}-${part}`}
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              aria-label={t(`dateField.${part}`)}
              value={parts[part]}
              onChange={(event) => set(part, event.target.value)}
              onKeyDown={onKeyDown(part)}
              onFocus={(event) => event.target.select()}
              className={`df__input df__input--${part}`}
            />
            {index < order.length - 1 && SEPARATORS[index] ? <span className="df__sep" aria-hidden="true">{SEPARATORS[index]}</span> : null}
          </span>
        ))}
        <CalendarDays size={14} aria-hidden="true" className="df__icon" />
      </div>
      <span className="df__hint">
        {invalid ? t('dateField.invalid') : (hint ?? t(mode === 'date' ? 'dateField.dateHint' : 'dateField.hint'))}
      </span>
    </div>
  );
}
