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
    setAllowed(memberId ? read.data.can.update : read.data.can.create);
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
