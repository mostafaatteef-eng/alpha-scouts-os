import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  FALLBACK_ACTIVITY_TYPES,
  getConfigRepository,
  withStoredKind,
  type ConfigItem,
  type ConfigSource,
} from '../../core/config';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  GraduationCap,
  HeartHandshake,
  Loader2,
  Sparkles,
  Tent,
  Users,
} from 'lucide-react';
import { formatDateTime, formatMoneyMinor, formatNumber, formatTime } from '../../core/format';
import { getActivityWriter, type ActivityDraftInput, type UnitOption } from '../../core/activities/writes';
import type { ActivityStatus } from '../../core/activities';
import { ActivityFieldsSection } from './ActivityFieldsSection';
import './activity-form.css';

/**
 * Creating an activity, in six steps.
 *
 * The steps follow the record the table actually holds — type and unit, title, timing, place,
 * capacity and cost, review. Nothing here asks for an itinerary, a budget line or an attachment,
 * because the schema has nowhere to put them yet; a field that silently drops what was typed is
 * worse than a field that is not there.
 *
 * The draft is a real row from the first save (`public.create_activity`, migration 0022), and every
 * later save edits that same row through `public.update_activity_draft`. Leaving a step saves the
 * draft once it exists, so a person who stops halfway finds the activity where they left it.
 */

type StepKey = 'kind' | 'title' | 'when' | 'where' | 'capacity' | 'review';

const STEPS: StepKey[] = ['kind', 'title', 'when', 'where', 'capacity', 'review'];

const KINDS = [
  { value: 'trip', icon: Compass },
  { value: 'camp', icon: Tent },
  { value: 'meeting', icon: Users },
  { value: 'service', icon: HeartHandshake },
  { value: 'training', icon: GraduationCap },
  { value: 'other', icon: Sparkles },
] as const;

/** The icon for a kind is a presentation detail, so it stays in code while the list itself is configuration.
 *  A kind the product has never heard of still gets an icon rather than an empty cell. */
const KIND_ICONS: Record<string, (typeof KINDS)[number]['icon']> = Object.fromEntries(
  KINDS.map(({ value, icon }) => [value, icon]),
) as Record<string, (typeof KINDS)[number]['icon']>;

interface FormState {
  kind: string;
  titleAr: string;
  titleEn: string;
  startsAt: string;
  endsAt: string;
  location: string;
  capacity: string;
  cost: string;
  unitId: string;
}

const EMPTY: FormState = {
  kind: '',
  titleAr: '',
  titleEn: '',
  startsAt: '',
  endsAt: '',
  location: '',
  capacity: '',
  cost: '',
  unitId: '',
};

type Errors = Record<string, string>;

/** Each step checks only its own fields, so a person is never blocked by a step they have not reached. */
function validateStep(step: number, form: FormState): Errors {
  const errors: Errors = {};
  if (step === 0 && !form.kind) errors.kind = 'activities.form.errors.kindRequired';
  if (step === 1 && form.titleAr.trim().length < 3) errors.titleAr = 'activities.form.errors.titleRequired';
  if (step === 2) {
    if (!form.startsAt) errors.startsAt = 'activities.form.errors.startRequired';
    else if (form.endsAt && new Date(form.endsAt).getTime() < new Date(form.startsAt).getTime()) {
      errors.endsAt = 'activities.form.errors.endBeforeStart';
    }
  }
  if (step === 4) {
    if (form.capacity.trim() !== '') {
      const capacity = Number(form.capacity);
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500) {
        errors.capacity = 'activities.form.errors.capacityRange';
      }
    }
    if (form.cost.trim() !== '') {
      const cost = Number(form.cost);
      if (!Number.isFinite(cost) || cost < 0) errors.cost = 'activities.form.errors.costInvalid';
    }
  }
  return errors;
}

const STEP_CHECKS = [0, 1, 2, 4];

function validateAll(form: FormState): Errors {
  return STEP_CHECKS.reduce<Errors>((all, step) => ({ ...all, ...validateStep(step, form) }), {});
}

function toInput(form: FormState): ActivityDraftInput {
  return {
    kind: form.kind,
    titleAr: form.titleAr.trim(),
    titleEn: form.titleEn.trim(),
    startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : '',
    endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : '',
    location: form.location.trim(),
    capacity: form.capacity.trim() === '' ? null : Number(form.capacity),
    costMinor: form.cost.trim() === '' ? 0 : Math.round(Number(form.cost) * 100),
    unitId: form.unitId || null,
  };
}

function Field({
  label,
  hint,
  error,
  id,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div className="as-field af-field">
      <label className="as-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="as-error-text" id={`${id}-error`}>
          {error}
        </p>
      ) : hint ? (
        <p className="as-hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function ActivityForm() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const writer = getActivityWriter();
  const arabic = i18n.language !== 'en';
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string; detail?: string } | null>(null);
  // The list of kinds is configuration, not code. The constant below is the fallback, and the screen says
  // which of the two it is looking at: a person choosing a type should know whether they are seeing the
  // organisation's list or the one that ships with the product.
  const [kindItems, setKindItems] = useState<ConfigItem[]>(FALLBACK_ACTIVITY_TYPES);
  const [kindSource, setKindSource] = useState<ConfigSource>('not_configured');

  useEffect(() => {
    let alive = true;
    void getConfigRepository()
      .activityTypes()
      .then((read) => {
        if (!alive) return;
        setKindItems(read.items);
        setKindSource(read.source);
      });
    return () => {
      alive = false;
    };
  }, []);
  const [created, setCreated] = useState<{ id: string; status: ActivityStatus } | null>(null);

  const visibleKinds = useMemo(() => withStoredKind(kindItems, form.kind), [kindItems, form.kind]);

  useEffect(() => {
    let alive = true;
    void writer.units().then((options) => {
      if (alive) setUnits(options);
    });
    return () => {
      alive = false;
    };
  }, [writer]);

  const update = (patch: Partial<FormState>) => {
    setForm((current) => ({ ...current, ...patch }));
    setDirty(true);
    setNotice(null);
  };

  /** The three fields the server insists on before it will write a draft row. */
  const draftReady = form.kind !== '' && form.titleAr.trim().length >= 3 && form.startsAt !== '';

  const costMinor = form.cost.trim() === '' ? 0 : Math.round(Number(form.cost) * 100);
  const capacity = form.capacity.trim() === '' ? null : Number(form.capacity);
  const projected = useMemo(() => {
    if (!capacity || !Number.isFinite(capacity) || costMinor <= 0) return null;
    return capacity * costMinor;
  }, [capacity, costMinor]);

  async function persist(): Promise<string | null> {
    if (!draftReady) {
      setNotice({ kind: 'error', text: t('activities.form.errors.draftNeeds') });
      return null;
    }
    setSaving(true);
    const result = await writer.save(null, toInput(form), savedId);
    setSaving(false);
    if (!result.ok) {
      setNotice({
        kind: 'error',
        text: t(result.messageKey),
        ...(result.detail ? { detail: result.detail } : {}),
      });
      return null;
    }
    setSavedId(result.activityId);
    setSavedAt(new Date());
    setDirty(false);
    setNotice({ kind: 'ok', text: t('activities.form.draft.saved') });
    return result.activityId;
  }

  async function goNext() {
    const stepErrors = validateStep(step, form);
    if (Object.keys(stepErrors).length > 0) {
      setErrors((current) => ({ ...current, ...stepErrors }));
      return;
    }
    // Once a draft exists, moving on saves it: the person can stop at any step and come back.
    if (savedId && dirty) await persist();
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  }

  function goBack() {
    setStep((current) => Math.max(current - 1, 0));
  }

  async function create() {
    const allErrors = validateAll(form);
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      const firstStep = STEP_CHECKS.find((index) => Object.keys(validateStep(index, form)).length > 0);
      setStep(firstStep ?? 0);
      setNotice({ kind: 'error', text: t('activities.form.errors.incomplete') });
      return;
    }
    const id = savedId && !dirty ? savedId : await persist();
    if (!id) return;
    setCreated({ id, status: 'draft' });
  }

  const stepKey = STEPS[step];
  const stepTitle = t(`activities.form.steps.${stepKey}.title`);
  const stepHint = t(`activities.form.steps.${stepKey}.hint`);
  const progressLabel = t('activities.form.progress', {
    current: formatNumber(step + 1),
    total: formatNumber(STEPS.length),
  });

  if (created) {
    return (
      <div className="af af--done">
        <div className="af-done">
          <div className="af-done__arch" aria-hidden="true">
            <Check size={26} strokeWidth={2.4} />
          </div>
          <h1 className="af-done__title">{t('activities.form.done.title')}</h1>
          <p className="af-done__body">{t('activities.form.done.body')}</p>
          <dl className="af-done__facts">
            <div>
              <dt>{t('activities.form.done.reference')}</dt>
              <dd className="as-num">{created.id.slice(0, 8)}</dd>
            </div>
            <div>
              <dt>{t('activities.form.done.status')}</dt>
              <dd>
                <span className={`atv-status atv-status--${created.status}`}>{t(`activities.status.${created.status}`)}</span>
              </dd>
            </div>
          </dl>
          <p className="af-done__next">{t('activities.form.done.next')}</p>
          <div className="af-done__actions">
            <button type="button" className="as-btn as-btn--primary" onClick={() => navigate('/admin/activities')}>
              {t('activities.form.actions.toList')}
            </button>
            <button type="button" className="as-btn as-btn--ghost" onClick={() => setCreated(null)}>
              {t('activities.form.actions.keepEditing')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="af">
      <header className="af-head">
        <p className="af-eyebrow">{t('activities.form.eyebrow')}</p>
        <h1 className="af-title">
          <span className="af-title__gold">{t('activities.form.title')}</span>
          <span className="af-title__sub">{t('activities.form.subtitle')}</span>
        </h1>
      </header>

      {/* On a narrow screen the rail is a progress bar: six segments, the current one in teal. */}
      <div className="af-progress" aria-hidden="true">
        {STEPS.map((item, index) => (
          <span key={item} className={`af-progress__seg${index < step ? ' is-done' : ''}${index === step ? ' is-now' : ''}`} />
        ))}
      </div>
      <p className="af-progress__label">{progressLabel}</p>

      <div className="af-body">
        <ol className="af-rail">
          {STEPS.map((item, index) => {
            const state = index === step ? 'now' : index < step ? 'done' : 'next';
            return (
              <li key={item} className={`af-rail__item is-${state}`}>
                <button
                  type="button"
                  onClick={() => {
                    if (index <= step || Object.keys(validateStep(step, form)).length === 0) {
                      if (savedId && dirty && index !== step) void persist();
                      setStep(index);
                    }
                  }}
                  aria-current={index === step ? 'step' : undefined}
                >
                  <span className="af-rail__arch">
                    {state === 'done' ? <Check size={15} strokeWidth={2.6} aria-hidden="true" /> : formatNumber(index + 1)}
                  </span>
                  <span className="af-rail__text">{t(`activities.form.steps.${item}.title`)}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <section className="af-panel" aria-labelledby="af-step-title">
          <div className="af-panel__head">
            <div className="af-panel__headrow">
              <p className="af-step-n">{progressLabel}</p>
              <div className={`af-save${saving ? ' is-saving' : dirty ? ' is-dirty' : savedId ? ' is-saved' : ''}`}>
                {saving ? (
                  <>
                    <Loader2 size={13} className="af-spin" aria-hidden="true" />
                    {t('activities.form.draft.saving')}
                  </>
                ) : savedId && !dirty ? (
                  <>
                    <Check size={13} aria-hidden="true" />
                    {t('activities.form.draft.savedAt', { time: savedAt ? formatTime(savedAt) : '' })}
                  </>
                ) : dirty ? (
                  t('activities.form.draft.dirty')
                ) : (
                  t('activities.form.draft.none')
                )}
              </div>
            </div>
            <h2 className="af-step-title" id="af-step-title">
              {stepTitle}
            </h2>
            <p className="af-step-hint">{stepHint}</p>
          </div>

          <div className="af-panel__body">
            {stepKey === 'kind' ? (
              <>
                {kindSource !== 'published' && (
                  <p className={`af-source af-source--${kindSource}`} role="status">
                    {t(`activities.form.kindSource.${kindSource}`)}
                  </p>
                )}
                <div className="af-kinds" role="radiogroup" aria-label={t('activities.form.fields.kind')}>
                  {visibleKinds.map(({ code: value, labelAr, labelEn }) => {
                    const Icon = KIND_ICONS[value] ?? Sparkles;
                    const active = form.kind === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`af-kind${active ? ' is-active' : ''}`}
                        onClick={() => update({ kind: value })}
                      >
                        <span className="af-kind__icon" aria-hidden="true">
                          <Icon size={18} />
                        </span>
                        <span className="af-kind__name">
                          {(arabic ? labelAr : labelEn || labelAr) || t(`activities.form.kinds.${value}`, { defaultValue: value })}
                        </span>
                        <span className="af-kind__hint">{t(`activities.form.kindHints.${value}`, { defaultValue: '' })}</span>
                      </button>
                    );
                  })}
                </div>
                {errors.kind ? <p className="as-error-text">{t(errors.kind)}</p> : null}

                <Field label={t('activities.form.fields.unit')} hint={t('activities.form.fields.unitHint')} id="af-unit">
                  <select
                    id="af-unit"
                    className="as-select"
                    value={form.unitId}
                    onChange={(event) => update({ unitId: event.target.value })}
                  >
                    <option value="">{t('activities.form.fields.unitNone')}</option>
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.nameAr}
                      </option>
                    ))}
                  </select>
                </Field>
                {units.length === 0 ? <p className="as-hint">{t('activities.form.fields.unitEmpty')}</p> : null}
              </>
            ) : null}

            {stepKey === 'title' ? (
              <>
                <Field
                  label={t('activities.form.fields.titleAr')}
                  hint={t('activities.form.fields.titleArHint')}
                  error={errors.titleAr ? t(errors.titleAr) : undefined}
                  id="af-title-ar"
                >
                  <input
                    id="af-title-ar"
                    className="as-input"
                    value={form.titleAr}
                    maxLength={80}
                    aria-invalid={errors.titleAr ? true : undefined}
                    onChange={(event) => update({ titleAr: event.target.value })}
                    placeholder={t('activities.form.fields.titleArPlaceholder')}
                  />
                </Field>
                <Field label={t('activities.form.fields.titleEn')} hint={t('activities.form.fields.titleEnHint')} id="af-title-en">
                  <input
                    id="af-title-en"
                    className="as-input"
                    dir="ltr"
                    value={form.titleEn}
                    maxLength={80}
                    onChange={(event) => update({ titleEn: event.target.value })}
                  />
                </Field>
                {form.titleAr.trim() ? (
                  <div className="af-preview">
                    <span className="af-preview__label">{t('activities.form.fields.titlePreview')}</span>
                    <span className="af-preview__value">{form.titleAr.trim()}</span>
                  </div>
                ) : null}
              </>
            ) : null}

            {stepKey === 'when' ? (
              <>
                <Field
                  label={t('activities.form.fields.startsAt')}
                  error={errors.startsAt ? t(errors.startsAt) : undefined}
                  id="af-start"
                >
                  <input
                    id="af-start"
                    type="datetime-local"
                    className="as-input af-input--date"
                    value={form.startsAt}
                    aria-invalid={errors.startsAt ? true : undefined}
                    onChange={(event) => update({ startsAt: event.target.value })}
                  />
                </Field>
                {form.startsAt ? (
                  <p className="af-confirm">{formatDateTime(new Date(form.startsAt).toISOString(), arabic ? 'ar' : 'en')}</p>
                ) : null}
                <Field
                  label={t('activities.form.fields.endsAt')}
                  hint={t('activities.form.fields.endsAtHint')}
                  error={errors.endsAt ? t(errors.endsAt) : undefined}
                  id="af-end"
                >
                  <input
                    id="af-end"
                    type="datetime-local"
                    className="as-input af-input--date"
                    value={form.endsAt}
                    aria-invalid={errors.endsAt ? true : undefined}
                    onChange={(event) => update({ endsAt: event.target.value })}
                  />
                </Field>
                {form.endsAt ? (
                  <p className="af-confirm">{formatDateTime(new Date(form.endsAt).toISOString(), arabic ? 'ar' : 'en')}</p>
                ) : null}
                <p className="as-hint">{t('activities.form.fields.timezoneHint')}</p>
              </>
            ) : null}

            {stepKey === 'where' ? (
              <>
                <Field
                  label={t('activities.form.fields.location')}
                  hint={t('activities.form.fields.locationHint')}
                  id="af-location"
                >
                  <input
                    id="af-location"
                    className="as-input"
                    value={form.location}
                    maxLength={120}
                    onChange={(event) => update({ location: event.target.value })}
                    placeholder={t('activities.form.fields.locationPlaceholder')}
                  />
                </Field>
                <p className="af-note">{t('activities.form.fields.locationNote')}</p>
              </>
            ) : null}

            {stepKey === 'capacity' ? (
              <>
                <div className="af-pair">
                <Field
                  label={t('activities.form.fields.capacity')}
                  hint={t('activities.form.fields.capacityHint')}
                  error={errors.capacity ? t(errors.capacity) : undefined}
                  id="af-capacity"
                >
                  <input
                    id="af-capacity"
                    className="as-input af-input--num"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={500}
                    value={form.capacity}
                    aria-invalid={errors.capacity ? true : undefined}
                    onChange={(event) => update({ capacity: event.target.value })}
                  />
                </Field>
                <Field
                  label={t('activities.form.fields.cost')}
                  hint={t('activities.form.fields.costHint')}
                  error={errors.cost ? t(errors.cost) : undefined}
                  id="af-cost"
                >
                  <input
                    id="af-cost"
                    className="as-input af-input--num"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={form.cost}
                    aria-invalid={errors.cost ? true : undefined}
                    onChange={(event) => update({ cost: event.target.value })}
                  />
                </Field>
                </div>
                {costMinor > 0 ? (
                  <div className="af-preview">
                    <span className="af-preview__label">{t('activities.form.fields.costReadback')}</span>
                    <span className="af-preview__value as-num">{formatMoneyMinor(costMinor)}</span>
                  </div>
                ) : null}
                {projected !== null ? (
                  <p className="af-note">
                    {t('activities.form.fields.projected', { total: formatMoneyMinor(projected) })}
                  </p>
                ) : null}
              </>
            ) : null}

            {stepKey === 'review' ? (
              <>
                <p className="af-note">{t('activities.form.review.intro')}</p>
                <dl className="af-review">
                  {[
                    { step: 0, label: t('activities.form.fields.kind'), value: form.kind ? t(`activities.form.kinds.${form.kind}`) : t('activities.form.review.empty') },
                    { step: 0, label: t('activities.form.fields.unit'), value: units.find((unit) => unit.id === form.unitId)?.nameAr ?? t('activities.form.fields.unitNone') },
                    { step: 1, label: t('activities.form.fields.titleAr'), value: form.titleAr.trim() || t('activities.form.review.empty') },
                    { step: 1, label: t('activities.form.fields.titleEn'), value: form.titleEn.trim() || t('activities.form.review.empty') },
                    { step: 2, label: t('activities.form.fields.startsAt'), value: form.startsAt ? formatDateTime(new Date(form.startsAt).toISOString(), arabic ? 'ar' : 'en') : t('activities.form.review.empty') },
                    { step: 2, label: t('activities.form.fields.endsAt'), value: form.endsAt ? formatDateTime(new Date(form.endsAt).toISOString(), arabic ? 'ar' : 'en') : t('activities.form.review.empty') },
                    { step: 3, label: t('activities.form.fields.location'), value: form.location.trim() || t('activities.form.review.empty') },
                    { step: 4, label: t('activities.form.fields.capacity'), value: capacity ? formatNumber(capacity) : t('activities.form.review.unlimited') },
                    { step: 4, label: t('activities.form.fields.cost'), value: costMinor > 0 ? formatMoneyMinor(costMinor) : t('activities.form.review.free') },
                  ].map((row, index) => (
                    <div className="af-review__row" key={`${row.label}-${index}`}>
                      <dt>{row.label}</dt>
                      <dd>{row.value}</dd>
                      <button type="button" className="af-review__edit" onClick={() => setStep(row.step)}>
                        {t('activities.form.actions.edit')}
                      </button>
                    </div>
                  ))}
                </dl>
                <ActivityFieldsSection activityId={savedId} />
                <p className="af-note af-note--strong">{t('activities.form.review.afterCreate')}</p>
              </>
            ) : null}

            {notice ? (
              <div className={`af-notice af-notice--${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
                <span>{notice.text}</span>
                {notice.detail ? <span className="af-notice__detail">{notice.detail}</span> : null}
              </div>
            ) : null}
          </div>

          <footer className="af-panel__foot">
            <button type="button" className="as-btn as-btn--ghost" onClick={goBack} disabled={step === 0}>
              <ChevronRight size={16} aria-hidden="true" />
              {t('activities.form.actions.back')}
            </button>

            <div className="af-foot__end">
              <button
                type="button"
                className="as-btn"
                onClick={() => void persist()}
                disabled={saving || !draftReady}
                title={draftReady ? undefined : t('activities.form.errors.draftNeeds')}
              >
                {t('activities.form.actions.saveDraft')}
              </button>
              {step < STEPS.length - 1 ? (
                <button type="button" className="as-btn as-btn--primary" onClick={() => void goNext()}>
                  {t('activities.form.actions.next')}
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
              ) : (
                <button type="button" className="as-btn as-btn--primary" onClick={() => void create()} disabled={saving}>
                  {t('activities.form.actions.create')}
                </button>
              )}
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}
