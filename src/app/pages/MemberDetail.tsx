import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, ExternalLink, FileText,
  FolderLock, GraduationCap, KeyRound, Pencil, ShieldAlert, UserRound,
} from 'lucide-react';
import { formatDate, formatDateTime } from '../../core/format';
import { getAuthProvider } from '../../core/auth';
import { getAccountsRepository } from '../../core/accounts';
import { getRecoveryRepository } from '../../core/recovery';
import { getPeopleRepository } from '../../core/people';
import { getActivationRepository, type IssuedCode } from '../../core/activation';
import { DateField } from '../components/DateField';
import { getMemberRepository, type MemberRecord } from '../../core/members/form';
import {
  getMemberDocumentsRepository,
  type MemberDocumentLink,
  type MemberDocumentKind,
  type MemberDocumentInput,
} from '../../core/members/documents';
import { getAppointmentsRepository, type Appointment, type Position } from '../../core/appointments';
import { AppointmentForm, emptyDraft, type AppointmentDraft } from '../components/AppointmentForm';
import { getOrgRepository } from '../../core/org';
import { useAreaBase } from '../portalBase';
import './member-detail.css';
import './appointments.css';
import { guard } from '../guard';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; member: MemberRecord; stage: string; unit: string; canUpdate: boolean };

const KINDS: MemberDocumentKind[] = [
  'personal_photo', 'birth_certificate',
  'identity_document', 'certificate', 'other',
];

export function MemberDetail({ previewMemberId }: { previewMemberId?: string } = {}) {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const route = useParams();
  const memberId = route.memberId ?? previewMemberId ?? '';
  const arabic = i18n.language !== 'en';
  const [state, setState] = useState<State>({ kind: 'loading' });
  /**
   * How this person entered the register. Derived, never stored (0413): an application produced him, or he was added
   * directly. «لا أعرف» is not «بدون طلب» — a read that failed says nothing, so a failure renders no line at all.
   */
  const [origin, setOrigin] = useState<'loading' | 'admission' | 'direct' | 'unknown'>('loading');
  /**
   * The posts this person holds, and the way to give him another.
   *
   * The same repository call the appointments screen makes, with the person already chosen: the row that lands is the
   * same row, and the record shows it as soon as it exists. A member with no account cannot hold a post — a post is
   * granted to a profile — so the card says that rather than offering a form that would be refused.
   */
  const [posts, setPosts] = useState<Position[]>([]);
  const [sections, setSections] = useState<{ id: string; nameAr: string }[]>([]);
  const [units, setUnits] = useState<{ id: string; nameAr: string }[]>([]);
  const [held, setHeld] = useState<Appointment[] | null>(null);
  const [canAssign, setCanAssign] = useState(false);
  const [assignAt, setAssignAt] = useState<(scope: { type: string; id: string | null }) => boolean>(() => () => false);
  const [posting, setPosting] = useState(false);
  const [draft, setDraft] = useState<AppointmentDraft>(emptyDraft);
  const [postBusy, setPostBusy] = useState(false);
  const [postProblem, setPostProblem] = useState<string | null>(null);
  const [documents, setDocuments] = useState<MemberDocumentLink[]>([]);
  const [filesState, setFilesState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [tab, setTab] = useState<'overview' | 'documents'>('overview');
  const [kind, setKind] = useState<MemberDocumentKind>('birth_certificate');
  const [documentDate, setDocumentDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiresOn, setExpiresOn] = useState('');
  const [description, setDescription] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  /**
   * The account behind this member, when there is one.
   *
   * A member record and a login account are two different things (the owner's decision, 2026-12-28), so the file says
   * what it knows: the login code if an account exists, nothing if it does not. The action follows who is reading:
   * their own file offers the change screen, somebody else's offers the reset the accounts screen already uses. The
   * database decides whether a reset is allowed and names its refusal (0191); the screen shows that answer rather than
   * pretending to know it in advance.
   */
  const [account, setAccount] = useState<{ userId: string; loginCode: string | null } | null>(null);
  // «لا أعرف» is not «لا يوجد»: a directory that could not be read must not be reported as a person without an
  // account.
  const [accountState, setAccountState] = useState<'loading' | 'found' | 'none' | 'unknown' | 'issued'>('loading');
  const [ownFile, setOwnFile] = useState(false);
  const [reset, setReset] = useState<{ loginCode: string; password: string } | null>(null);
  const [recovery, setRecovery] = useState<{ code: string; expiresAt: string } | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [accountProblem, setAccountProblem] = useState('');
  /**
   * The activation code, once.
   *
   * The account is not created here and cannot be: `admin_create_account` refuses the member role by design (0265),
   * and the product's own path is an activation code the person redeems. So the button says what it does - «إصدار كود
   * تفعيل» - and the code is shown once, in this card, with the warning that it will not be shown again.
   */
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueProblem, setIssueProblem] = useState('');
  const [copied, setCopied] = useState(false);

  const documentsRepo = getMemberDocumentsRepository();
  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const result = await guard(() => getMemberRepository().read(memberId), () => setState({ kind: 'failed', message: 'members.detail.unknown' }));
    if (!result) return;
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

    const ask = getMemberRepository().origin;
    if (!ask) {
      setOrigin('unknown');
      return;
    }
    const read = await ask.call(getMemberRepository(), memberId);
    setOrigin(read.ok ? read.kind : 'unknown');
  }, [memberId]);

  const loadDocuments = useCallback(async () => {
    setFilesState('loading');
    const result = await guard(() => documentsRepo.list(memberId), () => setFilesState('failed'));
    if (!result) return;
    if (result.ok) { setDocuments(result.documents); setFilesState('ready'); }
    else setFilesState('failed');
  }, [documentsRepo, memberId]);

  useEffect(() => { void load(); void loadDocuments(); }, [load, loadDocuments]);

  const fullName = state.kind === 'ready'
    ? [state.member.first_name_ar, state.member.father_name_ar, state.member.grandfather_name_ar, state.member.last_name_ar].filter(Boolean).join(' ')
    : '';
  const initials = fullName.trim().slice(0, 1);

  const saveDocument = async () => {
    if (state.kind !== 'ready' || !state.canUpdate || busy) return;
    const payload: MemberDocumentInput = { kind, description: description.trim(), externalUrl: externalUrl.trim(), documentDate, expiresOn: expiresOn || null };
    setBusy(true); setNotice('');
    const result = await documentsRepo.create(memberId, payload);
    setBusy(false);
    if (!result.ok) { setNotice(t(`members.detail.documentErrors.${result.reason}`)); return; }
    setDescription(''); setExternalUrl(''); setExpiresOn('');
    setDocumentDate(new Date().toISOString().slice(0, 10));
    setNotice(t('members.detail.documentSaved'));
    await loadDocuments();
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [people, session] = await Promise.all([
        getPeopleRepository().list(),
        getAuthProvider().getSession(),
      ]);
      if (!alive) return;
      const me = session?.userId ?? null;
      if (!people.ok) {
        setAccountState('unknown');
        return;
      }
      const row = people.rows.find((candidate) => candidate.memberId === memberId);
      if (!row || !row.hasAccount || !row.userId) {
        setAccountState('none');
        return;
      }
      setAccount({ userId: row.userId, loginCode: row.loginCode });
      setOwnFile(me !== null && row.userId === me);
      setAccountState('found');
    })();
    return () => {
      alive = false;
    };
  }, [memberId]);

  // The posts load once the account is known: a member without one has no profile to appoint.
  const profileId = account?.userId ?? null;
  const reloadPosts = useCallback(async (profile: string) => {
    const repo = getAppointmentsRepository();
    const result = await guard(() => repo.load(false), () => setHeld(null));
    if (!result || !result.ok) {
      setHeld(null);
      return;
    }
    setPosts(result.positions);
    setCanAssign(result.canAssign);
    setAssignAt(() => (scope: { type: string; id: string | null }) => result.canAssignAt(scope));
    setHeld(result.appointments.filter((row) => row.profileId === profile));
  }, []);

  useEffect(() => {
    if (!profileId) {
      setHeld(null);
      return;
    }
    void reloadPosts(profileId);
  }, [profileId, reloadPosts]);

  useEffect(() => {
    void getOrgRepository()
      .chart()
      .then((result) => {
        if (!result.ok) return;
        setSections(result.chart.sections.filter((s) => s.active).map((s) => ({ id: s.sectionId, nameAr: s.nameAr })));
        setUnits(
          result.chart.sections
            .filter((s) => s.active)
            .flatMap((s) => s.units.filter((u) => u.active).map((u) => ({ id: u.unitId, nameAr: u.nameAr }))),
        );
      })
      .catch(() => undefined);
  }, []);

  async function appoint() {
    if (!profileId) return;
    setPostBusy(true);
    setPostProblem(null);
    const result = await getAppointmentsRepository().create({
      profileId,
      positionCode: draft.positionCode,
      scopeType: draft.scopeType,
      scopeId: draft.scopeType === 'organization' ? null : draft.scopeId,
      startsOn: draft.startsOn,
      endsOn: draft.endsOn || null,
      reason: draft.reason,
    });
    setPostBusy(false);
    if (!result.ok) {
      setPostProblem(result.message ?? 'appointments.writes.error');
      return;
    }
    setPosting(false);
    setDraft(emptyDraft());
    await reloadPosts(profileId);
  }

  async function issueCode() {
    setIssueBusy(true);
    setIssueProblem('');
    setIssued(null);
    const result = await getActivationRepository().issue([memberId], 7);
    setIssueBusy(false);
    if (!result.ok) {
      // The refusal is the database's: the member already holds an account, or his status is never issued a code. Age
      // no longer refuses anything (0405) — every member gets his own account — so a raw error would tell the reader
      // nothing and the refusal is said in words.
      setIssueProblem(
        result.reason === 'not_eligible'
          ? t('members.detail.account.notEligible')
          : t('members.detail.account.issueFailed', { reason: result.detail ?? result.reason }),
      );
      return;
    }
    const first = result.codes[0] ?? null;
    setIssued(first);
    setAccountState(first ? 'issued' : 'none');
  }

  async function copyCode() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function resetPassword() {
    if (!account) return;
    setResetBusy(true);
    setAccountProblem('');
    setReset(null);
    const result = await getAccountsRepository().reset(account.userId, false);
    setResetBusy(false);
    if (!result.ok) {
      setAccountProblem(t('members.detail.account.resetFailed', { reason: result.reason }));
      return;
    }
    setReset({ loginCode: result.value.loginCode, password: result.value.password });
  }

  /**
   * Issues a one-time recovery code for this account. The person redeems it on `#/reset-password` with a password they
   * choose — the path for every account whose address is synthetic and can never receive a reset link.
   */
  async function issueRecovery() {
    if (!account) return;
    setRecoveryBusy(true);
    setAccountProblem('');
    setRecovery(null);
    const result = await getRecoveryRepository().issue(account.userId);
    setRecoveryBusy(false);
    if (!result.ok) {
      setAccountProblem(t('accounts.reset.issueFailed', { reason: result.reason }));
      return;
    }
    setRecovery({ code: result.code, expiresAt: result.expiresAt });
  }

  if (state.kind === 'loading') return <p className="md-state">{t('members.detail.loading')}</p>;
  if (state.kind === 'failed') return (
    <section className="md-state md-state--card">
      <ShieldAlert size={26} />
      <h1>{t(state.message)}</h1>
      <Link className="as-btn" to={`${base}/members`}>{t('members.detail.back')}</Link>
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
          <Link className="as-btn" to={`${base}/members`}><ArrowRight size={15} />{t('members.detail.back')}</Link>
          {state.canUpdate && <Link className="as-btn as-btn--primary" to={`${base}/members/${memberId}/edit`}><Pencil size={15}/>{t('members.detail.edit')}</Link>}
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
            <header><KeyRound size={17}/><h3>{t('members.detail.account.title')}</h3></header>
            {account ? (
              <>
                <dl className="md-fields">
                  <div><dt>{t('members.detail.account.code')}</dt><dd dir="ltr">{account.loginCode ?? '—'}</dd></div>
                  <div><dt>{t('members.detail.account.state')}</dt><dd>{t('members.detail.account.active')}</dd></div>
                </dl>
                {ownFile ? (
                  <Link className="as-btn as-btn--sm" to="/change-password">
                    <KeyRound size={14}/>{t('members.detail.account.changeOwn')}
                  </Link>
                ) : (
                  <span className="as-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="as-btn as-btn--sm" disabled={resetBusy} onClick={() => void resetPassword()}>
                      {resetBusy ? t('members.detail.account.resetWorking') : t('members.detail.account.reset')}
                    </button>
                    <button type="button" className="as-btn as-btn--sm" disabled={recoveryBusy} onClick={() => void issueRecovery()}>
                      {recoveryBusy ? t('accounts.reset.issuing') : t('accounts.reset.issue')}
                    </button>
                  </span>
                )}
                {accountProblem ? <p className="as-error-text" role="alert">{accountProblem}</p> : null}
                {recovery ? (
                  <div className="as-card" role="status">
                    <div className="as-card__body as-stack">
                      <strong>{t('accounts.reset.issuedTitle')}</strong>
                      <p className="as-sm">{t('accounts.reset.issuedOnce')}</p>
                      <p className="as-sm" dir="ltr"><b>{t('accounts.reset.issuedCode')}:</b> <span data-testid="recovery-code">{recovery.code}</span></p>
                      <p className="as-sm" dir="ltr"><b>{t('accounts.reset.issuedExpires')}:</b> {recovery.expiresAt ? formatDateTime(recovery.expiresAt) : '—'}</p>
                      <button type="button" className="as-btn as-btn--sm" onClick={() => setRecovery(null)}>
                        {t('members.detail.account.dismiss')}
                      </button>
                    </div>
                  </div>
                ) : null}
                {reset ? (
                  <div className="as-card" role="status">
                    <div className="as-card__body as-stack">
                      <strong>{t('members.detail.account.resetTitle')}</strong>
                      <p className="as-sm">{t('members.detail.account.resetOnce')}</p>
                      <p className="as-sm" dir="ltr"><b>{t('accounts.created.code')}:</b> {reset.loginCode}</p>
                      <p className="as-sm" dir="ltr"><b>{t('accounts.created.password')}:</b> {reset.password}</p>
                      <button type="button" className="as-btn as-btn--sm" onClick={() => setReset(null)}>
                        {t('members.detail.account.dismiss')}
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : accountState === 'issued' ? (
              <div className="as-stack">
                <p className="as-sm">{t('members.detail.account.issuedWaiting')}</p>
                {issued ? (
                  <>
                    <p className="as-sm">{t('members.detail.account.issueOnce')}</p>
                    <p className="as-sm" dir="ltr"><b>{issued.code}</b></p>
                    <p className="as-xs as-muted">
                      {t('members.detail.account.expiresOn', { date: issued.expiresAt.slice(0, 10) })}
                    </p>
                    <button type="button" className="as-btn as-btn--sm" onClick={() => void copyCode()}>
                      {copied ? t('members.detail.account.copied') : t('members.detail.account.copy')}
                    </button>
                  </>
                ) : null}
              </div>
            ) : accountState === 'none' ? (
              <>
                <p className="as-sm">{t('members.detail.account.none')}</p>
                <button type="button" className="as-btn as-btn--sm" disabled={issueBusy} onClick={() => void issueCode()}>
                  <KeyRound size={14} aria-hidden="true" />
                  {issueBusy ? t('members.detail.account.issuing') : t('members.detail.account.issue')}
                </button>
                {issueProblem ? <p className="as-error-text" role="alert">{issueProblem}</p> : null}
              </>
            ) : accountState === 'unknown' ? (
              <p className="as-sm">{t('members.detail.account.unknown')}</p>
            ) : null}
          </section>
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

            <header style={{ marginTop: 14 }}><ShieldAlert size={17}/><h3>{t('members.detail.posts')}</h3></header>
            {!profileId ? (
              <p className="md-empty">{t('members.detail.postsNoAccount')}</p>
            ) : held === null ? (
              <p className="md-empty">{t('appointments.states.loading')}</p>
            ) : (
              <>
                {held.length === 0 ? (
                  <p className="md-empty">{t('members.detail.postsNone')}</p>
                ) : (
                  <ul className="md-posts">
                    {held.map((row) => (
                      <li key={row.appointmentId}>
                        <span>{row.positionTitleAr ?? row.positionCode}</span>
                        <span>{row.scopeType === 'organization' ? t('appointments.scope.organization') : row.scopeNameAr ?? '—'}</span>
                        <span dir="ltr">
                          {formatDate(row.startsOn, arabic ? 'ar' : 'en')} —{' '}
                          {row.endsOn ? formatDate(row.endsOn, arabic ? 'ar' : 'en') : t('appointments.openEnded')}
                        </span>
                        {row.isActive && <span className="md-tag">{t('appointments.active')}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {canAssign && !posting && (
                  <button
                    type="button"
                    className="as-btn as-btn--primary"
                    onClick={() => {
                      setPosting(true);
                      setPostProblem(null);
                    }}
                  >
                    {t('members.detail.appoint')}
                  </button>
                )}
                {posting && (
                  <AppointmentForm
                    person={{ profileId: profileId ?? '', nameAr: member.first_name_ar }}
                    draft={draft}
                    onChange={setDraft}
                    positions={posts}
                    sections={sections}
                    units={units}
                    canAssignAt={assignAt}
                    busy={postBusy}
                    problem={postProblem}
                    onSubmit={() => void appoint()}
                    onCancel={() => setPosting(false)}
                    title={t('members.detail.appoint')}
                  />
                )}
              </>
            )}
            {/* Said on the record, in the same tone as the create screen: this person has no application behind him, so
                the office does not go looking for one in the admissions queue. Only a successful read earns the
                sentence — an unreadable answer is not evidence of anything. */}
            {origin === 'direct' && <p className="md-note">{t('members.detail.directOrigin')}</p>}
          </section>
        </div>
      ) : (
        <section className="md-card md-documents">
          <header><FolderLock size={18}/><h3>{t('members.detail.documents')}</h3><span className="md-count">{documents.length}</span></header>
          <p className="md-documents__hint">{t('members.detail.externalLinksHint')}</p>
          {state.canUpdate && <div className="md-upload">
            <label>{t('members.detail.documentType')}<select className="md-upload__select" value={kind} onChange={(e)=>setKind(e.target.value as MemberDocumentKind)}>{KINDS.map((item)=><option key={item} value={item}>{t(`members.detail.kinds.${item}`)}</option>)}</select></label>
            <DateField mode="date" label={t('members.detail.documentDate')} value={documentDate} onChange={setDocumentDate} required/>
            <label className="md-upload__file">{t('members.detail.externalUrl')}<input className="md-upload__input" type="url" inputMode="url" placeholder="https://…" value={externalUrl} onChange={(e)=>setExternalUrl(e.target.value)} required maxLength={2048}/></label>
            <label className="md-upload__file">{t('members.detail.description')}<textarea className="md-upload__textarea" value={description} onChange={(e)=>setDescription(e.target.value)} rows={2} maxLength={500} required/></label>
            <DateField mode="date" label={t('members.detail.expiry')} value={expiresOn} onChange={setExpiresOn}/>
            <button type="button" className="as-btn as-btn--primary md-upload__submit" onClick={()=>void saveDocument()} disabled={!externalUrl.trim()||!description.trim()||!documentDate||busy}><ExternalLink size={15}/>{busy?t('members.detail.saving'):t('members.detail.addLink')}</button>
          </div>}
          {filesState==='loading'?<p className="md-empty">{t('members.detail.filesLoading')}</p>
            :filesState==='failed'?<p className="md-empty">{t('members.detail.filesFailed')}</p>
            :documents.length===0?<p className="md-empty">{t('members.detail.noDocuments')}</p>
            :<div className="md-doc-list">{documents.map((doc)=><article className="md-doc" key={doc.id}>
              <span className="md-doc__icon"><FileText size={19}/></span>
              <div className="md-doc__main"><b>{t(`members.detail.kinds.${doc.kind}`,t('members.detail.kinds.other'))}</b><small>{doc.description}</small><small>{t('members.detail.documentDate')}: {date(doc.documentDate)}</small>{doc.expiresOn&&<small>{t('members.detail.expiry')}: {date(doc.expiresOn)}</small>}</div>
              <a className="as-btn md-open" href={doc.externalUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ExternalLink size={14}/>{t('members.detail.openLink')}</a>
            </article>)}</div>}
          <p className="md-privacy"><ShieldAlert size={15}/>{t('members.detail.externalLinkWarning')}</p>
        </section>
      )}
    </div>
  );
}
