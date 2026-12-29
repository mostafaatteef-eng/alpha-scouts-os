import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import {
  CERTIFICATE_KINDS,
  getCertificateRepository,
  type CertificateKind,
  type CertificateRequestRow,
  type MemberOption,
  type Problem,
  type UnitOption,
} from '../../core/certificates';
import { useCertificateCapabilities } from '../useCertificateCapabilities';
import { DateField } from '../components/DateField';
import { formatDate } from '../../core/format';
import './certificates.css';

/**
 * Asking for a certificate (0241): the stage leader picks one of his own scouts, what the paper is for, and the subject
 * it carries, and sends the ask. He sees his own pending asks and can withdraw one — that is the one act that is his.
 *
 * What this screen deliberately does not do:
 *
 *  * it does not decide who may ask. `certificate_request` refuses a member outside the asker's own unit, and the
 *    refusal is shown in the server's words; the picker only ever lists the units the member read returns, so the
 *    temptation is absent rather than policed here;
 *  * it does not mint a serial or promise one. The number exists after a person grants the ask, not before;
 *  * it does not invent a template. If the organisation has no active design the form says so and stops.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: CertificateRequestRow[] };

export function CertificateRequest() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getCertificateRepository();
  const capabilities = useCertificateCapabilities();

  const [units, setUnits] = useState<UnitOption[]>([]);
  const [unitId, setUnitId] = useState('');
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [templates, setTemplates] = useState<{ id: string; nameAr: string }[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [kind, setKind] = useState<CertificateKind>('participation');
  const [subject, setSubject] = useState('');
  const [issuedOn, setIssuedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const readAsks = useCallback(async () => {
    const result = await guard(() => repo.requests('pending'), () => setLoad({ kind: 'failed', messageKey: 'certificates.states.unknown' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', rows: result.data });
  }, [repo]);

  useEffect(() => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'certificates.states.notConfigured' });
      return;
    }
    void readAsks();
    void repo.units().then((result) => {
      if (result.ok) setUnits(result.data);
    });
    void repo.templates().then((result) => {
      if (result.ok) {
        const active = result.data.filter((template) => template.isActive);
        setTemplates(active.map((template) => ({ id: template.id, nameAr: template.nameAr })));
        setTemplateId(active[0]?.id ?? '');
      }
    });
  }, [repo, readAsks]);

  useEffect(() => {
    if (!unitId) {
      setMembers([]);
      return;
    }
    void repo.members(unitId).then((result) => {
      setMembers(result.ok ? result.data : []);
      setMemberId('');
    });
  }, [repo, unitId]);

  const chosenMember = useMemo(() => members.find((member) => member.id === memberId) ?? null, [members, memberId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    setNotice(null);
    if (!templateId) {
      setProblem({ code: 'template_required', params: {} });
      return;
    }
    if (!memberId) {
      setProblem({ code: 'member_required', params: {} });
      return;
    }
    if (subject.trim() === '') {
      setProblem({ code: 'subject_required', params: {} });
      return;
    }
    setBusy(true);
    const result = await repo.request({ templateId, kind, subjectAr: subject.trim(), issuedOn, memberId });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setSubject('');
    setNotice(t('certificates.requests.sent'));
    await readAsks();
  }

  async function withdraw(id: string) {
    setProblem(null);
    setBusy(true);
    const result = await repo.decide(id, 'withdrawn', null);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    await readAsks();
  }

  const problemText = problem
    ? t(`certificates.problems.${problem.code}`, { ...problem.params, defaultValue: t('certificates.problems.unknown') })
    : null;

  return (
    <section className="cr-card">
      <p className="cr-eyebrow">{t('certificates.requests.eyebrow')}</p>
      <h2 className="cr-card__title">{t('certificates.requests.title')}</h2>
      <p className="cr-hint">{t('certificates.requests.hint')}</p>

      {problemText && <p className="cr-notice cr-notice--danger" role="alert">{problemText}</p>}
      {notice && <p className="cr-notice" role="status">{notice}</p>}

      {capabilities.request ? (
        <form className="cr-filters" onSubmit={submit}>
          <label className="cr-field">
            <span>{t('certificates.requests.unit')}</span>
            <select className="cr-input" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">{t('certificates.requests.chooseUnit')}</option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>{unit.nameAr}</option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>{t('certificates.requests.member')}</span>
            <select className="cr-input" value={memberId} onChange={(e) => setMemberId(e.target.value)} disabled={!unitId}>
              <option value="">{unitId ? t('certificates.requests.chooseMember') : t('certificates.requests.unitFirst')}</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>{member.name}</option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>{t('certificates.requests.kind')}</span>
            <select className="cr-input" value={kind} onChange={(e) => setKind(e.target.value as CertificateKind)}>
              {CERTIFICATE_KINDS.map((value) => (
                <option key={value} value={value}>{t(`certificates.kinds.${value}`)}</option>
              ))}
            </select>
          </label>
          <label className="cr-field cr-field--wide">
            <span>{t('certificates.requests.subject')}</span>
            <input className="cr-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={t('certificates.requests.subjectPlaceholder')} />
          </label>
          <label className="cr-field">
            <span>{t('certificates.requests.date')}</span>
            <DateField value={issuedOn} onChange={(value) => setIssuedOn(value)} label={t('certificates.requests.date')} />
          </label>
          <label className="cr-field">
            <span>{t('certificates.requests.design')}</span>
            <select className="cr-input" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.length === 0 && <option value="">{t('certificates.requests.noDesign')}</option>}
              {templates.map((template) => (
                <option key={template.id} value={template.id}>{template.nameAr}</option>
              ))}
            </select>
          </label>
          <div className="cr-actions">
            <button type="submit" className="as-btn as-btn--primary" disabled={busy || templates.length === 0}>
              {busy ? t('certificates.requests.sending') : t('certificates.requests.send')}
            </button>
            {chosenMember && <span className="cr-hint">{chosenMember.scoutCode}</span>}
          </div>
        </form>
      ) : (
        <p className="cr-hint">{t('certificates.requests.notYours')}</p>
      )}

      <h3 className="cr-card__title">{t('certificates.requests.mine')}</h3>
      {load.kind === 'loading' && <p className="cr-hint">{t('certificates.states.loading')}</p>}
      {load.kind === 'failed' && <p className="cr-notice cr-notice--danger">{t(load.messageKey)}</p>}
      {load.kind === 'ready' && load.rows.length === 0 && (
        <p className="cr-hint">{t('certificates.requests.empty')}</p>
      )}
      {load.kind === 'ready' && load.rows.length > 0 && (
        <ul className="cr-list">
          {load.rows.map((row) => (
            <li key={row.id} className="cr-list__row">
              <span className="cr-mono">{row.scoutCode}</span>
              <span>{row.memberName}</span>
              <span>{t(`certificates.kinds.${row.kind}`)}</span>
              <span>{row.subjectAr}</span>
              <span dir="ltr">{formatDate(row.issuedOn, arabic ? 'ar' : 'en')}</span>
              <span className="cr-chip">{t(`certificates.requests.states.${row.state}`)}</span>
              <button type="button" className="cr-link cr-link--danger" disabled={busy} onClick={() => void withdraw(row.id)}>
                {t('certificates.requests.withdraw')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
