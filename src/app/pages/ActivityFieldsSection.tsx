import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { coerce, getFieldsRepository, type FieldDefinition, type FieldValue, type FieldValues } from '../../core/fields';
import { formatNumber } from '../../core/format';

/**
 * The custom fields, inside the activity form.
 *
 * It reads the published definitions (not a list in the code) and the values already stored on this activity, and it
 * saves the whole map through the one call the server checks. A field whose definition was removed still arrives in
 * `values`; it is shown as a read-only line, because the value exists and hiding it would be a quiet deletion.
 */
export function ActivityFieldsSection({ activityId }: { activityId: string | null }) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getFieldsRepository();

  const [fields, setFields] = useState<FieldDefinition[]>([]);
  const [values, setValues] = useState<FieldValues>({});
  const [orphans, setOrphans] = useState<[string, FieldValue][]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!repo.isConfigured) {
      setState('failed');
      setProblem(t('fields.states.notConfigured'));
      return;
    }
    const result = await guard(() => repo.read(activityId), () => { setState('failed'); setProblem(t('fields.states.error')); });
    if (!result) return;
    if (!result.ok) {
      setState('failed');
      setProblem(t(result.messageKey));
      return;
    }
    setFields(result.fields);
    setValues(result.values);
    setOrphans(Object.entries(result.values).filter(([code]) => !result.fields.some((field) => field.code === code)));
    setState('ready');
  }, [activityId, repo, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (field: FieldDefinition, raw: string | boolean) => {
    setValues((current) => ({ ...current, [field.code]: coerce(field, raw) }));
    setSaved(false);
  };

  const save = async () => {
    if (!activityId) return;
    setBusy(true);
    const result = await repo.saveValues(activityId, values);
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'fields.errors.error'));
      return;
    }
    setProblem(null);
    setSaved(true);
  };

  if (state === 'loading') return <p className="af-hint">{t('fields.states.loading')}</p>;
  if (state === 'failed') return <p className="af-problem">{problem}</p>;
  if (fields.length === 0 && orphans.length === 0) return null;

  return (
    <section className="af-custom" aria-label={t('fields.formSection')}>
      <h3 className="af-custom__title">{t('fields.formSection')}</h3>
      <div className="af-custom__grid">
        {fields.map((field) => {
          const value = values[field.code];
          const id = `cf-${field.code}`;
          const label = arabic ? field.labelAr : (field.labelEn ?? field.labelAr);
          return (
            <label className="af-input" key={field.code} htmlFor={id}>
              <span>
                {label}
                {field.required ? <span className="af-custom__req"> *</span> : null}
              </span>
              {field.type === 'boolean' ? (
                <input
                  id={id}
                  type="checkbox"
                  checked={value === true}
                  onChange={(e) => set(field, e.target.checked)}
                />
              ) : field.type === 'select' ? (
                <select id={id} value={typeof value === 'string' ? value : ''} onChange={(e) => set(field, e.target.value)}>
                  <option value="">{t('fields.formEmpty')}</option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={id}
                  type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                  dir={field.type === 'text' ? undefined : 'ltr'}
                  value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
                  placeholder={field.type === 'file' ? t('fields.formFileHint') : undefined}
                  onChange={(e) => set(field, e.target.value)}
                />
              )}
            </label>
          );
        })}
      </div>

      {orphans.length > 0 && (
        <dl className="af-custom__orphans">
          {orphans.map(([code, value]) => (
            <div key={code}>
              <dt>
                <code dir="ltr">{code}</code> {t('fields.orphanNote')}
              </dt>
              <dd>{value === null ? '—' : String(value)}</dd>
            </div>
          ))}
        </dl>
      )}

      {problem && <p className="af-problem">{problem}</p>}
      <div className="af-custom__foot">
        <button type="button" className="as-btn as-btn--sm" disabled={busy || !activityId} onClick={() => void save()}>
          {busy ? t('fields.saving') : t('fields.saveValues')}
        </button>
        {saved && (
          <span className="af-custom__saved">
            <Check size={13} /> {t('fields.valuesSaved')}
          </span>
        )}
        {!activityId && <span className="af-hint">{t('fields.saveDraftFirst')}</span>}
        {fields.length > 0 && (
          <span className="af-custom__count" dir="auto">
            {t('fields.fieldCount', { count: fields.length })}
          </span>
        )}
      </div>
    </section>
  );
}
