import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, CheckCircle2, Clock3, Download, FileText,
  FolderLock, GraduationCap, Pencil, ShieldAlert, Upload, UserRound,
} from 'lucide-react';
import { formatDate } from '../../core/format';
import { getMemberRepository, type MemberRecord } from '../../core/members/form';
import {
  getMemberFilesRepository,
  type MemberDocument,
  type MemberDocumentKind,
} from '../../core/members/files';
import './member-detail.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; member: MemberRecord; stage: string; unit: string; canUpdate: boolean };

const KINDS: MemberDocumentKind[] = [
  'personal_photo', 'birth_certificate', 'guardian_consent',
  'identity_document', 'certificate', 'other',
];

export function MemberDetail() {
  const { t, i18n } = useTranslation();
  const { memberId = '' } = useParams();
  const arabic = i18n.language !== 'en';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [documents, setDocuments] = useState<MemberDocument[]>([]);
  const [filesState, setFilesState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [tab, setTab] = useState<'overview' | 'documents'>('overview');
  const [kind, setKind] = useState<MemberDocumentKind>('birth_certificate');
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const filesRepo = getMemberFilesRepository();
  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const result = await getMemberRepository().read(memberId);
    if (!result.ok) {
      setState({ kind: 'failed', message: result.messageKey });
      return;
    }
    if (!result.data.member) {
      setState({ kind: 'failed', message: 'members.detail.notFound' });
      return;
    }
    const member = result.data.member;
    const stage = result.data.structure.stages.find((item) => item.id === member.stage_id);
    const unit = result.data.structure.units.find((item) => item.id === member.unit_id);
    setState({
      kind: 'ready',
      member,
      stage: stage?.name_ar ?? '—',
      unit: unit?.name_ar ?? '—',
      canUpdate: result.data.can.update,
    });
  }, [memberId]);

  const loadFiles = useCallback(async () => {
    setFilesState('loading');
    const result = await filesRepo.list(memberId);
    if (result.ok) {
      setDocuments(result.documents);
      setFilesState('ready');
    } else {
      setFilesState(result.reason === 'forbidden' ? 'failed' : 'failed');
    }
  }, [filesRepo, memberId]);

  useEffect(() => { void load(); void loadFiles(); }, [load, loadFiles]);

  const fullName = state.kind === 'ready'
    ? [state.member.first_name_ar, state.member.last_name_ar].filter(Boolean).join(' ')
    : '';
  const initials = fullName.trim().slice(0, 1);
  const approved = useMemo(() => documents.filter((item) => item.reviewStatus === 'approved').length, [documents]);

  const upload = async () => {
    if (!file || state.kind !== 'ready' || !state.canUpdate || busy) return;
    setBusy(true);
    setNotice('');
    const result = await filesRepo.upload(memberId, kind, file, expiresOn);
    setBusy(false);
    if (!result.ok) {
      setNotice(t(`members.detail.uploadErrors.${result.reason}`));
      return;
    }
    setFile(null);
    setExpiresOn('');
    setNotice(t('members.detail.uploaded'));
    await loadFiles();
  };

  const openDocument = async (document: MemberDocument) => {
    const url = await filesRepo.signedUrl(document.storagePath);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else setNotice(t('members.detail.openFailed'));
  };

  if (state.kind === 'loading') return <p className="md-state">{t('members.detail.loading')}</p>;
  if (state.kind === 'failed') return (
    <section className="md-state md-state--card">
      <ShieldAlert size={26} />
      <h1>{t(state.message)}</h1>
      <Link className="as-btn" to="/admin/members">{t('members.detail.back')}</Link>
    </section>
  );

  const { member } = state;
  const date = (value: string) => value ? formatDate(value, arabic ? 'ar' : 'en') : '—';
  const status = t(`members.status.${member.status}`, member.status);
  const tabButton = (key: 'overview' | 'documents', label: string, Icon: typeof UserRound) => (
    <button type="button" className={`md-tab${tab === key ? ' is-active' : ''}`} aria-pressed={tab === key} onClick={() => setTab(key)}>
      <Icon size={16} />{label}
    </button>
  );

  return (
    <div className="md-page" dir={arabic ? 'rtl' : 'ltr'}>
      <header className="md-head">
        <div>
          <p className="md-eyebrow">{t('members.detail.eyebrow')}</p>
          <h1>{t('members.detail.title')}</h1>
          <p>{t('members.detail.subtitle')}</p>
        </div>
        <div className="md-head__actions">
          <Link className="as-btn" to="/admin/members"><ArrowRight size={15} />{t('members.detail.back')}</Link>
          {state.canUpdate && <Link className="as-btn as-btn--primary" to={`/admin/members/${memberId}/edit`}><Pencil size={15}/>{t('members.detail.edit')}</Link>}
        </div>
      </header>

      <section className="md-identity">
        <div className="md-avatar"><span>{initials || <UserRound size={26}/>}</span></div>
        <div className="md-identity__main">
          <h2>{fullName}</h2>
          <span className="md-code" dir="ltr">{member.scout_code}</span>
          <div className="md-tags">
            <span className={`md-status md-status--${member.status}`}>{status}</span>
            <span className="md-tag"><GraduationCap size={14}/>{state.stage}</span>
            <span className="md-tag">{state.unit}</span>
          </div>
        </div>
        <div className="md-identity__meta">
          <span>{t('members.detail.joined')}</span>
          <b>{date(member.joined_on)}</b>
        </div>
      </section>

      <nav className="md-tabs" aria-label={t('members.detail.tabsLabel')}>
        {tabButton('overview', t('members.detail.overview'), UserRound)}
        {tabButton('documents', t('members.detail.documents'), FileText)}
      </nav>

      {notice && <p className="md-notice" role="status">{notice}</p>}

      {tab === 'overview' ? (
        <div className="md-grid">
          <section className="md-card">
            <header><UserRound size={17}/><h3>{t('members.detail.personal')}</h3></header>
            <dl className="md-fields">
              <div><dt>{t('members.detail.fullName')}</dt><dd>{fullName}</dd></div>
              <div><dt>{t('members.detail.englishName')}</dt><dd dir="ltr">{[member.first_name_en, member.last_name_en].filter(Boolean).join(' ') || '—'}</dd></div>
              <div><dt>{t('members.detail.birthDate')}</dt><dd><CalendarDays size={14}/>{date(member.birth_date)}</dd></div>
              <div><dt>{t('members.detail.gender')}</dt><dd>{t(`org.gender.${member.gender}`)}</dd></div>
              <div><dt>{t('members.detail.school')}</dt><dd>{member.school || '—'}</dd></div>
              <div><dt>{t('members.detail.joined')}</dt><dd>{date(member.joined_on)}</dd></div>
            </dl>
          </section>
          <section className="md-card">
            <header><UserRound size={17}/><h3>{t('members.detail.guardian')}</h3></header>
            {member.guardian_name ? (
              <dl className="md-fields">
                <div><dt>{t('members.detail.guardianName')}</dt><dd>{member.guardian_name}</dd></div>
                <div><dt>{t('members.detail.guardianRelation')}</dt><dd>{member.guardian_relation || '—'}</dd></div>
                <div><dt>{t('members.detail.guardianPhone')}</dt><dd dir="ltr">{member.guardian_phone || '—'}</dd></div>
                <div><dt>{t('members.detail.guardianEmail')}</dt><dd dir="ltr">{member.guardian_email || '—'}</dd></div>
              </dl>
            ) : <p className="md-empty">{t('members.detail.noGuardian')}</p>}
          </section>
          <section className="md-card md-card--wide">
            <header><GraduationCap size={17}/><h3>{t('members.detail.assignment')}</h3></header>
            <dl className="md-fields md-fields--three">
              <div><dt>{t('members.detail.membershipNumber')}</dt><dd dir="ltr">{member.scout_code}</dd></div>
              <div><dt>{t('members.detail.stage')}</dt><dd>{state.stage}</dd></div>
              <div><dt>{t('members.detail.unit')}</dt><dd>{state.unit}</dd></div>
            </dl>
          </section>
        </div>
      ) : (
        <section className="md-card md-documents">
          <header><FolderLock size={18}/><h3>{t('members.detail.documents')}</h3><span className="md-count">{documents.length}</span><span className="md-approved"><CheckCircle2 size={14}/>{approved} {t('members.detail.approved')}</span></header>
          <p className="md-documents__hint">{t('members.detail.privateStorageHint')}</p>
          {state.canUpdate && (
            <div className="md-upload">
              <label>{t('members.detail.documentType')}
                <select value={kind} onChange={(event) => setKind(event.target.value as MemberDocumentKind)}>
                  {KINDS.map((item) => <option key={item} value={item}>{t(`members.detail.kinds.${item}`)}</option>)}
                </select>
              </label>
              <label>{t('members.detail.expiry')}
                <input type="date" value={expiresOn} onChange={(event) => setExpiresOn(event.target.value)}/>
              </label>
              <label className="md-upload__file">{t('members.detail.chooseFile')}
                <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setFile(event.target.files?.[0] ?? null)}/>
              </label>
              <button type="button" className="as-btn as-btn--primary" onClick={() => void upload()} disabled={!file || busy}>
                <Upload size={15}/>{busy ? t('members.detail.uploading') : t('members.detail.upload')}
              </button>
              <p className="md-upload__limit">{t('members.detail.uploadLimit')}</p>
            </div>
          )}
          {filesState === 'loading' ? <p className="md-empty">{t('members.detail.filesLoading')}</p>
            : filesState === 'failed' ? <p className="md-empty">{t('members.detail.filesFailed')}</p>
            : documents.length === 0 ? <p className="md-empty">{t('members.detail.noDocuments')}</p>
            : <div className="md-doc-list">{documents.map((doc) => (
              <article className="md-doc" key={doc.id}>
                <span className="md-doc__icon"><FileText size={19}/></span>
                <div className="md-doc__main">
                  <b>{t(`members.detail.kinds.${doc.kind}`, t('members.detail.kinds.other'))}</b>
                  <small>{date(doc.createdAt.slice(0, 10))} · {(doc.byteSize / 1024 / 1024).toFixed(2)} MB · v{doc.version}</small>
                  {doc.expiresOn && <small>{t('members.detail.expiry')}: {date(doc.expiresOn)}</small>}
                  {doc.reviewNote && <small>{doc.reviewNote}</small>}
                </div>
                <span className={`md-review md-review--${doc.reviewStatus}`}>{t(`members.detail.review.${doc.reviewStatus}`)}</span>
                <button type="button" className="as-btn md-open" onClick={() => void openDocument(doc)}><Download size={14}/>{t('members.detail.open')}</button>
              </article>
            ))}</div>}
          <p className="md-privacy"><ShieldAlert size={15}/>{t('members.detail.noHealthDocs')}</p>
        </section>
      )}
    </div>
  );
}
