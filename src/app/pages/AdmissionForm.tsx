import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Save } from 'lucide-react';
import { DateField } from '../components/DateField';
import { getAdmissionRepository, type AdmissionInput, type Choice } from '../../core/admission';
import './admission.css';

/**
 * M03 — the counter form.
 *
 * What the office types while the family is standing there: the applicant, the guardian, and where the applicant was
 * asked to go. Papers are added afterwards on the application's own screen, because a parent often leaves to fetch
 * them — and an application with no papers is still an application the office must not lose.
 *
 * Nothing here is optional that the server requires: the Arabic name, the guardian's name, relation and phone, the
 * birth date and the gender are all required by `app.record_admission`, and the form refuses before it asks.
 */
const EMPTY: AdmissionInput = {
  firstNameAr: '', fatherNameAr: '', grandfatherNameAr: '', lastNameAr: '',
  firstNameEn: '', lastNameEn: '', gender: 'male', birthDate: '', school: '',
  stageId: '', unitId: '', guardianName: '', guardianRelation: '', guardianPhone: '',
  guardianEmail: '', notes: '',
};

export function AdmissionForm({ confirm = false, base = '/admin' }: { confirm?: boolean; base?: string } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const repo = getAdmissionRepository();
  const [form, setForm] = useState<AdmissionInput>(EMPTY);
  const [stages, setStages] = useState<Choice[]>([]);
  const [units, setUnits] = useState<Choice[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  // A leader submits and stops there: the queue is the approver's screen, and sending him to an application's page
  // would be sending him to a refusal. He gets the reference his office can quote, and nothing else.
  const [submitted, setSubmitted] = useState<{ applicationId: string; reference: string } | null>(null);
  // The stage and unit lists come from the database. When that read fails the two dropdowns are simply empty, and an
  // empty dropdown that silently refuses the form is the kind of failure a person reads as "the product is broken".
  const [structure, setStructure] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    void repo.structure().then((result) => {
      if (result.ok) {
        setStages(result.data.stages);
        setUnits(result.data.units);
        setStructure('ready');
        return;
      }
      setStructure('failed');
    });
  }, [repo]);

  const set = <K extends keyof AdmissionInput>(key: K, value: AdmissionInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const ready = form.firstNameAr.trim() !== '' && form.fatherNameAr.trim() !== '' && form.lastNameAr.trim() !== ''
    && form.birthDate !== '' && form.guardianName.trim() !== '' && form.guardianRelation.trim() !== ''
    && form.guardianPhone.trim() !== '';

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true); setNotice('');
    const result = await repo.record(form);
    setBusy(false);
    if (!result.ok) { setNotice(t(result.messageKey)); return; }
    if (confirm) { setSubmitted(result.data); return; }
    navigate(`/admin/admissions/${result.data.applicationId}`);
  };

  return (
    <div className="ad-page">
      <header className="ad-head">
        <div>
          <p className="ad-eyebrow">{t('admission.form.eyebrow')}</p>
          <h1 className="ad-title">{t('admission.form.title')}</h1>
          <p className="ad-sub">{t('admission.form.subtitle')}</p>
        </div>
        <Link className="as-btn" to={confirm ? `${base}/members` : '/admin/admissions'}>
          <ArrowRight size={15} />{t(confirm ? 'admission.form.backToMembers' : 'admission.form.back')}
        </Link>
      </header>

      {submitted && (
        <section className="ad-card" role="status">
          <h2>{t('admission.form.submittedTitle')}</h2>
          <p className="ad-hint">{t('admission.form.submittedBody', { reference: submitted.reference })}</p>
          <div className="ad-actions">
            <Link className="as-btn as-btn--primary" to={`${base}/members`}>{t('admission.form.backToMembers')}</Link>
            <button type="button" className="as-btn" onClick={() => { setSubmitted(null); setForm(EMPTY); }}>
              {t('admission.form.another')}
            </button>
          </div>
        </section>
      )}

      {!submitted && notice && <p className="ad-notice" role="status">{notice}</p>}
      {structure === 'loading' && <p className="ad-notice" aria-live="polite">{t('admission.form.structureLoading')}</p>}
      {structure === 'failed' && <p className="ad-notice" role="alert">{t('admission.form.structureFailed')}</p>}

      {!submitted && <>
      <section className="ad-card">
        <h2>{t('admission.form.applicant')}</h2>
        <div className="ad-grid">
          <label>{t('admission.fields.firstNameAr')}<input className="ad-input" value={form.firstNameAr} onChange={(e) => set('firstNameAr', e.target.value)} maxLength={60} required /></label>
          <label>{t('admission.fields.fatherNameAr')}<input className="ad-input" value={form.fatherNameAr} onChange={(e) => set('fatherNameAr', e.target.value)} maxLength={60} required /></label>
          <label>{t('admission.fields.grandfatherNameAr')}<input className="ad-input" value={form.grandfatherNameAr} onChange={(e) => set('grandfatherNameAr', e.target.value)} maxLength={60} /></label>
          <label>{t('admission.fields.lastNameAr')}<input className="ad-input" value={form.lastNameAr} onChange={(e) => set('lastNameAr', e.target.value)} maxLength={60} required /></label>
          <label>{t('admission.fields.firstNameEn')}<input className="ad-input" dir="ltr" value={form.firstNameEn} onChange={(e) => set('firstNameEn', e.target.value)} maxLength={60} /></label>
          <label>{t('admission.fields.lastNameEn')}<input className="ad-input" dir="ltr" value={form.lastNameEn} onChange={(e) => set('lastNameEn', e.target.value)} maxLength={60} /></label>
          <label>{t('admission.fields.gender')}
            <select className="ad-input" value={form.gender} onChange={(e) => set('gender', e.target.value as 'male' | 'female')}>
              <option value="male">{t('org.gender.male')}</option>
              <option value="female">{t('org.gender.female')}</option>
            </select>
          </label>
          <DateField mode="date" label={t('admission.fields.birthDate')} value={form.birthDate} onChange={(value) => set('birthDate', value)} required />
          <label>{t('admission.fields.school')}<input className="ad-input" value={form.school} onChange={(e) => set('school', e.target.value)} maxLength={120} /></label>
          <label>{t('admission.fields.stage')}
            <select className="ad-input" value={form.stageId} onChange={(e) => set('stageId', e.target.value)}>
              <option value="">{t('admission.form.notChosen')}</option>
              {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.nameAr}</option>)}
            </select>
          </label>
          <label>{t('admission.fields.unit')}
            <select className="ad-input" value={form.unitId} onChange={(e) => set('unitId', e.target.value)}>
              <option value="">{t('admission.form.notChosen')}</option>
              {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.nameAr}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="ad-card">
        <h2>{t('admission.form.guardian')}</h2>
        <div className="ad-grid">
          <label>{t('admission.fields.guardianName')}<input className="ad-input" value={form.guardianName} onChange={(e) => set('guardianName', e.target.value)} maxLength={120} required /></label>
          <label>{t('admission.fields.guardianRelation')}<input className="ad-input" value={form.guardianRelation} onChange={(e) => set('guardianRelation', e.target.value)} maxLength={60} required /></label>
          <label>{t('admission.fields.guardianPhone')}<input className="ad-input" dir="ltr" inputMode="tel" value={form.guardianPhone} onChange={(e) => set('guardianPhone', e.target.value)} maxLength={15} required /></label>
          <label>{t('admission.fields.guardianEmail')}<input className="ad-input" dir="ltr" type="email" value={form.guardianEmail} onChange={(e) => set('guardianEmail', e.target.value)} maxLength={120} /></label>
        </div>
      </section>

      <section className="ad-card">
        <h2>{t('admission.form.notes')}</h2>
        <label className="ad-wide">{t('admission.form.notesLabel')}<textarea className="ad-input" rows={3} maxLength={1000} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></label>
      </section>

      <div className="ad-actions">
        <button type="button" className="as-btn as-btn--primary" onClick={() => void submit()} disabled={!ready || busy || structure !== 'ready'}>
          <Save size={15} />{busy ? t('admission.form.saving') : t('admission.form.save')}
        </button>
        <span className="ad-hint">{t('admission.form.saveHint')}</span>
      </div>
      </>}
    </div>
  );
}
