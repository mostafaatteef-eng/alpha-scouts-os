import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { BusFront, Check, Plus, TriangleAlert } from 'lucide-react';
import {
  TRIP_STATES,
  getTransportRepository,
  type ActivityOption,
  type DriverRow,
  type RouteRow,
  type TransportCapabilities,
  type TripRow,
  type TripState,
  type VehicleRow,
} from '../../core/transport';
import { formatDateTime, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import { useAreaBase } from '../portalBase';
import './transport.css';

/**
 * The trips.
 *
 * The one number this screen exists for is `seatsLeft`, and it is `null` — not zero — when the trip names no vehicle:
 * «السعة مش معروفة» is a fact, and «0 مقعد» would be a lie that reads as "full". The second is the open-return count:
 * a trip that left with somebody who has no return time says so here, on the row, without opening anything.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; trips: TripRow[]; capabilities: TransportCapabilities; vehicles: VehicleRow[]; drivers: DriverRow[]; routes: RouteRow[]; activities: ActivityOption[] };

interface Draft {
  title: string;
  departsAt: string;
  returnsAt: string;
  activityId: string;
  routeId: string;
  vehicleId: string;
  driverId: string;
  note: string;
}

const EMPTY: Draft = {
  title: '', departsAt: '', returnsAt: '', activityId: '', routeId: '', vehicleId: '', driverId: '', note: '',
};

export function Trips() {
  const { t, i18n } = useTranslation();
  // The trips screen is mounted in both portals; a hardcoded /admin path takes a unit leader out of his own shell.
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const repo = getTransportRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [stateFilter, setStateFilter] = useState<TripState | ''>('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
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
    const answers = await guard(() => Promise.all([
      repo.trips(stateFilter === '' ? null : stateFilter),
      repo.vehicles(false),
      repo.drivers(false),
      repo.routes(false),
      repo.activities(),
    ]), () => setLoad({ kind: 'failed', messageKey: 'transport.states.error', reason: 'error' }));
    if (!answers) return;
    const [trips, vehicles, drivers, routes, activities] = answers;
    if (!trips.ok) {
      setLoad({ kind: 'failed', messageKey: trips.messageKey, reason: trips.reason });
      return;
    }
    setLoad({
      kind: 'ready',
      trips: trips.data,
      capabilities: capabilities.data,
      vehicles: vehicles.ok ? vehicles.data : [],
      drivers: drivers.ok ? drivers.data : [],
      routes: routes.ok ? routes.data : [],
      activities: activities.ok ? activities.data : [],
    });
  }, [repo, stateFilter]);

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

  const startEdit = (trip: TripRow) => {
    setDraft({
      title: trip.title,
      departsAt: trip.departsAt.slice(0, 16),
      returnsAt: trip.returnsAt ? trip.returnsAt.slice(0, 16) : '',
      activityId: trip.activityId ?? '',
      routeId: trip.routeId ?? '',
      vehicleId: trip.vehicleId ?? '',
      driverId: trip.driverId ?? '',
      note: trip.note ?? '',
    });
    setEditing(trip.tripId);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveTrip(
      {
        title: draft.title.trim(),
        departsAt: draft.departsAt ? new Date(draft.departsAt).toISOString() : '',
        returnsAt: draft.returnsAt ? new Date(draft.returnsAt).toISOString() : null,
        activityId: draft.activityId || null,
        routeId: draft.routeId || null,
        vehicleId: draft.vehicleId || null,
        driverId: draft.driverId || null,
        note: draft.note.trim() === '' ? null : draft.note.trim(),
      },
      editing,
    );
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t(`transport.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`));
      return;
    }
    setFormOpen(false);
    setEditing(null);
    setNotice(editing === null ? t('transport.notices.tripCreated') : t('transport.notices.tripUpdated'));
    await read();
  };

  const setState = async (trip: TripRow, state: TripState) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.setTripState(trip.tripId, state);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setNotice(t(`transport.notices.state.${state}`));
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

  const { trips, capabilities, vehicles, drivers, routes, activities } = load;
  const openReturns = trips.reduce((sum, trip) => sum + trip.openReturns, 0);

  return (
    <div className="tr-page">
      <header>
        <p className="tr-eyebrow">{t('transport.eyebrow')}</p>
        <h1 className="tr-title">{t('transport.trips.title')}</h1>
        <p className="tr-sub">{t('transport.trips.subtitle')}</p>
      </header>

      {problem && <p className="tr-problem" role="alert">{problem}</p>}
      {notice && (
        <p className="tr-saved"><Check size={14} aria-hidden="true" /><span>{notice}</span></p>
      )}
      {openReturns > 0 && (
        <p className="tr-alert">
          <TriangleAlert size={14} aria-hidden="true" />
          <span>{t('transport.trips.openReturns', { count: openReturns })}</span>
        </p>
      )}

      <section className="tr-card">
        <div className="tr-bar">
          <span className="tr-count tr-count--strong">{t('transport.trips.count', { count: trips.length })}</span>
          <label className="tr-field tr-field--inline">
            <span className="tr-label">{t('transport.trips.filter')}</span>
            <select
              className="as-select"
              value={stateFilter}
              onChange={(event) => setStateFilter(event.target.value as TripState | '')}
            >
              <option value="">{t('transport.trips.filterAll')}</option>
              {TRIP_STATES.map((state) => (
                <option key={state} value={state}>{t(`transport.state.${state}`)}</option>
              ))}
            </select>
          </label>
          <span className="tr-bar__spacer" />
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={startNew}>
              <Plus size={14} aria-hidden="true" /> {t('transport.trips.new')}
            </button>
          )}
        </div>

        {formOpen && (
          <div className="tr-form" aria-label={editing ? t('transport.trips.editTitle') : t('transport.trips.newTitle')}>
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-title">{t('transport.trips.fields.title')}</label>
              <input id="tr-title" className="as-input" value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            </div>
            <div className="tr-field">
              <span className="tr-label">{t('transport.trips.fields.departsAt')}</span>
              <DateField value={draft.departsAt} onChange={(value) => setDraft({ ...draft, departsAt: value })}
                label={t('transport.trips.fields.departsAt')} />
            </div>
            <div className="tr-field">
              <span className="tr-label">{t('transport.trips.fields.returnsAt')}</span>
              <DateField value={draft.returnsAt} onChange={(value) => setDraft({ ...draft, returnsAt: value })}
                label={t('transport.trips.fields.returnsAt')} hint={t('transport.trips.fields.returnsHint')} />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-activity">{t('transport.trips.fields.activity')}</label>
              <select id="tr-activity" className="as-select" value={draft.activityId}
                onChange={(event) => setDraft({ ...draft, activityId: event.target.value })}>
                <option value="">{t('transport.trips.fields.activityNone')}</option>
                {activities.map((activity) => (
                  <option key={activity.activityId} value={activity.activityId}>{activity.title}</option>
                ))}
              </select>
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-route">{t('transport.trips.fields.route')}</label>
              <select id="tr-route" className="as-select" value={draft.routeId}
                onChange={(event) => setDraft({ ...draft, routeId: event.target.value })}>
                <option value="">{t('transport.trips.fields.routeNone')}</option>
                {routes.map((route) => (
                  <option key={route.routeId} value={route.routeId}>{route.code} · {route.nameAr}</option>
                ))}
              </select>
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-vehicle">{t('transport.trips.fields.vehicle')}</label>
              <select id="tr-vehicle" className="as-select" value={draft.vehicleId}
                onChange={(event) => setDraft({ ...draft, vehicleId: event.target.value })}>
                <option value="">{t('transport.trips.fields.vehicleNone')}</option>
                {vehicles.map((vehicle) => (
                  <option key={vehicle.vehicleId} value={vehicle.vehicleId}>
                    {vehicle.code} · {vehicle.plate} · {t('transport.vehicles.seatsShort', { count: vehicle.seats })}
                  </option>
                ))}
              </select>
              {draft.vehicleId === '' && <span className="tr-hint">{t('transport.trips.fields.vehicleUnknown')}</span>}
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-driver">{t('transport.trips.fields.driver')}</label>
              <select id="tr-driver" className="as-select" value={draft.driverId}
                onChange={(event) => setDraft({ ...draft, driverId: event.target.value })}>
                <option value="">{t('transport.trips.fields.driverNone')}</option>
                {drivers.map((driver) => (
                  <option key={driver.driverId} value={driver.driverId}>
                    {driver.name}{driver.licenceExpired ? ` — ${t('transport.drivers.licenceExpired')}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="tr-field tr-form__wide">
              <label className="tr-label" htmlFor="tr-note">{t('transport.trips.fields.note')}</label>
              <input id="tr-note" className="as-input" value={draft.note}
                onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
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

        {trips.length === 0 ? (
          <p className="tr-empty">{t('transport.trips.empty')}</p>
        ) : (
          <table className="tr-table">
            <thead>
              <tr>
                <th scope="col">{t('transport.trips.columns.trip')}</th>
                <th scope="col">{t('transport.trips.columns.departs')}</th>
                <th scope="col">{t('transport.trips.columns.route')}</th>
                <th scope="col">{t('transport.trips.columns.vehicle')}</th>
                <th scope="col">{t('transport.trips.columns.driver')}</th>
                <th scope="col">{t('transport.trips.columns.seats')}</th>
                <th scope="col">{t('transport.trips.columns.state')}</th>
                <th scope="col">{t('transport.trips.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((trip) => (
                <tr key={trip.tripId} data-open={trip.openReturns > 0 ? 'true' : 'false'}>
                  <td data-label={t('transport.trips.columns.trip')}>
                    <Link className="tr-link" to={`${base}/transport/trips/${trip.tripId}`}>{trip.title}</Link>
                    {trip.activityTitle && <span className="tr-sub-line">{trip.activityTitle}</span>}
                  </td>
                  <td data-label={t('transport.trips.columns.departs')} className="tr-num">
                    {formatDateTime(trip.departsAt, arabic ? 'ar' : 'en')}
                  </td>
                  <td data-label={t('transport.trips.columns.route')}>{trip.routeName ?? t('transport.none')}</td>
                  <td data-label={t('transport.trips.columns.vehicle')}>
                    {trip.vehicleCode
                      ? <span className="tr-code" dir="ltr">{trip.vehicleCode} · {trip.vehiclePlate}</span>
                      : <span className="tr-unknown">{t('transport.trips.noVehicle')}</span>}
                  </td>
                  <td data-label={t('transport.trips.columns.driver')}>
                    {trip.driverName ?? t('transport.none')}
                    {trip.driverLicenceExpired && (
                      <span className="tr-warn"><TriangleAlert size={12} aria-hidden="true" /> {t('transport.drivers.licenceExpired')}</span>
                    )}
                  </td>
                  <td data-label={t('transport.trips.columns.seats')} className="tr-num">
                    {trip.seatsLeft === null
                      ? <span className="tr-unknown">{t('transport.trips.capacityUnknown')}</span>
                      : t('transport.trips.seatsTaken', {
                        taken: formatNumber(trip.participants),
                        total: formatNumber((trip.vehicleSeats ?? 0)),
                      })}
                    {trip.openReturns > 0 && (
                      <span className="tr-warn">
                        <TriangleAlert size={12} aria-hidden="true" />
                        {t('transport.trips.openReturnsShort', { count: trip.openReturns })}
                      </span>
                    )}
                  </td>
                  <td data-label={t('transport.trips.columns.state')}>
                    <span className={`tr-state tr-state--${trip.state}`}>{t(`transport.state.${trip.state}`)}</span>
                  </td>
                  <td data-label={t('transport.trips.columns.actions')}>
                    <div className="tr-row-actions">
                      <Link className="as-btn as-btn--sm" to={`${base}/transport/trips/${trip.tripId}`}>
                        <BusFront size={13} aria-hidden="true" /> {t('transport.trips.manifest')}
                      </Link>
                      {capabilities.update && trip.state !== 'returned' && trip.state !== 'cancelled' && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => startEdit(trip)} disabled={busy}>
                          {t('transport.edit')}
                        </button>
                      )}
                      {capabilities.update && trip.state === 'planned' && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => void setState(trip, 'departed')} disabled={busy}>
                          {t('transport.trips.depart')}
                        </button>
                      )}
                      {capabilities.update && trip.state === 'departed' && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => void setState(trip, 'returned')} disabled={busy}>
                          {t('transport.trips.close')}
                        </button>
                      )}
                      {capabilities.update && (trip.state === 'planned' || trip.state === 'departed') && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => void setState(trip, 'cancelled')} disabled={busy}>
                          {t('transport.trips.cancel')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!capabilities.create && <p className="tr-hint">{t('transport.readOnly')}</p>}
      </section>
    </div>
  );
}
