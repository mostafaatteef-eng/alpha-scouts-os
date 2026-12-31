import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Check, ExternalLink, FileText, ShieldAlert, X } from 'lucide-react';
import { formatDate } from '../../core/format';
import { DateField } from '../components/DateField';
import {
  getAdmissionRepository, OPEN_STATUSES,
  type AdmissionCapabilities, type AdmissionDocument, type AdmissionRow,
  type Choice, type DocumentKind,
} from '../../core/admission';
import './admission.css';

/**
 * M03 — one application, and the decision.
 *
 * Three things on one screen, in the order the office uses them: who is applying, the papers on file, and the decision.
 * The decision panel is the only place a person can turn an application into a member, and it asks for a reason both
 * ways — the file that answers «لماذا قُبل» is the same file that answers «لماذا رُفض».
 *
 * Acceptance needs a stage and a unit. They default to what the counter recorded and the deciding person may change
 * either, because capacity is a fact the counter does not know.
 */
const KINDS: DocumentKind[] = ['personal_photo', 'birth_certificate', 'guardian_consent', 'identity_document', 'certificate', 'other'];

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; application: AdmissionRow; documents: AdmissionDocument[]; stages: Choice[]; units: Choice[]; can: AdmissionCapabilities };

export function AdmissionDetail({ previewApplicationId }: { previewApplicationId?: string } = {}) {
  const { t, i18n } = useTranslation();
  const params = useParams();
  const applicationId = params.applicationId ?? previewApplicationId ?? '';
  const arabic = i18n.language !== 'en';
  const repo = getAdmissionRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [reason, setReason] = useState('');
  const [stageId, setStageId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [kind, setKind] = useState<DocumentKind>('birth_certificate');
  const [description, setDescription] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [documentDate, setDocumentDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiresOn, setExpiresOn] = useState('');

  const read = useCallback(async () => {
    const answers = await guard(() => Promise.all([
      repo.capabilities(), repo.queue(null), repo.documents(applicationId), repo.structure(), repo.placement(applicationId),
    ]), () => setLoad({ kind: 'failed', messageKey: 'admission.states.error' }));
    if (!answers) return;
    const [caps, queue, documents, structure, placement] = answers;
    if (!caps.ok) { setLoad({ kind: 'failed', messageKey: caps.messageKey }); return; }
    if (!queue.ok) { setLoad({ kind: 'failed', messageKey: queue.messageKey }); return; }
    const application = queue.data.find((row) => row.id === applicationId);
    if (!application) { setLoad({ kind: 'failed', messageKey: 'admission.states.notFound' }); return; }
    // The decision panel starts from what the counter recorded; the deciding person may change either.
    setStageId(placement.ok ? placement.data.stageId ?? '' : '');
    setUnitId(placement.ok ? placement.data.unitId ?? '' : '');
    setLoad({
      kind: 'ready', application,
      documents: documents.ok ? documents.data : [],
      stages: structure.ok ? structure.data.stages : [],
      units: structure.ok ? structure.data.units : [],
      can: caps.data,
    });
  }, [repo, applicationId]);

  useEffect(() => { void read(); }, [read]);

  // A unit that is not in the newly chosen stage is not a choice any more: clear it rather than send it and be refused.
  useEffect(() => {
    if (!unitId) return;
    const units = load.kind === 'ready' ? load.units : [];
    const stillFits = units.some((unit) => unit.id === unitId && (!stageId || !unit.stageId || unit.stageId === stageId));
    if (!stillFits) setUnitId('');
  }, [stageId, unitId, load]);

  const date = (value: string | null) => (value ? formatDate(value, arabic ? 'ar' : 'en') : '—');

  const addDocument = async () => {
    if (load.kind !== 'ready' || busy) return;
    if (!description.trim() || !externalUrl.trim()) return;
    setBusy(true); setNotice('');
    const result = await repo.addDocument(applicationId, {
      kind, description: description.trim(), externalUrl: externalUrl.trim(), documentDate, expiresOn: expiresOn || null,
    });
    setBusy(false);
    if (!result.ok) { setNotice(t(result.messageKey)); return; }
    setDescription(''); setExternalUrl(''); setExpiresOn('');
    setNotice(t('admission.detail.documentSaved'));
    await read();
  };

  const decide = async (decision: 'accepted' | 'rejected') => {
    if (load.kind !== 'ready' || busy) return;
    if (!reason.trim()) { setNotice(t('admission.detail.reasonRequired')); return; }
    setBusy(true); setNotice('');
    const result = await repo.decide(applicationId, decision, reason.trim(), stageId || null, unitId || null);
    setBusy(false);
    if (!result.ok) { setNotice(t(result.messageKey)); return; }
    setNotice(decision === 'accepted'
      ? t('admission.detail.accepted', { number: result.data.membershipNumber ?? '' })
      : t('admission.detail.rejected'));
    await read();
  };

  const withdraw = async () => {
    if (load.kind !== 'ready' || busy) return;
    if (!reason.trim()) { setNotice(t('admission.detail.reasonRequired')); return; }
    setBusy(true); setNotice('');
    const result = await repo.withdraw(applicationId, reason.trim());
    setBusy(false);
    setNotice(result.ok ? t('admission.detail.withdrawn') : t(result.messageKey));
    if (result.ok) await read();
  };

  if (load.kind === 'loading') return <p className="ad-state">{t('admission.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="ad-page">
        <h1 className="ad-title">{t(load.messageKey)}</h1>
        <Link className="as-btn" to="/admin/admissions">{t('admission.detail.back')}</Link>
      </div>
    );
  }

  const { application, documents, stages, units, can } = load;
  const open = OPEN_STATUSES.includes(application.status);

  return (
    <div className="ad-page">
      <header className="ad-head">
        <div>
          <p className="ad-eyebrow">{t('admission.detail.eyebrow')}</p>
          <h1 className="ad-title">{application.fullNameAr}</h1>
          <p className="ad-sub" dir="ltr">{application.reference}</p>
        </div>
        <Link className="as-btn" to="/admin/admissions"><ArrowRight size={15} />{t('admission.detail.back')}</Link>
      </header>

      {notice && <p className="ad-notice" role="status">{notice}</p>}

      <div className="ad-cols">
        <section className="ad-card">
          <h2>{t('admission.detail.applicant')}</h2>
          <dl className="ad-fields">
            <div><dt>{t('admission.fields.birthDate')}</dt><dd>{date(application.birthDate)}</dd></div>
            <div><dt>{t('admission.fields.gender')}</dt><dd>{t(`org.gender.${application.gender}`)}</dd></div>
            <div><dt>{t('admission.fields.stageUnit')}</dt><dd>{[application.stageAr, application.unitAr].filter(Boolean).join(' · ') || '—'}</dd></div>
            <div><dt>{t('admission.fields.status')}</dt><dd><span className={`ad-status ad-status--${application.status}`}>{t(`admission.status.${application.status}`)}</span></dd></div>
            <div><dt>{t('admission.fields.received')}</dt><dd>{date(application.receivedAt)}</dd></div>
          </dl>
        </section>

        <section className="ad-card">
          <h2>{t('admission.detail.guardian')}</h2>
          <dl className="ad-fields">
            <div><dt>{t('admission.fields.guardianName')}</dt><dd>{application.guardianName}</dd></div>
            <div><dt>{t('admission.fields.guardianRelation')}</dt><dd>{application.guardianRelation}</dd></div>
            <div><dt>{t('admission.fields.guardianPhone')}</dt><dd dir="ltr">{application.guardianPhone}</dd></div>
          </dl>
        </section>
      </div>

      <section className="ad-card">
        <h2>{t('admission.detail.documents')}<span className="ad-count">{documents.length}</span></h2>
        <p className="ad-hint">{t('admission.detail.documentsHint')}</p>
        {can.decide && open && (
          <div className="ad-docform">
            <label>{t('admission.fields.documentKind')}
              <select className="ad-input" value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
                {KINDS.map((item) => <option key={item} value={item}>{t(`members.detail.kinds.${item}`)}</option>)}
              </select>
            </label>
            <DateField mode="date" label={t('admission.fields.documentDate')} value={documentDate} onChange={setDocumentDate} required />
            <label>{t('admission.fields.externalUrl')}<input className="ad-input" dir="ltr" type="url" placeholder="https://…" value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} maxLength={2048} /></label>
            <label>{t('admission.fields.description')}<input className="ad-input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} /></label>
            <DateField mode="date" label={t('admission.fields.expiry')} value={expiresOn} onChange={setExpiresOn} />
            <button type="button" className="as-btn" onClick={() => void addDocument()} disabled={busy || !description.trim() || !externalUrl.trim()}>
              {t('admission.detail.addDocument')}
            </button>
          </div>
        )}
        {documents.length === 0 ? <p className="ad-empty-line">{t('admission.detail.noDocuments')}</p> : (
          <ul className="ad-doclist">
            {documents.map((doc) => (
              <li key={doc.id}>
                <FileText size={16} />
                <span><b>{t(`members.detail.kinds.${doc.kind}`)}</b><small>{doc.description}</small></span>
                <small>{t('admission.fields.documentDate')}: {date(doc.documentDate)}</small>
                {doc.expiresOn && <small>{t('admission.fields.expiry')}: {date(doc.expiresOn)}</small>}
                <a className="as-btn" href={doc.externalUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                  <ExternalLink size={14} />{t('admission.detail.open')}
                </a>
              </li>
            ))}
          </ul>
        )}
        <p className="ad-privacy"><ShieldAlert size={14} />{t('admission.detail.documentsWarning')}</p>
      </section>

      <section className="ad-card">
        <h2>{t('admission.detail.decision')}</h2>
        {open && can.decide ? (
          <>
            <div className="ad-grid">
              <label>{t('admission.fields.stage')}
                <select className="ad-input" value={stageId} onChange={(e) => setStageId(e.target.value)}>
                  <option value="">{t('admission.form.notChosen')}</option>
                  {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.nameAr}</option>)}
                </select>
              </label>
              <label>{t('admission.fields.unit')}
                <select className="ad-input" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                  <option value="">{t('admission.form.notChosen')}</option>
                  {/* Only the units of the chosen stage: the server refuses a mismatch, and offering it first was how a
                      person learned the rule by failing (measured 2026-12-31). */}
                  {units.filter((unit) => !stageId || !unit.stageId || unit.stageId === stageId)
                    .map((unit) => <option key={unit.id} value={unit.id}>{unit.nameAr}</option>)}
                </select>
              </label>
              <label className="ad-wide">{t('admission.fields.reason')}
                <textarea className="ad-input" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
            </div>
            <div className="ad-actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void decide('accepted')} disabled={busy}>
                <Check size={15} />{t('admission.detail.accept')}
              </button>
              <button type="button" className="as-btn" onClick={() => void decide('rejected')} disabled={busy}>
                <X size={15} />{t('admission.detail.reject')}
              </button>
              <button type="button" className="as-btn ad-quiet" onClick={() => void withdraw()} disabled={busy}>
                {t('admission.detail.withdraw')}
              </button>
            </div>
            <p className="ad-hint">{t('admission.detail.decisionHint')}</p>
          </>
        ) : (
          <dl className="ad-fields">
            <div><dt>{t('admission.fields.decision')}</dt><dd>{application.decidedAt ? t(`admission.status.${application.status}`) : '—'}</dd></div>
            <div><dt>{t('admission.fields.decidedBy')}</dt><dd>{application.decidedByName ?? '—'}</dd></div>
            <div><dt>{t('admission.fields.decidedAt')}</dt><dd>{date(application.decidedAt)}</dd></div>
            <div><dt>{t('admission.fields.reason')}</dt><dd>{application.decisionReason ?? '—'}</dd></div>
            {application.membershipNumber && (
              <div><dt>{t('admission.fields.membershipNumber')}</dt><dd dir="ltr">{application.membershipNumber}</dd></div>
            )}
          </dl>
        )}
      </section>
    </div>
  );
}
