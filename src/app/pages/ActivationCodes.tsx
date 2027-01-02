import { useCallback, useEffect, useMemo, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { useTranslation } from 'react-i18next';
import { KeyRound, Printer, RotateCcw } from 'lucide-react';
import { formatCode, formatDate, formatNumber } from '../../core/format';
import { getOrgRepository, type OrgUnitRow } from '../../core/org';
import {
  getActivationRepository,
  type ActivationCandidate,
  type IssuedCode,
} from '../../core/activation';
import './activation.css';

type Phase = 'browse' | 'confirm' | 'issued';

interface Slip {
  memberId: string;
  nameAr: string;
  nameEn: string | null;
  scoutCode: string;
  code: string;
  expiresAt: string;
}

const VALID_DAYS = [7, 14, 30] as const;

/**
 * Issuing activation codes, in bulk or for one member.
 *
 * The screen has one job and does it in four steps: choose a scope, see exactly who will get a code and
 * why the others will not, confirm the number, then print. The codes are shown once, on the print
 * sheet, and dropped from memory the moment the operator leaves the sheet — they are not stored in the
 * browser, and there is no "show again" button, because there is nothing to show it from.
 */
export function ActivationCodes() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getActivationRepository();
  const orgRepo = getOrgRepository();

  const [phase, setPhase] = useState<Phase>('browse');
  const [units, setUnits] = useState<OrgUnitRow[]>([]);
  const [orgName, setOrgName] = useState<string>('');
  const [stageId, setStageId] = useState<string | null>(null);
  const [unitId, setUnitId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [rows, setRows] = useState<ActivationCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [validDays, setValidDays] = useState<number>(7);
  const [slips, setSlips] = useState<Slip[]>([]);
  const [busy, setBusy] = useState(false);

  const stages = useMemo(() => {
    const seen = new Map<string, { id: string; nameAr: string; nameEn: string }>();
    for (const u of units) {
      if (!seen.has(u.stageId)) seen.set(u.stageId, { id: u.stageId, nameAr: u.stageNameAr, nameEn: u.stageNameEn });
    }
    return [...seen.values()];
  }, [units]);

  const unitsForStage = useMemo(
    () => (stageId ? units.filter((u) => u.stageId === stageId) : units),
    [units, stageId],
  );

  useEffect(() => {
    let alive = true;
    void orgRepo.load().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setUnits(result.snapshot.rows);
        setOrgName(arabic ? (result.snapshot.organization?.nameAr ?? '') : (result.snapshot.organization?.nameEn ?? ''));
      }
    });
    return () => {
      alive = false;
    };
  }, [orgRepo, arabic]);

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    setProblem(null);
    void repo.candidates({ stageId, unitId, query: applied }).then((result) => {
      if (!alive) return;
      setLoading(false);
      if (!result.ok) {
        setRows([]);
        setProblem(result.messageKey);
        return;
      }
      setRows(result.page.rows);
      // A selection that no longer matches the visible rows would issue a code for someone the
      // operator can no longer see, so the selection is dropped whenever the scope changes.
      setSelected(new Set());
    });
    return () => {
      alive = false;
    };
  }, [repo, stageId, unitId, applied]);

  useEffect(() => load(), [load]);

  const eligible = rows.filter((r) => r.eligible);
  const blocked = rows.filter((r) => !r.eligible);
  // The reasons are counted apart, not added up. A row whose scout already holds his own account and a row whose
  // status never gets a code are both "not eligible", and reporting them as one number is how 26 waiting for a parent
  // and 3 already signed up became a single figure nobody could act on.
  const hasAccount = blocked.filter((r) => r.reason === 'has_account').length;
  const statusBlocked = blocked.length - hasAccount;
  // Age is a fact now, not a refusal (0405). What is worth counting is the row whose age the register cannot say:
  // an unknown age is a gap in the record, and the operator can only fix it if he is told about it.
  const ageUnknown = rows.filter((r) => r.ageYears === null).length;
  const chosen = eligible.filter((r) => selected.has(r.memberId));

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((prev) => (prev.size === eligible.length ? new Set() : new Set(eligible.map((r) => r.memberId))));
  };

  const buildSlips = (codes: IssuedCode[]): Slip[] =>
    codes.map((c) => {
      const member = rows.find((r) => r.memberId === c.memberId);
      return {
        memberId: c.memberId,
        nameAr: member?.nameAr ?? '',
        nameEn: member?.nameEn ?? null,
        scoutCode: member?.scoutCode ?? '',
        code: c.code,
        expiresAt: c.expiresAt,
      };
    });

  const issue = async (memberIds: string[]) => {
    setBusy(true);
    setProblem(null);
    const result = await repo.issue(memberIds, validDays);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.messageKey);
      setPhase('browse');
      return;
    }
    setSlips(buildSlips(result.codes));
    setPhase('issued');
  };

  const leaveSheet = () => {
    // The codes are gone from here on: this is the one place they ever existed.
    setSlips([]);
    setPhase('browse');
    load();
  };

  if (phase === 'issued') {
    return (
      <div className="ac-page ac-page--sheet">
        <div className="ac-sheet-actions">
          <div className="ac-sheet-actions__text">
            <p className="ac-eyebrow">{t('activation.sheet.eyebrow')}</p>
            <h1 className="ac-title">
              <span className="ac-title__gold">{t('activation.sheet.title')}</span>
              <span className="ac-title__sub">{t('activation.sheet.subtitle', { n: slips.length })}</span>
            </h1>
          </div>
          <div className="ac-sheet-actions__buttons">
            <button type="button" className="as-btn as-btn--primary" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" />
              {t('activation.sheet.print')}
            </button>
            <button type="button" className="as-btn" onClick={leaveSheet}>
              <RotateCcw size={16} aria-hidden="true" />
              {t('activation.sheet.done')}
            </button>
          </div>
        </div>

        <ol className="ac-slips">
          {slips.map((s) => (
            <li className="ac-slip" key={s.memberId}>
              <div className="ac-slip__brand">
                <span className="ac-slip__org">{orgName}</span>
                <span className="ac-slip__kind">{t('activation.sheet.kind')}</span>
              </div>
              <div className="ac-slip__name">{arabic ? s.nameAr : (s.nameEn ?? s.nameAr)}</div>
              <div className="ac-slip__row">
                <span className="ac-slip__label">{t('activation.table.code')}</span>
                <bdi className="ac-slip__code">{formatCode(s.scoutCode)}</bdi>
              </div>
              <div className="ac-slip__code-box">
                <span className="ac-slip__label">{t('activation.sheet.codeLabel')}</span>
                <bdi className="ac-slip__secret">{s.code.replace(/(.{4})(.{4})/, '$1-$2')}</bdi>
              </div>
              <div className="ac-slip__row">
                <span className="ac-slip__label">{t('activation.sheet.validUntil')}</span>
                <bdi>{formatDate(s.expiresAt, arabic ? 'ar' : 'en')}</bdi>
              </div>
              <p className="ac-slip__how">{t('activation.sheet.how')}</p>
              <bdi className="ac-slip__url" dir="ltr">/activate</bdi>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div className="ac-page">
      <div className="ac-head">
        <p className="ac-eyebrow">{t('activation.eyebrow')}</p>
        <h1 className="ac-title">
          <span className="ac-title__gold">{t('activation.title')}</span>
          <span className="ac-title__sub">{t('activation.subtitle')}</span>
        </h1>
        <svg className="ac-squiggle" viewBox="0 0 260 12" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M2 8C20 2 32 12 52 6s30-4 48 2 34 3 52-3 32 2 50 5 34 1 56-4"
            fill="none"
            stroke="var(--as-gold)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="ac-toolbar">
        <label className="ac-field">
          <span>{t('activation.filters.stage')}</span>
          <select
            className="as-input"
            value={stageId ?? ''}
            onChange={(e) => {
              setStageId(e.target.value || null);
              setUnitId(null);
            }}
          >
            <option value="">{t('activation.filters.allStages')}</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {arabic ? s.nameAr : s.nameEn}
              </option>
            ))}
          </select>
        </label>

        <label className="ac-field">
          <span>{t('activation.filters.unit')}</span>
          <select className="as-input" value={unitId ?? ''} onChange={(e) => setUnitId(e.target.value || null)}>
            <option value="">{t('activation.filters.allUnits')}</option>
            {unitsForStage.map((u) => (
              <option key={u.unitId} value={u.unitId}>
                {arabic ? u.unitNameAr : u.unitNameEn}
              </option>
            ))}
          </select>
        </label>

        <form
          className="ac-search"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(search);
          }}
        >
          <input
            className="as-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('activation.filters.searchPlaceholder')}
            aria-label={t('activation.filters.searchPlaceholder')}
          />
          <button type="submit" className="as-btn">
            {t('activation.filters.search')}
          </button>
        </form>
      </div>

      {problem && <p className="ac-problem">{t(problem)}</p>}

      <div className="ac-count">
        <b>{formatNumber(eligible.length)}</b>
        <span>{t('activation.count.eligible')}</span>
        {ageUnknown > 0 && (
          <span className="ac-count__note">{t('activation.count.ageUnknown', { n: ageUnknown })}</span>
        )}
        {hasAccount > 0 && (
          <span className="ac-count__note">{t('activation.count.hasAccount', { n: hasAccount })}</span>
        )}
        {statusBlocked > 0 && (
          <span className="ac-count__note">{t('activation.count.blocked', { n: statusBlocked })}</span>
        )}
      </div>

      <div className="ac-card">
        <table className="ac-table">
          <thead>
            <tr>
              <th className="ac-table__check">
                <input
                  type="checkbox"
                  checked={eligible.length > 0 && selected.size === eligible.length}
                  onChange={toggleAll}
                  aria-label={t('activation.table.selectAll')}
                  disabled={eligible.length === 0}
                />
              </th>
              <th>{t('activation.table.name')}</th>
              <th>{t('activation.table.code')}</th>
              <th>{t('activation.table.unit')}</th>
              <th>{t('activation.table.age')}</th>
              <th>{t('activation.table.state')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="ac-table__empty">
                  <SkeletonStack rows={3} label={t('activation.states.loading')} />
                </td>
              </tr>
            )}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={7} className="ac-table__empty">
                  {t('activation.states.empty')}
                </td>
              </tr>
            )}
            {!loading &&
              rows.map((r) => (
                <tr key={r.memberId} className={r.eligible ? undefined : 'is-blocked'}>
                  <td className="ac-table__check">
                    <input
                      className="ac-table__check-box"
                      type="checkbox"
                      checked={selected.has(r.memberId)}
                      onChange={() => toggle(r.memberId)}
                      disabled={!r.eligible}
                      aria-label={r.nameAr}
                    />
                  </td>
                  <td className="ac-table__name">{arabic ? r.nameAr : (r.nameEn ?? r.nameAr)}</td>
                  <td>
                    <bdi className="ac-mono">{formatCode(r.scoutCode)}</bdi>
                  </td>
                  <td>{arabic ? r.unitNameAr : r.unitNameEn}</td>
                  <td className="ac-table__age">
                    {r.ageYears === null ? (
                      <span className="ac-unknown">{t('activation.table.ageUnknown')}</span>
                    ) : (
                      <span dir="ltr">{t('activation.table.years', { n: formatNumber(r.ageYears) })}</span>
                    )}
                    {r.guardianLinked && <span className="ac-guardian">{t('activation.table.guardianLinked')}</span>}
                  </td>
                  <td>
                    {r.eligible ? (
                      r.liveCodeExpiresAt ? (
                        <span className="ac-badge ac-badge--live">
                          {t('activation.table.liveCode', { date: formatDate(r.liveCodeExpiresAt, arabic ? 'ar' : 'en') })}
                        </span>
                      ) : (
                        <span className="ac-badge">{t('activation.table.noCode')}</span>
                      )
                    ) : (
                      <span className="ac-badge ac-badge--off">{r.reason === 'status'
                          ? t('activation.reasons.statusWith', { status: t(`activation.memberStatus.${r.status}`) })
                          : t(`activation.reasons.${r.reason}`)}</span>
                    )}
                  </td>
                  <td className="ac-table__action">
                    {r.eligible && (
                      <button
                        type="button"
                        className="ac-link"
                        disabled={busy}
                        onClick={() => void issue([r.memberId])}
                      >
                        <KeyRound size={14} aria-hidden="true" />
                        {r.liveCodeExpiresAt ? t('activation.table.newCode') : t('activation.table.issueOne')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <div className="ac-bar">
        <span className="ac-bar__count">{t('activation.bar.selected', { n: chosen.length })}</span>
        <label className="ac-field ac-field--inline">
          <span>{t('activation.bar.validFor')}</span>
          <select className="as-input" value={validDays} onChange={(e) => setValidDays(Number(e.target.value))}>
            {VALID_DAYS.map((d) => (
              <option key={d} value={d}>
                {t('activation.bar.days', { n: d })}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="as-btn as-btn--primary"
          disabled={chosen.length === 0 || busy}
          onClick={() => setPhase('confirm')}
        >
          {t('activation.bar.generate')}
        </button>
      </div>

      {phase === 'confirm' && (
        <div className="ac-confirm" role="dialog" aria-modal="true" aria-labelledby="ac-confirm-title">
          <div className="ac-confirm__box">
            <h2 id="ac-confirm-title" className="ac-confirm__title">
              {t('activation.confirm.title', { n: chosen.length })}
            </h2>
            <p className="ac-confirm__body">{t('activation.confirm.body', { days: validDays })}</p>
            <p className="ac-confirm__warn">{t('activation.confirm.warn')}</p>
            <div className="ac-confirm__buttons">
              <button type="button" className="as-btn" onClick={() => setPhase('browse')} disabled={busy}>
                {t('activation.confirm.cancel')}
              </button>
              <button
                type="button"
                className="as-btn as-btn--primary"
                disabled={busy}
                onClick={() => void issue(chosen.map((r) => r.memberId))}
              >
                {busy ? t('activation.confirm.working') : t('activation.confirm.go')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
