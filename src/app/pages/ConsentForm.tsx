import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import {
  PROBLEM_FIELD,
  getConsentLinkRepository,
  type ConsentAnswer,
  type ConsentFormBody,
  type ConsentProblem,
  type FormSection,
} from '../../core/consents';
import { formatDate } from '../../core/format';
import { DateField } from '../components/DateField';
import './consent-form.css';

type Stage =
  | { kind: 'code' }
  | { kind: 'form'; body: ConsentFormBody }
  | { kind: 'done'; body: ConsentFormBody; status: string; version: number; recordedAt: string };

const EMPTY: ConsentAnswer = {
  full_name: '',
  scout_code: '',
  guardian_name: '',
  relation: 'guardian',
  phone: '',
  phone_confirm: '',
  email: '',
  birth_date: '',
  data_processing: true,
  health_scope: 'essential',
  media_scope: 'internal',
  declaration: false,
};

/**
 * The guardian's form, behind one link.
 *
 * There is no account here and no session: the guardian is a phone number in this product, so the link is the door
 * and the membership code is the second key. The form is drawn from the stored wording — every heading, paragraph and
 * choice label comes from the version the consent will be pinned to, so the screen cannot show one sentence and
 * record another.
 */
/** The token normally comes from the route; the preview hands one in, because it draws the screen outside a route. */
export function ConsentForm({ token: given }: { token?: string } = {}) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const params = useParams();
  const token = given ?? params.token ?? '';
  const repo = getConsentLinkRepository();

  const [stage, setStage] = useState<Stage>({ kind: 'code' });
  const [code, setCode] = useState('');
  const [answer, setAnswer] = useState<ConsentAnswer>(EMPTY);
  const [problem, setProblem] = useState<ConsentProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const open = useCallback(async () => {
    setBusy(true);
    const result = await repo.open(token, code.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setAnswer((current) => ({
      ...current,
      scout_code: result.data.member.scout_code,
      guardian_name: current.guardian_name || result.data.guardian.name,
      phone: current.phone || result.data.guardian.phone,
      email: current.email || (result.data.guardian.email ?? ''),
      birth_date: current.birth_date || result.data.member.birth_date,
    }));
    setStage({ kind: 'form', body: result.data });
  }, [code, repo, token]);

  const submit = async () => {
    if (stage.kind !== 'form') return;
    setBusy(true);
    const result = await repo.submit(token, { ...answer, scout_code: stage.body.member.scout_code });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setStage({ kind: 'done', body: stage.body, status: result.data.status, version: result.data.textVersion, recordedAt: result.data.recordedAt });
  };

  const withdraw = async () => {
    setBusy(true);
    const result = await repo.withdraw(token, code.trim() || answer.scout_code, reason);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setNotice(t('consentForm.withdrawn', { count: result.data.stopped }));
  };

  const sentence = (given: ConsentProblem) => {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(given.params ?? {})) params[key] = value;
    const text = t(`consents.problem.${given.code}`, params);
    return text === `consents.problem.${given.code}` ? given.code : text;
  };
  const problemFor = (key: keyof ConsentAnswer) => (problem && PROBLEM_FIELD[problem.code] === key ? sentence(problem) : null);
  const general = problem && !PROBLEM_FIELD[problem.code] ? sentence(problem) : null;

  const sections = stage.kind === 'form' ? stage.body.text.structure.sections : [];
  const memberSection = useMemo(() => sections.find((section) => section.key === 'member'), [sections]);
  const otherSections = useMemo(() => sections.filter((section) => section.key !== 'member'), [sections]);

  const fieldValue = (key: string) => {
    switch (key) {
      case 'full_name': return answer.full_name;
      case 'scout_code': return stage.kind === 'form' ? stage.body.member.scout_code : '';
      case 'stage': return stage.kind === 'form' ? stage.body.member.stage_name_ar : '';
      case 'birth_date': return answer.birth_date;
      case 'guardian_name': return answer.guardian_name;
      case 'relation': return answer.relation;
      case 'phone': return answer.phone;
      case 'email': return answer.email;
      default: return '';
    }
  };

  const fieldInput = (key: string) => {
    switch (key) {
      case 'full_name':
        return <input className="cf-input" value={answer.full_name} onChange={(event) => setAnswer({ ...answer, full_name: event.target.value })} aria-label={t('consentForm.fields.fullName')} />;
      case 'birth_date':
        // The product draws its own date field: the browser's control follows the browser's locale, which showed an
        // Arabic screen `mm/dd/yyyy` (date-inputs.test.ts is the guard).
        return (
          <DateField
            mode="date"
            value={answer.birth_date}
            onChange={(value) => setAnswer({ ...answer, birth_date: value })}
            label={t('consentForm.fields.birthDate')}
            required
          />
        );
      case 'guardian_name':
        return <input className="cf-input" value={answer.guardian_name} onChange={(event) => setAnswer({ ...answer, guardian_name: event.target.value })} aria-label={t('consentForm.fields.guardianName')} />;
      case 'relation':
        return (
          <select className="cf-input" value={answer.relation} onChange={(event) => setAnswer({ ...answer, relation: event.target.value })} aria-label={t('consentForm.fields.relation')}>
            {['father', 'mother', 'guardian', 'other'].map((relation) => (
              <option key={relation} value={relation}>{t(`consentForm.relation.${relation}`)}</option>
            ))}
          </select>
        );
      case 'phone':
        return <input className="cf-input" inputMode="tel" value={answer.phone} onChange={(event) => setAnswer({ ...answer, phone: event.target.value })} aria-label={t('consentForm.fields.phone')} />;
      case 'email':
        return <input className="cf-input" inputMode="email" value={answer.email} onChange={(event) => setAnswer({ ...answer, email: event.target.value })} aria-label={t('consentForm.fields.email')} />;
      default:
        return <input className="cf-input" value={fieldValue(key)} readOnly aria-label={t('consentForm.fields.readOnly')} />;
    }
  };

  const sectionAnswer = (section: FormSection) => {
    if (section.key === 'data') return answer.data_processing ? 'granted' : 'refused';
    if (section.key === 'health') return answer.health_scope;
    if (section.key === 'media') return answer.media_scope;
    return answer.declaration ? 'confirmed' : '';
  };

  const choose = (section: FormSection, value: string) => {
    if (section.key === 'data') setAnswer({ ...answer, data_processing: value === 'granted' });
    else if (section.key === 'health') setAnswer({ ...answer, health_scope: value === 'essential' ? 'essential' : 'none' });
    else if (section.key === 'media') setAnswer({ ...answer, media_scope: value === 'public' ? 'public' : value === 'internal' ? 'internal' : 'none' });
    else setAnswer({ ...answer, declaration: value === 'confirmed' });
  };

  return (
    <main className="cf-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="cf-head">
        <p className="cf-brand">ALPHA SCOUTS</p>
        <h1 className="cf-title"><ShieldCheck aria-hidden size={22} /> {t('consentForm.title')}</h1>
        <p className="cf-sub">{t('consentForm.subtitle')}</p>
      </header>

      {general ? <p className="cf-problem" role="alert">{general}</p> : null}
      {notice ? <p className="cf-notice">{notice}</p> : null}

      {stage.kind === 'code' ? (
        <section className="cf-card">
          <h2 className="cf-card__title">{t('consentForm.code.title')}</h2>
          <p className="cf-hint">{t('consentForm.code.hint')}</p>
          <label className="cf-field">
            <span>{t('consentForm.code.label')}</span>
            <input className="cf-input" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" />
          </label>
          {problemFor('scout_code') ? <p className="cf-field__problem" role="alert">{problemFor('scout_code')}</p> : null}
          <button type="button" className="cf-button" onClick={open} disabled={busy || code.trim() === ''}>
            {t('consentForm.code.open')}
          </button>
        </section>
      ) : null}

      {stage.kind === 'form' ? (
        <>
          <section className="cf-card cf-member">
            <h2 className="cf-card__title">{t('consentForm.member.title')}</h2>
            <p className="cf-member__line">
              <strong>{stage.body.member.display_name}</strong>
              <span>{stage.body.member.scout_code}</span>
              <span>{stage.body.member.stage_name_ar}</span>
              <span>{stage.body.member.unit_name_ar}</span>
            </p>
            <p className="cf-hint">{t('consentForm.member.confirm')}</p>
          </section>

          {memberSection ? (
            <section className="cf-card">
              <h2 className="cf-card__title">{memberSection.heading}</h2>
              <div className="cf-grid">
                {memberSection.fields?.map((field) => (
                  <label key={field.key} className={`cf-field${field.required ? ' cf-field--required' : ''}`}>
                    {/* The date field draws its own label and hint, so the form does not print them twice. */}
                    {field.key === 'birth_date' ? null : <span>{field.label}</span>}
                    {field.key === 'phone' ? (
                      <>
                        <input className="cf-input" inputMode="tel" value={answer.phone} onChange={(event) => setAnswer({ ...answer, phone: event.target.value })} aria-label={t('consentForm.fields.phone')} />
                        <input className="cf-input" inputMode="tel" value={answer.phone_confirm} onChange={(event) => setAnswer({ ...answer, phone_confirm: event.target.value })} placeholder={t('consentForm.fields.phoneAgain')} aria-label={t('consentForm.fields.phoneAgain')} />
                        {problemFor('phone_confirm') ? <span className="cf-field__problem" role="alert">{problemFor('phone_confirm')}</span> : null}
                      </>
                    ) : fieldInput(field.key)}
                    {problemFor(field.key as keyof ConsentAnswer) && field.key !== 'phone' ? (
                      <span className="cf-field__problem" role="alert">{problemFor(field.key as keyof ConsentAnswer)}</span>
                    ) : null}
                  </label>
                ))}
              </div>
            </section>
          ) : null}

          {otherSections.map((section) => (
            <section key={section.key} className="cf-card">
              <h2 className="cf-card__title">{section.heading}</h2>
              {section.body ? <p className="cf-body">{section.body}</p> : null}
              {section.note ? <p className="cf-note">{section.note}</p> : null}
              <div className="cf-choices" role="radiogroup" aria-label={section.heading}>
                {section.options?.map((option) => (
                  <label key={option.value} className="cf-choice">
                    <input
                      type="radio"
                      className="cf-choice__box"
                      name={section.key}
                      checked={sectionAnswer(section) === option.value}
                      onChange={() => choose(section, option.value)}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </section>
          ))}

          <section className="cf-card cf-submit">
            <p className="cf-hint">{t('consentForm.submit.hint', { version: stage.body.text.version })}</p>
            <button type="button" className="cf-button" onClick={submit} disabled={busy}>
              {t('consentForm.submit.action')}
            </button>
            {problemFor('declaration') ? <p className="cf-field__problem" role="alert">{problemFor('declaration')}</p> : null}
          </section>
        </>
      ) : null}

      {stage.kind === 'done' ? (
        <section className="cf-card cf-done">
          <h2 className="cf-card__title">{t('consentForm.done.title')}</h2>
          <p className="cf-body">
            {stage.status === 'refused' ? t('consentForm.done.refused') : t('consentForm.done.granted')}
          </p>
          <dl className="cf-facts">
            <div><dt>{t('consentForm.done.version')}</dt><dd>{stage.version}</dd></div>
            <div><dt>{t('consentForm.done.at')}</dt><dd>{formatDate(stage.recordedAt, arabic ? 'ar' : 'en')}</dd></div>
          </dl>
          <h3 className="cf-card__title">{t('consentForm.withdraw.title')}</h3>
          <p className="cf-hint">{t('consentForm.withdraw.hint')}</p>
          <label className="cf-field">
            <span>{t('consentForm.withdraw.reason')}</span>
            <input className="cf-input" value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <button type="button" className="cf-button cf-button--quiet" onClick={withdraw} disabled={busy}>
            {t('consentForm.withdraw.action')}
          </button>
        </section>
      ) : null}
    </main>
  );
}
