import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Check, HeartPulse, UserPlus } from 'lucide-react';
import {
  EMPTY_MEMBER,
  PROBLEM_FIELD,
  getMemberRepository,
  type MemberFormValues,
  type MemberProblem,
  type MemberRecord,
  type MemberStructure,
} from '../../core/members/form';
import { formatDate, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import { getHealthRepository } from '../../core/health';
import { getAppointmentsRepository, type Position, type ScopeType } from '../../core/appointments';
import { getLeadersRepository } from '../../core/appointments/leader';
import { getOrgRepository } from '../../core/org';
import { AdmissionForm } from './AdmissionForm';
import { useAreaBase } from '../portalBase';
import './member-form.css';
import { guard } from '../guard';

const STATUSES = ['applicant', 'active', 'suspended', 'alumni', 'withdrawn'] as const;

/**
 * One member, added or edited.
 *
 * The order on the screen is the order the database checks: who the person is, where they sit in the structure, then
 * the guardian. Every refusal comes back from the server as a code, and this screen turns it into a sentence under the
 * field it belongs to — so the rule lives in one place and the wording in another, and neither needs the other to change.
 */
export function MemberForm() {
  const { t } = useTranslation();
  const base = useAreaBase();
  const { memberId = null } = useParams();
  const navigate = useNavigate();
  const repo = getMemberRepository();

  const [values, setValues] = useState<MemberFormValues>(EMPTY_MEMBER);
  const [record, setRecord] = useState<MemberRecord | null>(null);
  const [structure, setStructure] = useState<MemberStructure>({ stages: [], units: [] });
  const [allowed, setAllowed] = useState(true);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<MemberProblem | null>(null);
  const [saved, setSaved] = useState<{ scoutCode: string; created: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // Creating is two different acts in one screen: a scout enters the registry through an application, a leader enters it
  // with the post that gives him authority. The choice is only on the create screen — an existing person's kind is not
  // something a form changes.
  //
  // A scout is no longer written by this form: `public.members_save` has refused creation since 0283
  // (`member_creation_via_admission`), because a member row comes from an approved admission. So the «عضو» shape opens
  // the admission form itself — one submit into the same queue the office approves from — instead of collecting fields
  // that the server would refuse. In the administration portal the two shapes are two tabs of «إضافة», so the choice
  // card is not drawn there.
  const adminMount = base === '/admin';
  const [personType, setPersonType] = useState<'member' | 'leader'>(memberId ? 'member' : adminMount ? 'leader' : 'member');
  const [leader, setLeader] = useState({
    fullName: '',
    phone: '',
    positionCode: '',
    scopeType: 'unit' as ScopeType,
    scopeId: '',
    startsOn: new Date().toISOString().slice(0, 10),
    endsOn: '',
    reason: '',
  });
  const [posts, setPosts] = useState<Position[]>([]);
  const [canAssignAt, setCanAssignAt] = useState<(scope: { type: string; id: string | null }) => boolean>(() => () => false);
  const [nodes, setNodes] = useState<{ sections: { id: string; nameAr: string }[]; units: { id: string; nameAr: string; sectionId: string }[] }>({ sections: [], units: [] });
  const [leaderProblem, setLeaderProblem] = useState<string | null>(null);
  const [leaderDone, setLeaderDone] = useState<{ loginCode: string; password: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const read = await guard(() => repo.read(memberId), () => { setProblem({ code: 'unknown', params: {} }); setLoading(false); });
    if (!read) return;
    if (!read.ok) {
      setProblem({ code: read.reason, params: {} });
      setLoading(false);
      return;
    }
    setStructure(read.data.structure);
    // An edit is gated by the registry's own update rule. Creation is not gated here any more: each shape asks its own
    // door (the leaders routine for a leader, `record_admission` for a scout), and that door's refusal is the sentence
    // the person reads — a second gate on this screen would only say «no» before the real reason was asked for.
    setAllowed(memberId ? read.data.can.update : true);
    if (read.data.member) {
      setRecord(read.data.member);
      const { member_id: _id, scout_code: _code, ...rest } = read.data.member;
      setValues(rest);
    } else {
      const first = read.data.structure.stages[0];
      setValues({ ...EMPTY_MEMBER, stage_id: first?.id ?? '' });
    }
    setLoading(false);
  }, [memberId, repo]);

  useEffect(() => {
    void load();
  }, [load]);

  // M17: the way into the member's medical record. It is offered only when the health module's own door says this
  // account may read it (`app.health_capabilities`, 0105) — a link that opens a refusal teaches the person the product
  // is broken rather than a permission they do not hold.
  const [healthView, setHealthView] = useState(false);
  useEffect(() => {
    if (!memberId) {
      setHealthView(false);
      return;
    }
    let alive = true;
    void getHealthRepository()
      .capabilities()
      .then((result) => {
        if (alive) setHealthView(result.ok && result.data.view);
      })
      .catch(() => {
        if (alive) setHealthView(false);
      });
    return () => {
      alive = false;
    };
  }, [memberId]);

  // The post catalogue and the nodes it can sit on come from the same two reads the appointments screen makes, so the
  // two screens cannot offer different posts or different scopes.
  useEffect(() => {
    if (memberId || personType !== 'leader') return;
    let alive = true;
    void getAppointmentsRepository()
      .load(false)
      .then((result) => {
        if (!alive || !result.ok) return;
        setPosts(result.positions);
        setCanAssignAt(() => (scope: { type: string; id: string | null }) => result.canAssignAt(scope));
      })
      .catch(() => undefined);
    void getOrgRepository()
      .chart()
      .then((result) => {
        if (!alive || !result.ok) return;
        setNodes({
          sections: result.chart.sections.filter((s) => s.active).map((s) => ({ id: s.sectionId, nameAr: s.nameAr })),
          units: result.chart.sections
            .filter((s) => s.active)
            .flatMap((s) => s.units.filter((u) => u.active).map((u) => ({ id: u.unitId, nameAr: u.nameAr, sectionId: s.sectionId }))),
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [memberId, personType]);

  const set = <K extends keyof MemberFormValues>(key: K, value: MemberFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setProblem(null);
    setSaved(null);
  };

  /** The units the chosen stage admits. A unit belongs to one stage; showing the others would offer a refusal. */
  const units = useMemo(
    () => (values.stage_id ? structure.units.filter((unit) => unit.stage_id === values.stage_id) : []),
    [structure.units, values.stage_id],
  );

  const problemFor = (key: keyof MemberFormValues) =>
    problem && PROBLEM_FIELD[problem.code] === key ? problemSentence(problem) : null;

  function problemSentence(given: MemberProblem) {
    const params: Record<string, string> = {};
    for (const [name, value] of Object.entries(given.params ?? {})) {
      params[name] = value ?? t('members.form.emptyValue');
    }
    return t(`members.form.problem.${given.code}`, params);
  }

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    const result = await repo.save(values, memberId);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setSaved({ scoutCode: result.data.scoutCode, created: result.data.created });
    if (result.data.created) {
      navigate(`/admin/members/${result.data.memberId}/edit`, { replace: true });
    } else {
      setRecord((current) => (current ? { ...current, ...values } : current));
    }
  };

  const submitLeader = async () => {
    const post = posts.find((p) => p.code === leader.positionCode);
    if (!post || leader.fullName.trim() === '') {
      setLeaderProblem(t('members.form.leaderIncomplete'));
      return;
    }
    setBusy(true);
    setLeaderProblem(null);
    const result = await getLeadersRepository().create({
      fullName: leader.fullName.trim(),
      phone: leader.phone.trim() === '' ? null : leader.phone.trim(),
      role: post.roleCode,
      positionCode: post.code,
      scopeType: leader.scopeType,
      scopeId: leader.scopeType === 'organization' ? null : leader.scopeId,
      startsOn: leader.startsOn,
      endsOn: leader.endsOn || null,
      reason: leader.reason,
    });
    setBusy(false);
    if (!result.ok) {
      // The database's own sentence names what to change; a translation of it would be a guess.
      setLeaderProblem(result.message.startsWith('leaders.') ? t(result.message) : result.message);
      return;
    }
    setLeaderDone({ loginCode: result.loginCode, password: result.password });
  };

  const field = (key: keyof MemberFormValues) => (
    <p className={`mf-problem${problemFor(key) ? ' is-on' : ''}`} role={problemFor(key) ? 'alert' : undefined}>
      {problemFor(key) ?? '\u00a0'}
    </p>
  );

  if (!loading && !allowed) {
    return (
      <div className="mf-page">
        <header className="mf-head">
          <p className="mf-eyebrow">{t('nav.members')}</p>
          <h1 className="mf-title">{memberId ? t('members.form.editTitle') : t('members.form.newTitle')}</h1>
        </header>
        <p className="mf-warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />{' '}
          {t(memberId ? 'members.form.noUpdatePermission' : 'members.form.noCreatePermission')}
        </p>
        <Link className="as-btn" to={`${base}/members`}>
          {t('members.form.cancel')}
        </Link>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mf-page">
        <p className="mf-hint">{t('members.form.loading')}</p>
      </div>
    );
  }

  const general = problem && !PROBLEM_FIELD[problem.code] ? problemSentence(problem) : null;

  /**
   * The kind of person being added.
   *
   * A scout and a leader are not two screens: they are one act — a person enters the organisation — with two shapes.
   * A scout fills the member fields. A leader fills his name and phone and picks the post that gives him authority, and
   * one submit writes the account and the post together (0409), because an account with no post can sign in and do
   * nothing, and a post with no account is a name on a chart.
   */
  const typeCard = (
    <section className="mf-card" aria-label={t('members.form.type')}>
      <h2 className="mf-card__title">{t('members.form.type')}</h2>
      <div className="mf-type" role="radiogroup" aria-label={t('members.form.type')}>
        {!adminMount && <label className="mf-type__option">
          <input className="mf-type__input" type="radio" name="person-type" value="member" checked={personType === 'member'} onChange={() => { setPersonType('member'); setLeaderProblem(null); setLeaderDone(null); }} />
          <span className="mf-type__name">{t('members.form.typeMember')}</span>
          <span className="mf-type__hint">{t('members.form.typeMemberHint')}</span>
        </label>}
        <label className="mf-type__option">
          <input className="mf-type__input" type="radio" name="person-type" value="leader" checked={personType === 'leader'} onChange={() => { setPersonType('leader'); setProblem(null); setSaved(null); }} />
          <span className="mf-type__name">{t('members.form.typeLeader')}</span>
          <span className="mf-type__hint">{t('members.form.typeLeaderHint')}</span>
        </label>
      </div>
    </section>
  );

  if (!memberId && personType === 'member') {
    return (
      <div className="mf-page">
        {typeCard}
        <AdmissionForm confirm base={base} />
      </div>
    );
  }

  if (!memberId) {
    const outOfScope = leader.scopeType !== 'organization' && leader.scopeId !== '' && !canAssignAt({ type: leader.scopeType, id: leader.scopeId });
    return (
      <div className="mf-page">
        <header className="mf-head">
          <p className="mf-eyebrow">{t('nav.members')}</p>
          <h1 className="mf-title">
            <UserPlus size={22} aria-hidden="true" /> {t('members.form.newTitle')}
          </h1>
          <p className="mf-sub">{t('members.form.typeLeaderHint')}</p>
        </header>

        {typeCard}

        {leaderDone ? (
          <section className="mf-card" aria-label={t('members.form.leaderDone')}>
            <h2 className="mf-card__title">
              <Check size={16} aria-hidden="true" /> {t('members.form.leaderDone')}
            </h2>
            <p className="mf-hint">{t('members.form.leaderDoneHint')}</p>
            <p className="mf-stamp">
              {t('members.form.leaderCode')}: <bdi dir="ltr">{leaderDone.loginCode}</bdi>
            </p>
            <p className="mf-stamp">
              {t('members.form.leaderPassword')}: <bdi dir="ltr">{leaderDone.password}</bdi>
            </p>
            <p className="mf-hint">{t('members.form.leaderPasswordHint')}</p>
            <div className="mf-actions">
              <Link className="as-btn" to={`${base}/members`}>
                {t('members.form.cancel')}
              </Link>
            </div>
          </section>
        ) : (
          <section className="mf-card" aria-label={t('members.form.leader')}>
            <h2 className="mf-card__title">{t('members.form.leader')}</h2>
            <div className="mf-grid">
              <label className="mf-field mf-field--required">
                <span>{t('members.form.leaderName')}</span>
                <input className="mf-field__input" required aria-required="true" value={leader.fullName} onChange={(e) => { setLeader({ ...leader, fullName: e.target.value }); setLeaderProblem(null); }} autoComplete="off" />
              </label>
              <label className="mf-field">
                <span>{t('members.form.leaderPhone')}</span>
                <input className="mf-field__input" dir="ltr" inputMode="tel" value={leader.phone} onChange={(e) => setLeader({ ...leader, phone: e.target.value })} autoComplete="off" />
              </label>
              <label className="mf-field mf-field--required">
                <span>{t('members.form.leaderPost')}</span>
                <select className="mf-field__input" required aria-required="true" value={leader.positionCode} onChange={(e) => { setLeader({ ...leader, positionCode: e.target.value }); setLeaderProblem(null); }}>
                  <option value="">{t('members.form.choose')}</option>
                  {posts.map((post) => (
                    <option key={post.code} value={post.code}>
                      {post.titleAr ?? post.code}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mf-field mf-field--required">
                <span>{t('members.form.leaderScope')}</span>
                <select className="mf-field__input" value={leader.scopeType} onChange={(e) => setLeader({ ...leader, scopeType: e.target.value as ScopeType, scopeId: '' })}>
                  <option value="organization">{t('appointments.scope.organization')}</option>
                  <option value="section">{t('appointments.scope.section')}</option>
                  <option value="unit">{t('appointments.scope.unit')}</option>
                </select>
              </label>
              {leader.scopeType !== 'organization' && (
                <label className="mf-field mf-field--required">
                  <span>{leader.scopeType === 'section' ? t('appointments.form.section') : t('appointments.form.unit')}</span>
                  <select className="mf-field__input" required aria-required="true" value={leader.scopeId} onChange={(e) => { setLeader({ ...leader, scopeId: e.target.value }); setLeaderProblem(null); }}>
                    <option value="">{t('members.form.choose')}</option>
                    {(leader.scopeType === 'section' ? nodes.sections : nodes.units).map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.nameAr}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="mf-field">
                <DateField mode="date" required label={t('members.form.leaderStarts')} value={leader.startsOn} onChange={(next) => setLeader({ ...leader, startsOn: next })} />
              </div>
              <div className="mf-field">
                <DateField mode="date" label={t('members.form.leaderEnds')} value={leader.endsOn} onChange={(next) => setLeader({ ...leader, endsOn: next })} />
              </div>
              <label className="mf-field mf-field--wide">
                <span>{t('members.form.leaderReason')}</span>
                <input className="mf-field__input" value={leader.reason} onChange={(e) => setLeader({ ...leader, reason: e.target.value })} autoComplete="off" />
              </label>
            </div>
            {posts.length === 0 && <p className="mf-hint">{t('members.form.leaderNoPosts')}</p>}
            {outOfScope && (
              <p className="mf-warn" role="alert">
                <AlertTriangle size={16} aria-hidden="true" /> {t('members.form.leaderOutOfScope')}
              </p>
            )}
            {leaderProblem && (
              <p className="mf-warn" role="alert">
                <AlertTriangle size={16} aria-hidden="true" /> {leaderProblem}
              </p>
            )}
            <div className="mf-actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void submitLeader()} disabled={busy || outOfScope}>
                {busy ? t('members.form.leaderSaving') : t('members.form.leaderSave')}
              </button>
              <Link className="as-btn" to={`${base}/members`}>
                {t('members.form.cancel')}
              </Link>
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="mf-page">
      <header className="mf-head">
        <p className="mf-eyebrow">{t('nav.members')}</p>
        <h1 className="mf-title">
          <UserPlus size={22} aria-hidden="true" /> {memberId ? t('members.form.editTitle') : t('members.form.newTitle')}
        </h1>
        <p className="mf-sub">
          {record
            ? t('members.form.editSub', { code: record.scout_code })
            : t('members.form.newSub')}
        </p>
      </header>

      {!memberId && typeCard}

      {memberId && healthView ? (
        <p>
          <Link className="as-btn" to={`/admin/health/member/${memberId}`}>
            <HeartPulse size={15} aria-hidden="true" /> {t('health.record.open')}
          </Link>
        </p>
      ) : null}

      {saved && (
        <p className="mf-ok" role="status">
          <Check size={16} aria-hidden="true" />
          {saved.created
            ? t('members.form.created', { code: saved.scoutCode })
            : t('members.form.updated', { code: saved.scoutCode })}
        </p>
      )}

      {general && (
        <p className="mf-warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" /> {general}
        </p>
      )}

      <section className="mf-card" aria-label={t('members.form.who')}>
        <h2 className="mf-card__title">{t('members.form.who')}</h2>
        <p className="mf-hint">{t('members.form.fullNameHint')}</p>
        <div className="mf-grid">
          <label className="mf-field mf-field--required">
            <span>{t('members.form.firstNameAr')}</span>
            <input className="mf-field__input" required aria-required="true" value={values.first_name_ar} onChange={(e) => set('first_name_ar', e.target.value)} autoComplete="off" />
            {field('first_name_ar')}
          </label>
          <label className="mf-field mf-field--required">
            <span>{t('members.form.fatherNameAr')}</span>
            <input className="mf-field__input" required aria-required="true" value={values.father_name_ar} onChange={(e) => set('father_name_ar', e.target.value)} autoComplete="off" />
            {field('father_name_ar')}
          </label>
          <label className="mf-field mf-field--required">
            <span>{t('members.form.grandfatherNameAr')}</span>
            <input className="mf-field__input" required aria-required="true" value={values.grandfather_name_ar} onChange={(e) => set('grandfather_name_ar', e.target.value)} autoComplete="off" />
            {field('grandfather_name_ar')}
          </label>
          <label className="mf-field mf-field--required">
            <span>{t('members.form.lastNameAr')}</span>
            <input className="mf-field__input" required aria-required="true" value={values.last_name_ar} onChange={(e) => set('last_name_ar', e.target.value)} autoComplete="off" />
            {field('last_name_ar')}
          </label>
          <label className="mf-field">
            <span>{t('members.form.firstNameEn')}</span>
            <input className="mf-field__input" dir="ltr" value={values.first_name_en} onChange={(e) => set('first_name_en', e.target.value)} autoComplete="off" />
          </label>
          <label className="mf-field">
            <span>{t('members.form.fatherNameEn')}</span>
            <input className="mf-field__input" dir="ltr" value={values.father_name_en} onChange={(e) => set('father_name_en', e.target.value)} autoComplete="off" />
          </label>
          <label className="mf-field">
            <span>{t('members.form.grandfatherNameEn')}</span>
            <input className="mf-field__input" dir="ltr" value={values.grandfather_name_en} onChange={(e) => set('grandfather_name_en', e.target.value)} autoComplete="off" />
          </label>
          <label className="mf-field">
            <span>{t('members.form.lastNameEn')}</span>
            <input className="mf-field__input" dir="ltr" value={values.last_name_en} onChange={(e) => set('last_name_en', e.target.value)} autoComplete="off" />
          </label>
          <label className="mf-field mf-field--required">
            <span>{t('members.form.gender')}</span>
            <select className="mf-field__input" value={values.gender} onChange={(e) => set('gender', e.target.value as 'male' | 'female')}>
              <option value="male">{t('org.gender.male')}</option>
              <option value="female">{t('org.gender.female')}</option>
            </select>
            {field('gender')}
          </label>
          <div className="mf-field">
            <DateField
              mode="date"
              required
              label={t('members.form.birthDate')}
              value={values.birth_date}
              onChange={(next) => set('birth_date', next)}
            />
            {field('birth_date')}
          </div>
          <label className="mf-field">
            <span>{t('members.form.school')}</span>
            <input className="mf-field__input" value={values.school} onChange={(e) => set('school', e.target.value)} autoComplete="off" />
          </label>
          <label className="mf-field">
            <span>{t('members.form.status')}</span>
            <select className="mf-field__input" value={values.status} onChange={(e) => set('status', e.target.value)}>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {t(`import.status.${status}`)}
                </option>
              ))}
            </select>
            {field('status')}
          </label>
        </div>
      </section>

      <section className="mf-card" aria-label={t('members.form.where')}>
        <h2 className="mf-card__title">{t('members.form.where')}</h2>
        <div className="mf-grid">
          <label className="mf-field mf-field--required">
            <span>{t('members.form.stage')}</span>
            <select
              value={values.stage_id}
              onChange={(e) => {
                const stage = e.target.value;
                setValues((current) => {
                  const stillValid = structure.units.some((unit) => unit.id === current.unit_id && unit.stage_id === stage);
                  return { ...current, stage_id: stage, unit_id: stillValid ? current.unit_id : '' };
                });
                setProblem(null);
                setSaved(null);
              }}
            >
              <option value="">{t('members.form.choose')}</option>
              {structure.stages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name_ar}
                </option>
              ))}
            </select>
            {field('stage_id')}
          </label>
          <label className="mf-field mf-field--required">
            <span>{t('members.form.unit')}</span>
            <select className="mf-field__input" value={values.unit_id} disabled={!values.stage_id} onChange={(e) => set('unit_id', e.target.value)}>
              <option value="">{t('members.form.choose')}</option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name_ar} — {unit.section_name_ar} ({formatNumber(unit.active_members)}/{formatNumber(unit.capacity)})
                </option>
              ))}
            </select>
            {field('unit_id')}
          </label>
          <div className="mf-field">
            <DateField
              mode="date"
              label={t('members.form.joinedOn')}
              value={values.joined_on}
              onChange={(next) => set('joined_on', next)}
            />
            {field('joined_on')}
          </div>
        </div>
        {units.length === 0 && <p className="mf-hint">{t('members.form.noUnits')}</p>}
        {/* Moving a scout is a decision about his record, so the screen says what happens when it is made: both sides
            are written to the trail (0414), and earned badges stay where they were earned. */}
        {memberId && <p className="mf-hint">{t('members.form.moveHint')}</p>}
      </section>

      <section className="mf-card" aria-label={t('members.form.guardian')}>
        <h2 className="mf-card__title">{t('members.form.guardian')}</h2>
        <p className="mf-hint">{t('members.form.guardianHint')}</p>
        <div className="mf-grid">
          <label className="mf-field">
            <span>{t('members.form.guardianName')}</span>
            <input className="mf-field__input" value={values.guardian_name} onChange={(e) => set('guardian_name', e.target.value)} autoComplete="off" />
            {field('guardian_name')}
          </label>
          <label className="mf-field">
            <span>{t('members.form.guardianPhone')}</span>
            <input className="mf-field__input" dir="ltr" inputMode="tel" value={values.guardian_phone} onChange={(e) => set('guardian_phone', e.target.value)} autoComplete="off" />
            {field('guardian_phone')}
          </label>
          <label className="mf-field">
            <span>{t('members.form.guardianRelation')}</span>
            <input className="mf-field__input" value={values.guardian_relation} onChange={(e) => set('guardian_relation', e.target.value)} autoComplete="off" />
            {field('guardian_relation')}
          </label>
          <label className="mf-field">
            <span>{t('members.form.guardianEmail')}</span>
            <input className="mf-field__input" dir="ltr" type="email" value={values.guardian_email} onChange={(e) => set('guardian_email', e.target.value)} autoComplete="off" />
          </label>
        </div>
      </section>

      <section className="mf-card" aria-label={t('members.form.notes')}>
        <label className="mf-field mf-field--wide">
          <span>{t('members.form.notes')}</span>
          <textarea className="mf-field__input mf-field__input--area" rows={3} value={values.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
      </section>

      <div className="mf-actions">
        <button type="button" className="as-btn as-btn--primary" onClick={() => void submit()} disabled={busy}>
          {busy ? t('members.form.saving') : memberId ? t('members.form.save') : t('members.form.create')}
        </button>
        <Link className="as-btn" to={`${base}/members`}>
          {t('members.form.cancel')}
        </Link>
        {record && <span className="mf-stamp">{t('members.form.number', { code: record.scout_code })}</span>}
        {record?.joined_on && (
          <span className="mf-stamp">{t('members.form.joined', { date: formatDate(record.joined_on) })}</span>
        )}
      </div>
    </div>
  );
}
