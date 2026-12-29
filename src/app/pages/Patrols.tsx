import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldAlert, Users } from 'lucide-react';
import { getPatrolsRepository, type PatrolListItem, type PatrolUnit } from '../../core/patrols';
import { formatNumber } from '../../core/format';
import { UnitPicker } from '../components/UnitPicker';
import { useAreaBase } from '../portalBase';
import './patrols.css';

/**
 * The patrols of a unit: the entity, its leader and how full it is.
 *
 * A patrol is not a tag on a member — it has a leader of its own, and the leader comes from the patrol's own stage
 * (0252). The list therefore carries the stage on every row, so a screen that showed the patrol without it could not
 * show whether the rule holds.
 */
type UnitsLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; units: PatrolUnit[] };

type ListLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: PatrolListItem[] };

export function Patrols() {
  const { t } = useTranslation();
  const base = useAreaBase();
  const repo = getPatrolsRepository();

  const [units, setUnits] = useState<UnitsLoad>({ kind: 'loading' });
  const [unitId, setUnitId] = useState('');
  const [list, setList] = useState<ListLoad>({ kind: 'loading' });

  const readUnits = useCallback(async () => {
    if (!repo.isConfigured) {
      setUnits({ kind: 'failed', messageKey: 'patrols.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.units(), () => setUnits({ kind: 'failed', messageKey: 'patrols.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setUnits({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setUnits({ kind: 'ready', units: result.data });
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void readUnits();
  }, [readUnits]);

  const readPatrols = useCallback(
    async (unit: string) => {
      if (!unit) return;
      setList({ kind: 'loading' });
      const result = await guard(() => repo.list(unit), () => setList({ kind: 'failed', messageKey: 'patrols.states.error' }));
      if (!result) return;
      if (!result.ok) {
        setList({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setList({ kind: 'ready', rows: result.data });
    },
    [repo],
  );

  useEffect(() => {
    void readPatrols(unitId);
  }, [readPatrols, unitId]);

  if (units.kind === 'loading') return <p className="pt-state">{t('patrols.states.loading')}</p>;
  if (units.kind === 'failed') {
    return (
      <div className="pt-state pt-state--card">
        <h1>{t(units.messageKey)}</h1>
        {units.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('patrols.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }
  if (units.units.length === 0) {
    return (
      <div className="pt-state pt-state--card">
        <h1>{t('patrols.title')}</h1>
        <p className="pt-empty">{t('patrols.list.noUnit')}</p>
      </div>
    );
  }

  const rows = list.kind === 'ready' ? list.rows : [];

  return (
    <div className="pt-page">
      <header className="pt-head">
        <p className="pt-eyebrow">{t('patrols.eyebrow')}</p>
        <h1 className="pt-title">{t('patrols.title')}</h1>
        <p className="pt-hint">{t('patrols.hint')}</p>
      </header>

      <div className="pt-toolbar">
        <UnitPicker label={t('patrols.unit')} units={units.units} value={unitId} onChange={setUnitId} />
      </div>

      {list.kind === 'loading' && <p className="pt-state">{t('patrols.states.loading')}</p>}
      {list.kind === 'failed' && <p className="pt-state pt-state--problem">{t(list.messageKey)}</p>}

      {list.kind === 'ready' && rows.length === 0 && (
        <section className="pt-card">
          <p className="pt-empty">{t('patrols.list.empty')}</p>
          <p className="pt-hint">{t('patrols.list.emptyHint')}</p>
          <Link className="as-btn as-btn--sm" to={`${base}/organization`}>
            {t('patrols.list.goToOrganization')}
          </Link>
        </section>
      )}

      {list.kind === 'ready' && rows.length > 0 && (
        <ul className="pt-list">
          {rows.map((row) => (
            <li key={row.subunitId} className="pt-row" data-leader={row.leaderMemberId ? 'yes' : 'no'}>
              <div className="pt-row__body">
                <span className="pt-row__name">{row.nameAr}</span>
                <span className="pt-row__meta">
                  <span dir="ltr">{row.code}</span>
                  {row.stageNameAr && <span>{t('patrols.list.stage', { name: row.stageNameAr })}</span>}
                  {!row.isActive && <span className="pt-chip" data-tone="muted">{t('patrols.list.inactive')}</span>}
                </span>
              </div>
              <div className="pt-row__facts">
                {row.leaderName ? (
                  <span className="pt-chip" data-tone="ok">
                    {t('patrols.list.leader', { name: row.leaderName })}
                  </span>
                ) : (
                  <span className="pt-chip" data-tone="warn">
                    <ShieldAlert size={12} aria-hidden="true" /> {t('patrols.list.noLeader')}
                  </span>
                )}
                <span className="pt-chip">
                  <Users size={12} aria-hidden="true" /> {t('patrols.list.members', { count: row.memberCount })}
                </span>
                <span className="pt-chip">{t('patrols.list.capacity', { count: row.capacity })}</span>
              </div>
              <Link className="as-btn as-btn--sm" to={`${base}/patrols/${row.subunitId}`}>
                {t('patrols.list.open')}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="pt-hint">
        <Link className="pt-link" to={base}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('patrols.list.back')}
        </Link>
      </p>
    </div>
  );
}
