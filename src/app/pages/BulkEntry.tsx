import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Layers, Link2, ShieldCheck, Stethoscope, Wallet, UserPlus } from 'lucide-react';
import { getBulkRepository, type BulkResult, type MissingGuardian } from '../../core/bulk';
import { getMembersRepository, type MemberRow } from '../../core/members';
import { getOrgRepository, type OrgUnitRow } from '../../core/org';
import { formatNumber } from '../../core/format';
import './bulk.css';

/**
 * The bulk entry screen: many members, one submit.
 *
 * Four rules this screen keeps:
 *
 *  * **the server decides, not the screen.** Every batch is sent whole and the database refuses it whole. The screen
 *    never filters the batch down to the rows it believes are valid, because a screen that filters is a screen whose
 *    rules drift from the server's, and the drift is invisible until it has written the wrong rows.
 *  * **a refusal names the row.** The database raises a code and the position of the row it refused; the screen says
 *    which row and why, so the office fixes one line instead of re-entering forty.
 *  * **nothing says «تم» unless the server said so.** A failed batch leaves the selection as it was.
 *  * **a member with no guardian is a fact, not an error.** The list is on the screen, with the bulk link beside it,
 *    because a guardian link is what the missing-guardian panel is about — the reason is shown, not guessed.
 *
 * The consent surface was withdrawn on 2026-12-28 with the rest of the consent system: four surfaces, not five.
 */
type Surface = 'guardians' | 'unit' | 'health' | 'subscription';
type Load<T> = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; data: T };

const SURFACES: { key: Surface; icon: ReactNode; labelKey: string; needs: 'unit' | 'guardian' | 'health' | 'plan' }[] = [
  { key: 'guardians', icon: <UserPlus size={16} />, labelKey: 'bulk.surface.guardians', needs: 'guardian' },
  { key: 'unit', icon: <Layers size={16} />, labelKey: 'bulk.surface.unit', needs: 'unit' },
  { key: 'health', icon: <Stethoscope size={16} />, labelKey: 'bulk.surface.health', needs: 'health' },
  { key: 'subscription', icon: <Wallet size={16} />, labelKey: 'bulk.surface.subscription', needs: 'plan' },
];

export function BulkEntry() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getBulkRepository();
  const membersRepo = getMembersRepository();

  const [surface, setSurface] = useState<Surface>('guardians');
  const [units, setUnits] = useState<OrgUnitRow[]>([]);
  const [unitId, setUnitId] = useState('');
  const [members, setMembers] = useState<Load<MemberRow[]>>({ kind: 'loading' });
  const [missing, setMissing] = useState<Load<MissingGuardian[]>>({ kind: 'loading' });
  const [picked, setPicked] = useState<string[]>([]);
  const [relation, setRelation] = useState('ولي أمر');
  const [guardianName, setGuardianName] = useState('');
  const [textVersion, setTextVersion] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ kind: 'applied'; count: number } | { kind: 'refused'; message: string; row: number | null } | null>(null);

  const readUnits = useCallback(async () => {
    const result = await guard(() => getOrgRepository().load(), () => setMembers({ kind: 'failed', messageKey: 'bulk.states.failed' }));
    if (!result) return;;
    if (!result.ok) { setMembers({ kind: 'failed', messageKey: 'bulk.states.failed' }); return; }
    const placed = result.snapshot.rows.filter((unit) => unit.active && !unit.synthetic);
    setUnits(placed);
    setUnitId((current) => (current === '' ? placed[0]?.unitId ?? '' : current));
  }, []);

  const readMissing = useCallback(async (unit: string) => {
    setMissing({ kind: 'loading' });
    const result = await guard(() => repo.missingGuardians(unit || null), () => setMissing({ kind: 'failed', messageKey: 'bulk.states.failed' }));
    if (!result) return;
    setMissing(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  const readMembers = useCallback(async (unit: string) => {
    if (!unit) return;
    setMembers({ kind: 'loading' });
    const result = await guard(() => membersRepo.search({ unitId: unit, limit: 200, offset: 0 }), () => setMembers({ kind: 'failed', messageKey: 'bulk.states.failed' }));
    if (!result) return;
    setMembers(result.ok ? { kind: 'ready', data: result.page.rows } : { kind: 'failed', messageKey: 'bulk.states.failed' });
  }, [membersRepo]);

  useEffect(() => { void readUnits(); }, [readUnits]);
  useEffect(() => { void readMembers(unitId); void readMissing(unitId); }, [readMembers, readMissing, unitId]);

  const rows = members.kind === 'ready' ? members.data : [];
  const unitName = useMemo(
    () => units.find((unit) => unit.unitId === unitId)?.[arabic ? 'unitNameAr' : 'unitNameEn'] ?? '',
    [units, unitId, arabic],
  );

  const toggle = (id: string) =>
    setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  const show = (result: BulkResult<{ applied: number }>) => {
    if (result.ok) { setOutcome({ kind: 'applied', count: result.data.applied }); setPicked([]); return; }
    const row = result.row ?? null;
    const message = t(result.messageKey);
    setOutcome({ kind: 'refused', message, row });
  };

  const submit = async () => {
    if (picked.length === 0) return;
    setBusy(true);
    setOutcome(null);
    try {
      if (surface === 'unit') show(await repo.assignUnit(unitId, picked));
      else if (surface === 'guardians') show(await repo.createGuardians(picked.map((member) => ({ member, name: guardianName, relation }))));
      else if (surface === 'health') show(await repo.upsertHealth(picked.map((member) => ({ member, allergies: textVersion }))));
      else show(await repo.subscribe(textVersion, picked));
    } catch {
      setOutcome({ kind: 'refused', message: t('bulk.problem.failed'), row: null });
    } finally {
      setBusy(false);
      void readMissing(unitId);
    }
  };

  const needs = SURFACES.find((s) => s.key === surface)?.needs;
  const ready = picked.length > 0
    && (needs !== 'guardian' || guardianName.trim() !== '')
    && ((needs !== 'health' && needs !== 'plan') || textVersion.trim() !== '');

  return (
    <div className="bulk">
      <header className="bulk__head">
        <h1 className="bulk__title">{t('bulk.title')}</h1>
        <p className="bulk__subtitle">{t('bulk.subtitle')}</p>
      </header>

      <div className="bulk__surfaces" role="tablist" aria-label={t('bulk.surfacesLabel')}>
        {SURFACES.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={surface === item.key}
            className={`bulk__surface${surface === item.key ? ' is-active' : ''}`}
            onClick={() => { setSurface(item.key); setOutcome(null); }}
          >
            {item.icon}
            <span>{t(item.labelKey)}</span>
          </button>
        ))}
      </div>

      <section className="bulk__panel" aria-label={t('bulk.panelLabel')}>
        <label className="bulk__field">
          <span>{t('bulk.unit')}</span>
          <select className="as-input" value={unitId} onChange={(event) => { setUnitId(event.target.value); setPicked([]); setOutcome(null); }}>
            {units.map((unit) => (
              <option key={unit.unitId} value={unit.unitId}>
                {unit.synthetic ? t('bulk.noUnit') : arabic ? unit.unitNameAr : unit.unitNameEn}
              </option>
            ))}
          </select>
          {/* The pool has a name of its own on this screen: the unit's own name says where a member is filed, not what
              happens to them when nobody has filed them yet. */}
          <span className="as-xs as-muted">{t('bulk.noUnitNote')}</span>
        </label>

        {needs === 'guardian' && (
          <label className="bulk__field">
            <span>{t('bulk.guardianName')}</span>
            <input className="as-input" value={guardianName} onChange={(event) => setGuardianName(event.target.value)} />
          </label>
        )}
        {(needs === 'health' || needs === 'plan') && (
          <label className="bulk__field">
            <span>{t(`bulk.target.${needs}`)}</span>
            <input className="as-input" value={textVersion} onChange={(event) => setTextVersion(event.target.value)} />
          </label>
        )}

        <div className="bulk__list" role="group" aria-label={t('bulk.membersLabel')}>
          {members.kind === 'loading' && <p className="bulk__state">{t('bulk.states.loading')}</p>}
          {members.kind === 'failed' && <p className="bulk__state">{t(members.messageKey)}</p>}
          {members.kind === 'ready' && rows.length === 0 && <p className="bulk__state">{t('bulk.states.emptyUnit')}</p>}
          {rows.map((row) => (
            <label key={row.memberId} className="bulk__row">
              <input type="checkbox" checked={picked.includes(row.memberId)} onChange={() => toggle(row.memberId)} />
              <span className="bulk__name">{arabic ? row.nameAr : row.nameEn ?? row.nameAr}</span>
              <span className="bulk__code">{row.scoutCode}</span>
            </label>
          ))}
        </div>

        <div className="bulk__actions">
          <span className="bulk__count">{t('bulk.picked', { count: picked.length })}</span>
          <button type="button" className="as-btn as-btn--primary" disabled={!ready || busy} onClick={() => void submit()}>
            {busy ? t('bulk.submitting') : t('bulk.submit')}
          </button>
        </div>

        {outcome?.kind === 'applied' && (
          <p className="bulk__ok" role="status">{t('bulk.applied', { count: outcome.count })}</p>
        )}
        {outcome?.kind === 'refused' && (
          <p className="bulk__refused" role="alert">
            {outcome.row !== null ? t('bulk.refusedRow', { row: formatNumber(outcome.row), reason: outcome.message }) : outcome.message}
          </p>
        )}
      </section>

      <section className="bulk__panel" aria-label={t('bulk.missing.title')}>
        <h2 className="bulk__panelTitle">{t('bulk.missing.title')}</h2>
        <p className="bulk__panelNote">{t('bulk.missing.note')}</p>
        {missing.kind === 'loading' && <p className="bulk__state">{t('bulk.states.loading')}</p>}
        {missing.kind === 'failed' && <p className="bulk__state">{t(missing.messageKey)}</p>}
        {missing.kind === 'ready' && missing.data.length === 0 && <p className="bulk__state">{t('bulk.missing.none')}</p>}
        {missing.kind === 'ready' && missing.data.length > 0 && (
          <>
            <ul className="bulk__missing">
              {missing.data.map((row) => (
                <li key={row.memberId}>
                  <span>{row.fullNameAr}</span>
                  <span className="bulk__code">{row.scoutCode}</span>
                  <span className="bulk__stage">{row.stageNameAr}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="as-btn as-btn--ghost"
              onClick={() => { setSurface('guardians'); setPicked(missing.data.map((row) => row.memberId)); setOutcome(null); }}
            >
              <Link2 size={14} /> {t('bulk.missing.bulkLink', { count: missing.data.length })}
            </button>
          </>
        )}
      </section>

      <p className="bulk__foot">{t('bulk.foot', { unit: unitName })}</p>
    </div>
  );
}
