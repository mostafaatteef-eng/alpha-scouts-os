import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Archive, Check, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { getTransportRepository, type RouteRow, type TransportCapabilities } from '../../core/transport';
import { formatNumber } from '../../core/format';
import './transport.css';

/**
 * The routes, and the stops on each one.
 *
 * A stop is a name and a clock time — there is no live position in this product, by the owner's decision, so nothing
 * here pretends to know where a bus is. The stops are edited inside the route form and saved with it in one call, so
 * the order on the screen is the order that was saved, and a stop somebody is still waiting at cannot be removed
 * without the server saying so.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; routes: RouteRow[]; capabilities: TransportCapabilities };

interface StopDraft {
  stopId: string | null;
  position: number;
  name: string;
  landmark: string;
  pickupAt: string;
}

interface RouteDraft {
  code: string;
  nameAr: string;
  nameEn: string;
  stops: StopDraft[];
}

const EMPTY: RouteDraft = { code: '', nameAr: '', nameEn: '', stops: [{ stopId: null, position: 1, name: '', landmark: '', pickupAt: '07:00' }] };

export function TransportRoutes() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getTransportRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [includeInactive, setIncludeInactive] = useState(false);
  const [draft, setDraft] = useState<RouteDraft>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'transport.states.not_configured', reason: 'not_configured' });
      return;
    }
    const capabilities = await guard(() => repo.capabilities(), () => setLoad({ kind: 'failed', messageKey: 'transport.states.error', reason: 'error' }));
    if (!capabilities) return;;
    if (!capabilities.ok) {
      setLoad({ kind: 'failed', messageKey: capabilities.messageKey, reason: capabilities.reason });
      return;
    }
    if (!capabilities.data.view) {
      setLoad({ kind: 'failed', messageKey: 'transport.states.forbidden', reason: 'forbidden' });
      return;
    }
    const routes = await guard(() => repo.routes(includeInactive), () => setLoad({ kind: 'failed', messageKey: 'transport.states.error', reason: 'error' }));
    if (!routes) return;;
    if (!routes.ok) {
      setLoad({ kind: 'failed', messageKey: routes.messageKey, reason: routes.reason });
      return;
    }
    setLoad({ kind: 'ready', routes: routes.data, capabilities: capabilities.data });
  }, [repo, includeInactive]);

  useEffect(() => {
    void read();
  }, [read]);

  const startNew = () => {
    setDraft(EMPTY);
    setEditing(null);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const startEdit = (route: RouteRow) => {
    setDraft({
      code: route.code,
      nameAr: route.nameAr,
      nameEn: route.nameEn ?? '',
      stops: route.stops.length === 0
        ? [{ stopId: null, position: 1, name: '', landmark: '', pickupAt: '07:00' }]
        : route.stops.map((stop) => ({
          stopId: stop.stopId, position: stop.position, name: stop.name,
          landmark: stop.landmark ?? '', pickupAt: stop.pickupAt,
        })),
    });
    setEditing(route.routeId);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const setStop = (index: number, patch: Partial<StopDraft>) => {
    setDraft({
      ...draft,
      stops: draft.stops.map((stop, at) => (at === index ? { ...stop, ...patch } : stop)),
    });
  };

  const addStop = () => {
    setDraft({
      ...draft,
      stops: [...draft.stops, {
        stopId: null,
        position: draft.stops.length + 1,
        name: '',
        landmark: '',
        pickupAt: draft.stops.length === 0 ? '07:00' : draft.stops[draft.stops.length - 1].pickupAt,
      }],
    });
  };

  const removeStop = (index: number) => {
    setDraft({
      ...draft,
      stops: draft.stops
        .filter((_, at) => at !== index)
        .map((stop, at) => ({ ...stop, position: at + 1 })),
    });
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveRoute(
      {
        code: draft.code.trim().toUpperCase(),
        nameAr: draft.nameAr.trim(),
        nameEn: draft.nameEn.trim() === '' ? null : draft.nameEn.trim(),
        stops: draft.stops
          .filter((stop) => stop.name.trim() !== '')
          .map((stop, index) => ({
            stopId: stop.stopId,
            position: index + 1,
            name: stop.name.trim(),
            landmark: stop.landmark.trim() === '' ? null : stop.landmark.trim(),
            pickupAt: stop.pickupAt,
          })),
      },
      editing,
    );
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setFormOpen(false);
    setEditing(null);
    setNotice(editing === null ? t('transport.notices.routeCreated') : t('transport.notices.routeUpdated'));
    await read();
  };

  const archive = async (route: RouteRow) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.archiveRoute(route.routeId, route.active);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setNotice(route.active ? t('transport.notices.routeArchived') : t('transport.notices.routeRestored'));
    await read();
  };

  if (load.kind === 'loading') return <p className="tr-empty">{t('transport.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="tr-page">
        <h1 className="tr-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">{t('transport.states.goToSignIn')}</Link>
        )}
      </div>
    );
  }

  const { routes, capabilities } = load;

  return (
    <div className="tr-page">
      <header>
        <p className="tr-eyebrow">{t('transport.eyebrow')}</p>
        <h1 className="tr-title">{t('transport.routes.title')}</h1>
        <p className="tr-sub">{t('transport.routes.subtitle')}</p>
      </header>

      {problem && <p className="tr-problem" role="alert">{problem}</p>}
      {notice && <p className="tr-saved"><Check size={14} aria-hidden="true" /><span>{notice}</span></p>}

      <section className="tr-card">
        <div className="tr-bar">
          <span className="tr-count tr-count--strong">{t('transport.routes.count', { count: routes.length })}</span>
          <span className="tr-bar__spacer" />
          <label className="as-check">
            <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
            {t('transport.includeInactive')}
          </label>
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={startNew}>
              <Plus size={14} aria-hidden="true" /> {t('transport.routes.new')}
            </button>
          )}
        </div>

        {formOpen && (
          <div className="tr-form" aria-label={editing ? t('transport.routes.editTitle') : t('transport.routes.newTitle')}>
            <div className="tr-field">
              <label className="tr-label" htmlFor="rt-code">{t('transport.routes.fields.code')}</label>
              <input id="rt-code" className="as-input" dir="ltr" value={draft.code}
                onChange={(event) => setDraft({ ...draft, code: event.target.value })} />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="rt-name">{t('transport.routes.fields.nameAr')}</label>
              <input id="rt-name" className="as-input" value={draft.nameAr}
                onChange={(event) => setDraft({ ...draft, nameAr: event.target.value })} />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="rt-name-en">{t('transport.routes.fields.nameEn')}</label>
              <input id="rt-name-en" className="as-input" dir="ltr" value={draft.nameEn}
                onChange={(event) => setDraft({ ...draft, nameEn: event.target.value })} />
            </div>

            <div className="tr-stops tr-form__wide">
              <div className="tr-stops__head">
                <span className="tr-label">{t('transport.routes.fields.stops')}</span>
                <button type="button" className="as-btn as-btn--sm" onClick={addStop}>
                  <Plus size={13} aria-hidden="true" /> {t('transport.routes.addStop')}
                </button>
              </div>
              {draft.stops.map((stop, index) => (
                <div className="tr-stop-row" key={`${stop.stopId ?? 'new'}-${index}`}>
                  <span className="tr-stop-row__no">{formatNumber(index + 1)}</span>
                  <input
                    className="as-input"
                    aria-label={t('transport.routes.fields.stopName')}
                    placeholder={t('transport.routes.fields.stopName')}
                    value={stop.name}
                    onChange={(event) => setStop(index, { name: event.target.value })}
                  />
                  <input
                    className="as-input"
                    aria-label={t('transport.routes.fields.landmark')}
                    placeholder={t('transport.routes.fields.landmark')}
                    value={stop.landmark}
                    onChange={(event) => setStop(index, { landmark: event.target.value })}
                  />
                  <input
                    className="as-input tr-stop-row__time"
                    dir="ltr"
                    aria-label={t('transport.routes.fields.pickupAt')}
                    value={stop.pickupAt}
                    onChange={(event) => setStop(index, { pickupAt: event.target.value })}
                  />
                  <button
                    type="button"
                    className="as-btn as-btn--sm"
                    aria-label={t('transport.routes.removeStop')}
                    onClick={() => removeStop(index)}
                    disabled={draft.stops.length === 1}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <div className="tr-actions tr-form__wide">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy}>
                {busy ? t('transport.saving') : t('transport.save')}
              </button>
              <button type="button" className="as-btn" disabled={busy}
                onClick={() => { setFormOpen(false); setEditing(null); }}>
                {t('transport.cancel')}
              </button>
            </div>
          </div>
        )}

        {routes.length === 0 ? (
          <p className="tr-empty">{t('transport.routes.empty')}</p>
        ) : (
          <ul className="tr-routes">
            {routes.map((route) => (
              <li key={route.routeId} className="tr-route">
                <div className="tr-route__head">
                  <span className="tr-code" dir="ltr">{route.code}</span>
                  <span className="tr-name">{arabic ? route.nameAr : (route.nameEn ?? route.nameAr)}</span>
                  <span className="tr-count">{t('transport.routes.stopsCount', { count: route.stopCount })}</span>
                  {!route.active && <span className="as-badge as-badge--plain">{t('transport.inactive')}</span>}
                  <span className="tr-bar__spacer" />
                  {capabilities.update && (
                    <button type="button" className="as-btn as-btn--sm" onClick={() => startEdit(route)}>
                      {t('transport.edit')}
                    </button>
                  )}
                  {capabilities.archive && (
                    <button type="button" className="as-btn as-btn--sm" disabled={busy} onClick={() => void archive(route)}>
                      {route.active
                        ? <><Archive size={13} aria-hidden="true" /> {t('transport.archive')}</>
                        : <><RotateCcw size={13} aria-hidden="true" /> {t('transport.restore')}</>}
                    </button>
                  )}
                </div>
                {route.stops.length === 0 ? (
                  <p className="tr-hint">{t('transport.routes.noStops')}</p>
                ) : (
                  <ol className="tr-stops-list">
                    {route.stops.map((stop) => (
                      <li key={stop.stopId}>
                        <span className="tr-stop__time" dir="ltr">{stop.pickupAt}</span>
                        <span>{stop.name}</span>
                        {stop.landmark && <span className="tr-sub-line">{stop.landmark}</span>}
                        {stop.riders > 0 && (
                          <span className="tr-count">{t('transport.routes.riders', { count: stop.riders })}</span>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        )}
        {!capabilities.create && <p className="tr-hint">{t('transport.readOnly')}</p>}
      </section>
    </div>
  );
}
