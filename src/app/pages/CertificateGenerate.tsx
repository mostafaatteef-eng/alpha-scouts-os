import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Award, Printer } from 'lucide-react';
import {
  CERTIFICATE_KINDS,
  KINDS_WITH_RECORD,
  getCertificateRepository,
  type ActivityOption,
  type CertificateKind,
  type CertificateTemplate,
  type IssueResult,
  type MemberOption,
  type NamedOption,
  type Problem,
  type UnitOption,
} from '../../core/certificates';
import { todayInCairo } from '../../core/service';
import { DateField } from '../components/DateField';
import { useAreaBase } from '../portalBase';
import './certificate-generate.css';

/**
 * Issuing: one design, one subject, one day, and the people it belongs to.
 *
 * The screen collects and the server decides. It does not count what a batch will be, it does not number anything, and
 * it does not guess whether a certificate already exists — the database refuses a duplicate with the serial that
 * already carries that subject, and that refusal is what the person sees.
 *
 * The one thing it does before the server: it will not offer a «rank» certificate with no rank chosen, because the
 * record a certificate names is part of what the certificate is.
 */
type Load<T> = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: T };

export function CertificateGenerate() {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const repo = getCertificateRepository();

  const [designs, setDesigns] = useState<Load<CertificateTemplate[]>>({ kind: 'loading' });
  const [units, setUnits] = useState<Load<UnitOption[]>>({ kind: 'loading' });
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [activities, setActivities] = useState<ActivityOption[]>([]);
  const [ranks, setRanks] = useState<NamedOption[]>([]);
  const [badges, setBadges] = useState<NamedOption[]>([]);

  const [templateId, setTemplateId] = useState('');
  const [kind, setKind] = useState<CertificateKind>('participation');
  const [subject, setSubject] = useState('');
  const [issuedOn, setIssuedOn] = useState(() => todayInCairo());
  const [unitId, setUnitId] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [rankId, setRankId] = useState('');
  const [badgeId, setBadgeId] = useState('');
  const [activityId, setActivityId] = useState('');

  const [problem, setProblem] = useState<Problem | null>(null);
  const [issued, setIssued] = useState<IssueResult | null>(null);
  const [busy, setBusy] = useState(false);

  const readDesigns = useCallback(async () => {
    if (!repo.isConfigured) {
      setDesigns({ kind: 'failed', messageKey: 'certificates.states.notConfigured' });
      return;
    }
    const result = await guard(() => repo.templates(), () => setDesigns({ kind: 'failed', messageKey: 'certificates.states.unknown' }));
    if (!result) return;
    if (!result.ok) {
      setDesigns({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    const active = result.data.filter((design) => design.isActive);
    setDesigns({ kind: 'ready', data: active });
    setTemplateId((current) => (current === '' ? active[0]?.id ?? '' : current));
  }, [repo]);

  const readUnits = useCallback(async () => {
    const result = await guard(() => repo.units(), () => setUnits({ kind: 'failed', messageKey: 'certificates.states.unknown' }));
    if (!result) return;
    if (!result.ok) {
      setUnits({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setUnits({ kind: 'ready', data: result.data });
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void readDesigns();
    void readUnits();
    void (async () => {
      const [acts, rankList, badgeList] = await Promise.all([repo.activities(), repo.ranks(), repo.badges()]);
      if (acts.ok) setActivities(acts.data);
      if (rankList.ok) setRanks(rankList.data);
      if (badgeList.ok) setBadges(badgeList.data);
    })();
  }, [readDesigns, readUnits, repo]);

  useEffect(() => {
    if (!unitId) return;
    void (async () => {
      const result = await repo.members(unitId);
      if (result.ok) {
        setMembers(result.data);
        // The selection belongs to the unit: keeping ids from the previous unit would issue to people who are not on
        // the screen any more.
        setChosen([]);
      } else {
        setMembers([]);
      }
    })();
  }, [repo, unitId]);

  const needsRecord = KINDS_WITH_RECORD.includes(kind);
  const recordMissing =
    (kind === 'rank' && rankId === '') ||
    (kind === 'badge' && badgeId === '') ||
    (kind === 'activity' && activityId === '');

  const canIssue = templateId !== '' && subject.trim() !== '' && chosen.length > 0 && !recordMissing && !busy;

  const allChosen = members.length > 0 && chosen.length === members.length;

  const toggle = (id: string) => {
    setChosen((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  };

  const sentence = (given: Problem) => t(`certificates.problem.${given.code}`, given.params);

  const issue = async () => {
    setBusy(true);
    setProblem(null);
    setIssued(null);
    const result = await repo.issue({
      templateId,
      kind,
      subjectAr: subject.trim(),
      issuedOn,
      memberIds: chosen,
      rankId: kind === 'rank' ? rankId : null,
      badgeId: kind === 'badge' ? badgeId : null,
      activityId: kind === 'activity' ? activityId : null,
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setIssued(result.data);
    setChosen([]);
  };

  const chosenNames = useMemo(
    () => members.filter((member) => chosen.includes(member.id)).map((member) => member.name),
    [members, chosen],
  );

  return (
    <div className="cg-page">
      <header className="cg-head">
        <p className="cg-eyebrow">{t('certificates.eyebrow')}</p>
        <h1 className="cg-title">{t('certificates.generate.title')}</h1>
        <p className="cg-sub">{t('certificates.generate.sub')}</p>
      </header>

      {problem && <p className="cg-problem" role="alert">{sentence(problem)}</p>}

      {issued && (
        <div className="cg-done" role="status">
          <div>
            <strong>{t('certificates.generate.done', { count: issued.count })}</strong>
            <p className="cg-done__serials">
              <bdi dir="ltr">{issued.firstSerial}</bdi>
              {issued.count > 1 && <> — <bdi dir="ltr">{issued.lastSerial}</bdi></>}
            </p>
          </div>
          <div className="cg-done__actions">
            <Link className="as-btn as-btn--primary" to={`${base}/certificates/print/batch/${issued.batchId}`}>
              <Printer size={16} aria-hidden="true" />
              {t('certificates.generate.printNow')}
            </Link>
            <Link className="as-btn" to={`${base}/certificates`}>{t('certificates.generate.toRegister')}</Link>
          </div>
        </div>
      )}

      {designs.kind === 'loading' && <p className="cg-state" role="status">{t('certificates.states.loading')}</p>}

      {designs.kind === 'failed' && (
        <div className="cg-state cg-state--card" role="alert">
          <h2>{t('certificates.generate.unavailable')}</h2>
          <p>{t(designs.messageKey)}</p>
        </div>
      )}

      {designs.kind === 'ready' && designs.data.length === 0 && (
        <div className="cg-state cg-state--card">
          <h2>{t('certificates.generate.noDesigns')}</h2>
          <p>{t('certificates.generate.noDesignsHint')}</p>
          <Link className="as-btn as-btn--primary" to={`${base}/certificates/templates`}>
            {t('certificates.generate.toDesigns')}
          </Link>
        </div>
      )}

      {designs.kind === 'ready' && designs.data.length > 0 && (
        <div className="cg-layout">
          <section className="cg-card">
            <h2 className="cg-card__title">{t('certificates.generate.what')}</h2>
            <div className="cg-grid">
              <label className="cg-field">
                <span>{t('certificates.generate.design')}</span>
                <select className="cg-input" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
                  {designs.data.map((design) => (
                    <option key={design.id} value={design.id}>{design.nameAr}</option>
                  ))}
                </select>
              </label>
              <label className="cg-field">
                <span>{t('certificates.generate.kind')}</span>
                <select className="cg-input" value={kind}
                  onChange={(event) => setKind(event.target.value as CertificateKind)}>
                  {CERTIFICATE_KINDS.map((option) => (
                    <option key={option} value={option}>{t(`certificates.kinds.${option}`)}</option>
                  ))}
                </select>
              </label>
              {kind === 'rank' && (
                <label className="cg-field">
                  <span>{t('certificates.generate.rank')}</span>
                  <select className="cg-input" value={rankId} onChange={(event) => setRankId(event.target.value)}>
                    <option value="">{t('certificates.generate.chooseRank')}</option>
                    {ranks.map((rank) => (
                      <option key={rank.id} value={rank.id}>{rank.nameAr}</option>
                    ))}
                  </select>
                </label>
              )}
              {kind === 'badge' && (
                <label className="cg-field">
                  <span>{t('certificates.generate.badge')}</span>
                  <select className="cg-input" value={badgeId} onChange={(event) => setBadgeId(event.target.value)}>
                    <option value="">{t('certificates.generate.chooseBadge')}</option>
                    {badges.map((badge) => (
                      <option key={badge.id} value={badge.id}>{badge.nameAr}</option>
                    ))}
                  </select>
                </label>
              )}
              {kind === 'activity' && (
                <label className="cg-field">
                  <span>{t('certificates.generate.activity')}</span>
                  <select className="cg-input" value={activityId}
                    onChange={(event) => {
                      setActivityId(event.target.value);
                      const picked = activities.find((activity) => activity.id === event.target.value);
                      if (picked && subject.trim() === '') setSubject(picked.titleAr);
                    }}>
                    <option value="">{t('certificates.generate.chooseActivity')}</option>
                    {activities.map((activity) => (
                      <option key={activity.id} value={activity.id}>{activity.titleAr}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="cg-field cg-field--wide">
                <span>{t('certificates.generate.subject')}</span>
                <input className="cg-input" value={subject} placeholder={t('certificates.generate.subjectPlaceholder')}
                  onChange={(event) => setSubject(event.target.value)} />
              </label>
              {/* The date is drawn by `DateField`, not by the browser: `input[type=date]` prints mm/dd/yyyy in the
                  browser's own language, which is the defect the shared component exists to close. */}
              <div className="cg-field">
                <DateField
                  mode="date"
                  label={t('certificates.generate.date')}
                  value={issuedOn}
                  onChange={setIssuedOn}
                />
              </div>
            </div>
            <p className="cg-hint">{t('certificates.generate.subjectHint')}</p>
          </section>

          <section className="cg-card">
            <div className="cg-card__head">
              <h2 className="cg-card__title">{t('certificates.generate.who')}</h2>
              {units.kind === 'ready' && units.data.length > 0 && (
                <label className="cg-field cg-field--inline">
                  <span>{t('certificates.generate.unit')}</span>
                  <select className="cg-input" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
                    {units.data.map((unit) => (
                      <option key={unit.id} value={unit.id}>{unit.nameAr}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {units.kind === 'failed' && <p className="cg-hint">{t(units.messageKey)}</p>}
            {units.kind === 'ready' && units.data.length === 0 && (
              <p className="cg-hint">{t('certificates.generate.noUnits')}</p>
            )}

            {members.length > 0 && (
              <>
                <div className="cg-selectall">
                  <button type="button" className="cg-chip" aria-pressed={allChosen}
                    onClick={() => setChosen(allChosen ? [] : members.map((member) => member.id))}>
                    {allChosen ? t('certificates.generate.clearAll') : t('certificates.generate.selectAll')}
                  </button>
                  <span className="cg-hint">{t('certificates.generate.chosen', { count: chosen.length })}</span>
                </div>
                <ul className="cg-members">
                  {members.map((member) => (
                    <li key={member.id}>
                      <label className="cg-member">
                        <input type="checkbox" checked={chosen.includes(member.id)} onChange={() => toggle(member.id)} />
                        <span className="cg-member__name">{member.name}</span>
                        <bdi dir="ltr" className="cg-member__code">{member.scoutCode}</bdi>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {units.kind === 'ready' && units.data.length > 0 && members.length === 0 && (
              <p className="cg-hint">{t('certificates.generate.noMembers')}</p>
            )}
          </section>

          <section className="cg-card cg-card--summary">
            <h2 className="cg-card__title">{t('certificates.generate.summary')}</h2>
            <dl className="cg-summary">
              <div><dt>{t('certificates.generate.kind')}</dt><dd>{t(`certificates.kinds.${kind}`)}</dd></div>
              <div><dt>{t('certificates.generate.subject')}</dt><dd>{subject.trim() === '' ? t('certificates.generate.notSet') : subject}</dd></div>
              <div><dt>{t('certificates.generate.date')}</dt><dd><bdi dir="ltr">{issuedOn}</bdi></dd></div>
              <div>
                <dt>{t('certificates.generate.who')}</dt>
                <dd>{chosenNames.length === 0 ? t('certificates.generate.nobody') : t('certificates.generate.chosen', { count: chosenNames.length })}</dd>
              </div>
            </dl>
            {chosenNames.length > 0 && <p className="cg-hint">{chosenNames.join(' · ')}</p>}
            {recordMissing && <p className="cg-problem cg-problem--inline">{t('certificates.generate.recordMissing')}</p>}
            <button type="button" className="as-btn as-btn--primary" disabled={!canIssue} onClick={() => void issue()}>
              <Award size={16} aria-hidden="true" />
              {busy ? t('certificates.generate.busy') : t('certificates.generate.issue')}
            </button>
            <p className="cg-hint">
              {arabic ? t('certificates.generate.numberHint') : t('certificates.generate.numberHint')}
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
