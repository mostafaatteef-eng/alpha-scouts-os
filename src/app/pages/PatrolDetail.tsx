import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Crown, ShieldAlert, UserMinus, UserPlus } from 'lucide-react';
import {
  getPatrolsRepository,
  type PatrolCandidate,
  type PatrolDetailData,
} from '../../core/patrols';
import { formatNumber } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './patrols.css';

/**
 * One patrol, opened: its leader, its scouts, and the two writes that change them.
 *
 * The rule the owner asked for is drawn rather than enforced here: the leader comes from the patrol's own stage, and
 * the database refuses a leader from another stage (`app.check_subunit_leader`, 0252). Naming a leader also places him
 * in the patrol — the function does that in one transaction — so the screen reloads the patrol after every write and
 * shows what the server stored, never what it hoped for.
 *
 * A patrol with no leader is drawn as a patrol that needs one, not as a field that happens to be empty.
 */
type Load = { kind: 'loading' } | { kind: 'failed'; messageKey: string; reason: string } | { kind: 'ready'; data: PatrolDetailData };

export function PatrolDetail({ previewSubunitId }: { previewSubunitId?: string } = {}) {
  const { t } = useTranslation();
  const base = useAreaBase();
  const { subunitId: routeSubunitId } = useParams();
  // The development preview has no route parameter: it draws this screen over a fixed patrol.
  const subunitId = previewSubunitId ?? routeSubunitId ?? '';
  const repo = getPatrolsRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [candidates, setCandidates] = useState<PatrolCandidate[]>([]);
  const [leaderPick, setLeaderPick] = useState('');
  const [memberPick, setMemberPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'patrols.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.detail(subunitId), () => setLoad({ kind: 'failed', messageKey: 'patrols.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', data: result.data });
    setLeaderPick(result.data.patrol.leaderMemberId ?? '');
  }, [repo, subunitId]);

  useEffect(() => {
    void read();
  }, [read]);

  // The pool a leader is chosen from: the unit's active scouts, with the ones already in this patrol first. Read once
  // the patrol is known, because the patrol carries its unit.
  useEffect(() => {
    if (load.kind !== 'ready' || !load.data.canManage) return;
    let alive = true;
    void repo.candidates(load.data.patrol.unitId).then((result) => {
      if (alive && result.ok) setCandidates(result.data);
    });
    return () => {
      alive = false;
    };
  }, [repo, load]);

  const problemSentence = (code: string): string => {
    const known = ['patrol_not_found', 'patrol_leader_not_in_unit', 'patrol_leader_not_active', 'patrol_leader_wrong_stage', 'patrol_not_in_member_unit', 'patrol_inactive', 'member_not_found', 'forbidden'];
    return known.includes(code) ? t(`patrols.problem.${code}`) : t('patrols.problem.error');
  };

  const run = async (action: () => Promise<{ ok: true } | { ok: false; problem: { code: string } } | { ok: false; reason: 'unknown'; messageKey: string }>) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      if ('problem' in result) setProblem(problemSentence(result.problem.code));
      else setProblem(t(result.messageKey));
      return false;
    }
    setNotice(t('patrols.saved'));
    await read();
    return true;
  };

  if (load.kind === 'loading') return <p className="pt-state">{t('patrols.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="pt-state pt-state--card">
        <h1>{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('patrols.states.goToSignIn')}
          </Link>
        )}
        <Link className="pt-link" to={`${base}/patrols`}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('patrols.detail.back')}
        </Link>
      </div>
    );
  }

  const { patrol, members, memberCount, needsLeader, canManage } = load.data;
  const outside = candidates.filter((candidate) => candidate.subunitId !== patrol.id);

  return (
    <div className="pt-page">
      <header className="pt-head">
        <p className="pt-eyebrow">{t('patrols.detail.eyebrow')}</p>
        <h1 className="pt-title">{patrol.nameAr}</h1>
        <p className="pt-sub">
          <span dir="ltr">{patrol.code}</span>
          <span>{patrol.unitNameAr}</span>
          {patrol.stageNameAr && <span>{t('patrols.list.stage', { name: patrol.stageNameAr })}</span>}
          <span>{t('patrols.detail.count', { have: memberCount, capacity: patrol.capacity })}</span>
          {!patrol.isActive && <span className="pt-chip" data-tone="muted">{t('patrols.list.inactive')}</span>}
        </p>
      </header>

      {problem && <p className="pt-problem">{problem}</p>}
      {notice && (
        <p className="pt-notice">
          <Check size={14} aria-hidden="true" /> {notice}
        </p>
      )}

      <section className="pt-card" aria-label={t('patrols.detail.leader')}>
        <div className="pt-card__head">
          <h2 className="pt-card__title">{t('patrols.detail.leader')}</h2>
        </div>

        {patrol.leaderName ? (
          <p className="pt-leader">
            <Crown size={15} aria-hidden="true" />
            <span className="pt-leader__name">{patrol.leaderName}</span>
          </p>
        ) : (
          <p className="pt-needs">
            <ShieldAlert size={15} aria-hidden="true" /> {t('patrols.detail.needsLeader')}
          </p>
        )}

        {canManage && (
          <>
            <p className="pt-hint">{t('patrols.detail.leaderHint')}</p>
            <div className="pt-inline">
              <label className="pt-field">
                <span className="pt-field__label">{t('patrols.detail.setLeader')}</span>
                <select
                  className="pt-field__input"
                  value={leaderPick}
                  onChange={(event) => setLeaderPick(event.target.value)}
                  disabled={busy}
                >
                  <option value="">{t('patrols.detail.responsibleNone')}</option>
                  {candidates.map((candidate) => (
                    <option key={candidate.memberId} value={candidate.memberId}>
                      {candidate.nameAr} — {candidate.scoutCode}
                      {candidate.subunitNameAr ? ` (${candidate.subunitNameAr})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="as-btn as-btn--primary"
                disabled={busy || leaderPick === '' || leaderPick === (patrol.leaderMemberId ?? '')}
                onClick={() => void run(() => repo.setLeader(patrol.id, leaderPick))}
              >
                {t('patrols.detail.nameLeader')}
              </button>
              {patrol.leaderMemberId && (
                <button
                  type="button"
                  className="as-btn as-btn--sm"
                  disabled={busy}
                  onClick={() => void run(() => repo.setLeader(patrol.id, null))}
                >
                  {t('patrols.detail.clearLeader')}
                </button>
              )}
            </div>
          </>
        )}
        {!canManage && <p className="pt-hint">{t('patrols.detail.readOnly')}</p>}
      </section>

      <section className="pt-card" aria-label={t('patrols.detail.members')}>
        <div className="pt-card__head">
          <h2 className="pt-card__title">{t('patrols.detail.members')}</h2>
          <span className="pt-chip">{t('patrols.list.members', { count: memberCount })}</span>
        </div>

        {members.length === 0 ? (
          <p className="pt-empty">{t('patrols.detail.membersEmpty')}</p>
        ) : (
          <ul className="pt-members">
            {members.map((member) => (
              <li key={member.memberId} className="pt-member">
                <span className="pt-member__name">{member.nameAr}</span>
                <span className="pt-member__code" dir="ltr">{member.scoutCode}</span>
                <span className="pt-member__stage">{member.stageNameAr}</span>
                {member.isLeader && (
                  <span className="pt-chip" data-tone="ok">
                    <Crown size={12} aria-hidden="true" /> {t('patrols.detail.leaderChip')}
                  </span>
                )}
                {canManage && (
                  <button
                    type="button"
                    className="as-btn as-btn--sm pt-member__action"
                    disabled={busy}
                    onClick={() => void run(() => repo.placeMember(member.memberId, null))}
                  >
                    <UserMinus size={13} aria-hidden="true" /> {t('patrols.detail.remove')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canManage && (
          <>
            <p className="pt-hint">{t('patrols.detail.addMemberHint')}</p>
            <div className="pt-inline">
              <label className="pt-field">
                <span className="pt-field__label">{t('patrols.detail.addMember')}</span>
                <select
                  className="pt-field__input"
                  value={memberPick}
                  onChange={(event) => setMemberPick(event.target.value)}
                  disabled={busy || outside.length === 0}
                >
                  <option value="">{outside.length === 0 ? t('patrols.detail.noCandidates') : t('patrols.detail.responsibleNone')}</option>
                  {outside.map((candidate) => (
                    <option key={candidate.memberId} value={candidate.memberId}>
                      {candidate.nameAr} — {candidate.scoutCode}
                      {candidate.subunitNameAr ? ` (${candidate.subunitNameAr})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="as-btn as-btn--primary"
                disabled={busy || memberPick === ''}
                onClick={() =>
                  void run(async () => {
                    const done = await repo.placeMember(memberPick, patrol.id);
                    if (done.ok) setMemberPick('');
                    return done;
                  })
                }
              >
                <UserPlus size={14} aria-hidden="true" /> {t('patrols.detail.add')}
              </button>
            </div>
          </>
        )}
      </section>

      <p className="pt-hint">
        <Link className="pt-link" to={`${base}/patrols`}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('patrols.detail.back')}
        </Link>
      </p>
      {needsLeader && <p className="pt-hint">{t('patrols.detail.needsLeaderHint')}</p>}
    </div>
  );
}
