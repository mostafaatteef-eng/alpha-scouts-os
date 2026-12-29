import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Plus, Save, Trash2 } from 'lucide-react';
import {
  FIELD_KEYS,
  getCertificateRepository,
  type CertificateTemplate,
  type FieldAlign,
  type FieldKey,
  type Problem,
  type SheetData,
  type TemplateField,
} from '../../core/certificates';
import { CertificateSheet } from './CertificateSheet';
import './certificate-templates.css';

/**
 * The designs: the paper, the frame, and where every line sits.
 *
 * The editor is a form beside the paper itself — the same `CertificateSheet` the printer draws — so a change is seen
 * where it will be printed rather than in a list of numbers. Positions are percentages of the page; the paper is A4 and
 * is not re-flowed, so what is on screen is what comes out.
 *
 * A design that has been printed cannot be deleted, and nothing here deletes one: retiring a design is a switch, and a
 * certificate already printed keeps naming the design it was printed on.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; designs: CertificateTemplate[] };

const BLANK: CertificateTemplate = {
  id: '',
  code: '',
  nameAr: '',
  nameEn: null,
  orientation: 'landscape',
  borderStyle: 'double',
  borderColor: '#0f5c53',
  backgroundColor: '#ffffff',
  accentColor: '#b8860b',
  backgroundPath: null,
  seal: true,
  logo: true,
  isActive: true,
  fields: [],
};

const SAMPLE: SheetData = {
  snapshot: {
    memberName: 'أحمد محمود عبد الرحمن',
    scoutCode: 'AS-0042',
    stageNameAr: 'الكشافة',
    unitNameAr: 'فرقة النور',
    rankNameAr: 'كشاف ثانٍ',
    badgeNameAr: null,
    activityTitleAr: 'معسكر الشتاء التدريبي',
    orgNameAr: 'مجموعات ألفا الكشافة والإرشادية',
    templateNameAr: 'شهادة المجموعة',
    subjectAr: 'شهادة إتمام معسكر الشتاء',
    issuedOn: '2027-02-14',
  },
  serial: 'ASOS-2027-000042',
  verificationCode: 'K7M2PQ9XRT',
  state: 'issued',
};

const FIELD_LABEL_KEY = (key: FieldKey) => `certificates.fieldLabel.${key}`;

export function CertificateTemplates() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getCertificateRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [draft, setDraft] = useState<CertificateTemplate | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'certificates.states.notConfigured' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.templates(), () => setLoad({ kind: 'failed', messageKey: 'certificates.states.unknown' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', designs: result.data });
    setDraft((current) => {
      if (result.data.length === 0) return null;
      const keep = current?.id ? result.data.find((design) => design.id === current.id) : undefined;
      return keep ?? result.data[0];
    });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  // The design's paper is a private object: the screen signs a short-lived link for the preview, and for the print run.
  useEffect(() => {
    let alive = true;
    if (!draft?.backgroundPath) {
      setPreviewUrl(null);
      return () => { alive = false; };
    }
    void repo.backgroundUrl(draft.backgroundPath).then((url) => {
      if (alive) setPreviewUrl(url);
    });
    return () => { alive = false; };
  }, [draft?.backgroundPath, repo]);

  const designs = load.kind === 'ready' ? load.designs : [];
  const sentence = (given: Problem) => t(`certificates.problem.${given.code}`, given.params);

  const startNew = async () => {
    const defaults = await repo.defaultFields();
    setProblem(null);
    setNotice(null);
    setDraft({
      ...BLANK,
      code: `design-${designs.length + 1}`,
      nameAr: t('certificates.templates.newName', { n: designs.length + 1 }),
      fields: defaults.ok ? defaults.data : [],
    });
  };

  const setField = (index: number, patch: Partial<TemplateField>) => {
    if (!draft) return;
    const fields = draft.fields.map((field, position) => (position === index ? { ...field, ...patch } : field));
    setDraft({ ...draft, fields });
  };

  const addCustom = () => {
    if (!draft) return;
    const nextOrder = draft.fields.reduce((max, field) => Math.max(max, field.sortOrder), 0) + 1;
    setDraft({
      ...draft,
      fields: [...draft.fields, {
        fieldKey: 'custom', labelAr: '', labelEn: null, xPct: 20, yPct: 50, widthPct: 60,
        fontSize: 14, fontWeight: 400, align: 'center', color: '#12211f', sortOrder: nextOrder,
      }],
    });
  };

  const removeField = (index: number) => {
    if (!draft) return;
    setDraft({ ...draft, fields: draft.fields.filter((_, position) => position !== index) });
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const payload = {
      id: draft.id === '' ? null : draft.id,
      code: draft.code,
      name_ar: draft.nameAr,
      name_en: draft.nameEn ?? '',
      orientation: draft.orientation,
      border_style: draft.borderStyle,
      border_color: draft.borderColor,
      background_color: draft.backgroundColor,
      accent_color: draft.accentColor,
      background_path: draft.backgroundPath ?? '',
      seal: draft.seal,
      logo: draft.logo,
      is_active: draft.isActive,
      fields: draft.fields.map((field) => ({
        field_key: field.fieldKey,
        label_ar: field.labelAr ?? '',
        label_en: field.labelEn ?? '',
        x_pct: field.xPct,
        y_pct: field.yPct,
        width_pct: field.widthPct,
        font_size: field.fontSize,
        font_weight: field.fontWeight,
        align: field.align,
        color: field.color,
        sort_order: field.sortOrder,
      })),
    };
    const result = await repo.saveTemplate(payload);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setNotice(t('certificates.notices.designSaved'));
    await read();
  };

  const upload = async (file: File | null) => {
    if (!file || !draft) return;
    setBusy(true);
    setProblem(null);
    const result = await repo.uploadBackground(file);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setDraft({ ...draft, backgroundPath: result.data.path });
    setNotice(t('certificates.notices.backgroundReady'));
  };

  const previewSheet = useMemo<SheetData>(() => ({
    ...SAMPLE,
    snapshot: {
      ...SAMPLE.snapshot,
      subjectAr: draft?.nameAr ? SAMPLE.snapshot.subjectAr : SAMPLE.snapshot.subjectAr,
    },
  }), [draft?.nameAr]);

  return (
    <div className="ct-page">
      <header className="ct-head">
        <p className="ct-eyebrow">{t('certificates.eyebrow')}</p>
        <h1 className="ct-title">{t('certificates.templates.title')}</h1>
        <p className="ct-sub">{t('certificates.templates.sub')}</p>
      </header>

      {problem && <p className="ct-problem" role="alert">{sentence(problem)}</p>}
      {notice && <p className="ct-notice" role="status">{notice}</p>}

      {load.kind === 'loading' && <p className="ct-state" role="status">{t('certificates.states.loading')}</p>}

      {load.kind === 'failed' && (
        <div className="ct-state ct-state--card" role="alert">
          <h2>{t('certificates.templates.unavailable')}</h2>
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn" onClick={() => void read()}>{t('certificates.actions.retry')}</button>
        </div>
      )}

      {load.kind === 'ready' && (
        <div className="ct-layout">
          <aside className="ct-side" aria-label={t('certificates.templates.listLabel')}>
            <div className="ct-side__head">
              <h2>{t('certificates.templates.listLabel')}</h2>
              <button type="button" className="as-btn as-btn--sm" onClick={() => void startNew()}>
                <Plus size={15} aria-hidden="true" />
                {t('certificates.templates.new')}
              </button>
            </div>
            {designs.length === 0 && !draft && (
              <p className="ct-hint">{t('certificates.templates.empty')}</p>
            )}
            <ul className="ct-designs">
              {designs.map((design) => (
                <li key={design.id}>
                  <button
                    type="button"
                    className="ct-design"
                    aria-current={draft?.id === design.id ? 'true' : undefined}
                    onClick={() => { setDraft(design); setProblem(null); setNotice(null); }}
                  >
                    <span className="ct-design__name">{design.nameAr}</span>
                    <span className="ct-design__meta">
                      {t(`certificates.orientation.${design.orientation}`)} · {t('certificates.templates.fieldCount', { count: design.fields.length })}
                      {!design.isActive && ` · ${t('certificates.templates.retired')}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <div className="ct-main">
            {!draft && (
              <div className="ct-state ct-state--card">
                <h2>{t('certificates.templates.empty')}</h2>
                <p>{t('certificates.templates.emptyHint')}</p>
                <button type="button" className="as-btn as-btn--primary" onClick={() => void startNew()}>
                  {t('certificates.templates.new')}
                </button>
              </div>
            )}

            {draft && (
              <>
                <section className="ct-card">
                  <h2 className="ct-card__title">{t('certificates.templates.identity')}</h2>
                  <div className="ct-grid">
                    <label className="ct-field">
                      <span>{t('certificates.templates.name')}</span>
                      <input className="ct-input" value={draft.nameAr}
                        onChange={(event) => setDraft({ ...draft, nameAr: event.target.value })} />
                    </label>
                    <label className="ct-field">
                      <span>{t('certificates.templates.code')}</span>
                      <input className="ct-input" dir="ltr" value={draft.code}
                        onChange={(event) => setDraft({ ...draft, code: event.target.value })} />
                    </label>
                    <label className="ct-field">
                      <span>{t('certificates.templates.orientation')}</span>
                      <select className="ct-input" value={draft.orientation}
                        onChange={(event) => setDraft({ ...draft, orientation: event.target.value === 'portrait' ? 'portrait' : 'landscape' })}>
                        <option value="landscape">{t('certificates.orientation.landscape')}</option>
                        <option value="portrait">{t('certificates.orientation.portrait')}</option>
                      </select>
                    </label>
                    <label className="ct-field">
                      <span>{t('certificates.templates.border')}</span>
                      <select className="ct-input" value={draft.borderStyle}
                        onChange={(event) => setDraft({ ...draft, borderStyle: event.target.value as CertificateTemplate['borderStyle'] })}>
                        {(['none', 'single', 'double', 'ornament'] as const).map((style) => (
                          <option key={style} value={style}>{t(`certificates.border.${style}`)}</option>
                        ))}
                      </select>
                    </label>
                    <label className="ct-field">
                      <span>{t('certificates.templates.borderColor')}</span>
                      <input className="ct-input ct-input--color" type="color" value={draft.borderColor}
                        onChange={(event) => setDraft({ ...draft, borderColor: event.target.value })} />
                    </label>
                    <label className="ct-field">
                      <span>{t('certificates.templates.backgroundColor')}</span>
                      <input className="ct-input ct-input--color" type="color" value={draft.backgroundColor}
                        onChange={(event) => setDraft({ ...draft, backgroundColor: event.target.value })} />
                    </label>
                    <label className="ct-field">
                      <span>{t('certificates.templates.accentColor')}</span>
                      <input className="ct-input ct-input--color" type="color" value={draft.accentColor}
                        onChange={(event) => setDraft({ ...draft, accentColor: event.target.value })} />
                    </label>
                    <label className="ct-check">
                      <input type="checkbox" checked={draft.logo}
                        onChange={(event) => setDraft({ ...draft, logo: event.target.checked })} />
                      <span>{t('certificates.templates.showLogo')}</span>
                    </label>
                    <label className="ct-check">
                      <input type="checkbox" checked={draft.seal}
                        onChange={(event) => setDraft({ ...draft, seal: event.target.checked })} />
                      <span>{t('certificates.templates.showSeal')}</span>
                    </label>
                    <label className="ct-check">
                      <input type="checkbox" checked={draft.isActive}
                        onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} />
                      <span>{t('certificates.templates.active')}</span>
                    </label>
                  </div>
                  <div className="ct-bg">
                    <label className="ct-field ct-field--wide">
                      <span>{t('certificates.templates.background')}</span>
                      <input className="ct-input" type="file" accept="image/png,image/jpeg,image/webp"
                        onChange={(event) => void upload(event.target.files?.[0] ?? null)} />
                    </label>
                    {draft.backgroundPath && (
                      <button type="button" className="as-btn as-btn--sm"
                        onClick={() => setDraft({ ...draft, backgroundPath: null })}>
                        {t('certificates.templates.removeBackground')}
                      </button>
                    )}
                  </div>
                  <p className="ct-hint">{t('certificates.templates.backgroundHint')}</p>
                </section>

                <section className="ct-card">
                  <div className="ct-card__head">
                    <h2 className="ct-card__title">{t('certificates.templates.fields')}</h2>
                    <button type="button" className="as-btn as-btn--sm" onClick={addCustom}>
                      <Plus size={15} aria-hidden="true" />
                      {t('certificates.templates.addCustom')}
                    </button>
                  </div>
                  <p className="ct-hint">{t('certificates.templates.fieldsHint')}</p>
                  <ul className="ct-fields">
                    {draft.fields.map((field, index) => (
                      <li key={`${field.fieldKey}-${index}`} className="ct-field-row">
                        <span className="ct-field-row__name">{t(FIELD_LABEL_KEY(field.fieldKey))}</span>
                        <label className="ct-mini">
                          <span>{t('certificates.templates.x')}</span>
                          <input className="ct-input ct-input--num" type="number" min={0} max={100} step={1}
                            value={field.xPct} onChange={(event) => setField(index, { xPct: Number(event.target.value) })} />
                        </label>
                        <label className="ct-mini">
                          <span>{t('certificates.templates.y')}</span>
                          <input className="ct-input ct-input--num" type="number" min={0} max={100} step={1}
                            value={field.yPct} onChange={(event) => setField(index, { yPct: Number(event.target.value) })} />
                        </label>
                        <label className="ct-mini">
                          <span>{t('certificates.templates.width')}</span>
                          <input className="ct-input ct-input--num" type="number" min={5} max={100} step={1}
                            value={field.widthPct} onChange={(event) => setField(index, { widthPct: Number(event.target.value) })} />
                        </label>
                        <label className="ct-mini">
                          <span>{t('certificates.templates.size')}</span>
                          <input className="ct-input ct-input--num" type="number" min={6} max={96} step={1}
                            value={field.fontSize} onChange={(event) => setField(index, { fontSize: Number(event.target.value) })} />
                        </label>
                        <label className="ct-mini">
                          <span>{t('certificates.templates.align')}</span>
                          <select className="ct-input" value={field.align}
                            onChange={(event) => setField(index, { align: event.target.value as FieldAlign })}>
                            <option value="start">{t('certificates.align.start')}</option>
                            <option value="center">{t('certificates.align.center')}</option>
                            <option value="end">{t('certificates.align.end')}</option>
                          </select>
                        </label>
                        <label className="ct-mini">
                          <span>{t('certificates.templates.color')}</span>
                          <input className="ct-input ct-input--color" type="color" value={field.color}
                            onChange={(event) => setField(index, { color: event.target.value })} />
                        </label>
                        {['header', 'footer', 'signature', 'custom'].includes(field.fieldKey) && (
                          <label className="ct-mini ct-mini--wide">
                            <span>{t('certificates.templates.text')}</span>
                            <input className="ct-input" value={field.labelAr ?? ''}
                              onChange={(event) => setField(index, { labelAr: event.target.value })} />
                          </label>
                        )}
                        {field.fieldKey === 'custom' && (
                          <button type="button" className="ct-remove" onClick={() => removeField(index)}
                            aria-label={t('certificates.templates.removeField')}>
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="ct-actions">
                    <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void save()}>
                      <Save size={16} aria-hidden="true" />
                      {busy ? t('certificates.templates.saving') : t('certificates.templates.save')}
                    </button>
                  </div>
                </section>

                <section className="ct-card ct-card--preview">
                  <h2 className="ct-card__title">{t('certificates.templates.preview')}</h2>
                  <p className="ct-hint">{t('certificates.templates.previewHint')}</p>
                  <CertificateSheet template={draft} sheet={previewSheet} backgroundUrl={previewUrl} />
                  <p className="ct-hint">{arabic ? t('certificates.templates.previewLang') : t('certificates.templates.previewLang')}</p>
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
