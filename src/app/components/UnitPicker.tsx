import { useTranslation } from 'react-i18next';

/**
 * The unit a screen is showing, when the person may open more than one.
 *
 * One unit is not a choice: a select with a single option asks a question with one answer. With one unit the screen
 * names it in its own header and draws no control, so nobody spends a tap confirming what is already true.
 */
export function UnitPicker({
  label,
  units,
  value,
  onChange,
  disabled = false,
  className,
}: {
  label: string;
  units: { id: string; nameAr: string }[];
  value: string;
  onChange: (unitId: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  if (units.length === 0) return null;
  if (units.length === 1) {
    return (
      <p className={`up-single${className ? ` ${className}` : ''}`}>
        <span className="up-single__label">{label}</span>
        <span className="up-single__value">{units[0].nameAr}</span>
      </p>
    );
  }
  return (
    <label className={`up-field${className ? ` ${className}` : ''}`}>
      <span className="up-field__label">{label}</span>
      <select className="up-field__input" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}>
        {units.map((unit) => (
          <option key={unit.id} value={unit.id}>
            {unit.nameAr}
          </option>
        ))}
      </select>
      <span className="up-field__hint">{t('meetings.unitHint')}</span>
    </label>
  );
}
