import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Archive, Check, Plus, RotateCcw, TriangleAlert } from 'lucide-react';
import {
  VEHICLE_KINDS,
  getTransportRepository,
  type DriverRow,
  type TransportCapabilities,
  type VehicleKind,
  type VehicleRow,
} from '../../core/transport';
import { formatDate, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './transport.css';

/**
 * The vehicles and the drivers.
 *
 * One screen for both because they are one subject — what the organisation can move children in, and who drives it —
 * and because a driver is never looked at on their own: the question is always "who is taking this bus". A licence
 * that has expired is marked on the row, not left for the trip to discover.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; vehicles: VehicleRow[]; drivers: DriverRow[]; capabilities: TransportCapabilities };

interface VehicleDraft {
  code: string;
  plate: string;
  kind: VehicleKind;
  seats: string;
  note: string;
}

interface DriverDraft {
  name: string;
  phone: string;
  licenceNo: string;
  licenceExpiresOn: string;
  note: string;
}

const EMPTY_VEHICLE: VehicleDraft = { code: '', plate: '', kind: 'bus', seats: '14', note: '' };
const EMPTY_DRIVER: DriverDraft = { name: '', phone: '', licenceNo: '', licenceExpiresOn: '', note: '' };

export function Vehicles() {
  const { t } = useTranslation();
  const repo = getTransportRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [includeInactive, setIncludeInactive] = useState(false);
  const [vehicleDraft, setVehicleDraft] = useState<VehicleDraft>(EMPTY_VEHICLE);
  const [vehicleEditing, setVehicleEditing] = useState<string | null>(null);
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [driverDraft, setDriverDraft] = useState<DriverDraft>(EMPTY_DRIVER);
  const [driverEditing, setDriverEditing] = useState<string | null>(null);
  const [driverOpen, setDriverOpen] = useState(false);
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
    const answers = await guard(() => Promise.all([repo.vehicles(includeInactive), repo.drivers(includeInactive)]), () => setLoad({ kind: 'failed', messageKey: 'transport.states.error', reason: 'error' }));
    if (!answers) return;
    const [vehicles, drivers] = answers;
    if (!vehicles.ok) {
      setLoad({ kind: 'failed', messageKey: vehicles.messageKey, reason: vehicles.reason });
      return;
    }
    setLoad({
      kind: 'ready',
      vehicles: vehicles.data,
      drivers: drivers.ok ? drivers.data : [],
      capabilities: capabilities.data,
    });
  }, [repo, includeInactive]);

  useEffect(() => {
    void read();
  }, [read]);

  const saveVehicle = async () => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveVehicle(
      {
        code: vehicleDraft.code.trim().toUpperCase(),
        plate: vehicleDraft.plate.trim(),
        kind: vehicleDraft.kind,
        seats: Number(vehicleDraft.seats || 0),
        note: vehicleDraft.note.trim() === '' ? null : vehicleDraft.note.trim(),
      },
      vehicleEditing,
    );
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setVehicleOpen(false);
    setVehicleEditing(null);
    setNotice(vehicleEditing === null ? t('transport.notices.vehicleCreated') : t('transport.notices.vehicleUpdated'));
    await read();
  };

  const archiveVehicle = async (vehicle: VehicleRow) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.archiveVehicle(vehicle.vehicleId, vehicle.active);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setNotice(vehicle.active ? t('transport.notices.vehicleArchived') : t('transport.notices.vehicleRestored'));
    await read();
  };

  const saveDriver = async () => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveDriver(
      {
        name: driverDraft.name.trim(),
        phone: driverDraft.phone.trim() === '' ? null : driverDraft.phone.trim(),
        licenceNo: driverDraft.licenceNo.trim() === '' ? null : driverDraft.licenceNo.trim(),
        licenceExpiresOn: driverDraft.licenceExpiresOn === '' ? null : driverDraft.licenceExpiresOn,
        note: driverDraft.note.trim() === '' ? null : driverDraft.note.trim(),
      },
      driverEditing,
    );
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setDriverOpen(false);
    setDriverEditing(null);
    setNotice(driverEditing === null ? t('transport.notices.driverCreated') : t('transport.notices.driverUpdated'));
    await read();
  };

  const archiveDriver = async (driver: DriverRow) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.archiveDriver(driver.driverId, driver.active);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setNotice(driver.active ? t('transport.notices.driverArchived') : t('transport.notices.driverRestored'));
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

  const { vehicles, drivers, capabilities } = load;

  return (
    <div className="tr-page">
      <header>
        <p className="tr-eyebrow">{t('transport.eyebrow')}</p>
        <h1 className="tr-title">{t('transport.vehicles.title')}</h1>
        <p className="tr-sub">{t('transport.vehicles.subtitle')}</p>
      </header>

      {problem && <p className="tr-problem" role="alert">{problem}</p>}
      {notice && <p className="tr-saved"><Check size={14} aria-hidden="true" /><span>{notice}</span></p>}

      <section className="tr-card">
        <div className="tr-bar">
          <h2 className="tr-h2">{t('transport.vehicles.section')}</h2>
          <span className="tr-count">{t('transport.vehicles.count', { count: vehicles.length })}</span>
          <span className="tr-bar__spacer" />
          <label className="as-check">
            <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
            {t('transport.includeInactive')}
          </label>
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" disabled={busy}
              onClick={() => { setVehicleDraft(EMPTY_VEHICLE); setVehicleEditing(null); setVehicleOpen(true); }}>
              <Plus size={14} aria-hidden="true" /> {t('transport.vehicles.new')}
            </button>
          )}
        </div>

        {vehicleOpen && (
          <div className="tr-form">
            <div className="tr-field">
              <label className="tr-label" htmlFor="vh-code">{t('transport.vehicles.fields.code')}</label>
              <input id="vh-code" className="as-input" dir="ltr" value={vehicleDraft.code}
                onChange={(event) => setVehicleDraft({ ...vehicleDraft, code: event.target.value })} />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="vh-plate">{t('transport.vehicles.fields.plate')}</label>
              <input id="vh-plate" className="as-input" dir="ltr" value={vehicleDraft.plate}
                onChange={(event) => setVehicleDraft({ ...vehicleDraft, plate: event.target.value })} />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="vh-kind">{t('transport.vehicles.fields.kind')}</label>
              <select id="vh-kind" className="as-select" value={vehicleDraft.kind}
                onChange={(event) => setVehicleDraft({ ...vehicleDraft, kind: event.target.value as VehicleKind })}>
                {VEHICLE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>{t(`transport.vehicleKind.${kind}`)}</option>
                ))}
              </select>
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="vh-seats">{t('transport.vehicles.fields.seats')}</label>
              <input id="vh-seats" className="as-input" inputMode="numeric" value={vehicleDraft.seats}
                onChange={(event) => setVehicleDraft({ ...vehicleDraft, seats: event.target.value })} />
            </div>
            <div className="tr-field tr-form__wide">
              <label className="tr-label" htmlFor="vh-note">{t('transport.vehicles.fields.note')}</label>
              <input id="vh-note" className="as-input" value={vehicleDraft.note}
                onChange={(event) => setVehicleDraft({ ...vehicleDraft, note: event.target.value })} />
            </div>
            <div className="tr-actions tr-form__wide">
              <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void saveVehicle()}>
                {busy ? t('transport.saving') : t('transport.save')}
              </button>
              <button type="button" className="as-btn" disabled={busy} onClick={() => setVehicleOpen(false)}>
                {t('transport.cancel')}
              </button>
            </div>
          </div>
        )}

        {vehicles.length === 0 ? (
          <p className="tr-empty">{t('transport.vehicles.empty')}</p>
        ) : (
          <table className="tr-table">
            <thead>
              <tr>
                <th scope="col">{t('transport.vehicles.columns.code')}</th>
                <th scope="col">{t('transport.vehicles.columns.plate')}</th>
                <th scope="col">{t('transport.vehicles.columns.kind')}</th>
                <th scope="col">{t('transport.vehicles.columns.seats')}</th>
                <th scope="col">{t('transport.vehicles.columns.trips')}</th>
                <th scope="col">{t('transport.vehicles.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {vehicles.map((vehicle) => (
                <tr key={vehicle.vehicleId}>
                  <td data-label={t('transport.vehicles.columns.code')}>
                    <span className="tr-code" dir="ltr">{vehicle.code}</span>
                    {!vehicle.active && <span className="as-badge as-badge--plain"> {t('transport.inactive')}</span>}
                  </td>
                  <td data-label={t('transport.vehicles.columns.plate')}><span dir="ltr">{vehicle.plate}</span></td>
                  <td data-label={t('transport.vehicles.columns.kind')}>{t(`transport.vehicleKind.${vehicle.kind}`)}</td>
                  <td data-label={t('transport.vehicles.columns.seats')} className="tr-num">{formatNumber(vehicle.seats)}</td>
                  <td data-label={t('transport.vehicles.columns.trips')} className="tr-num">{formatNumber(vehicle.tripCount)}</td>
                  <td data-label={t('transport.vehicles.columns.actions')}>
                    <div className="tr-row-actions">
                      {capabilities.update && (
                        <button type="button" className="as-btn as-btn--sm" disabled={busy}
                          onClick={() => {
                            setVehicleDraft({
                              code: vehicle.code, plate: vehicle.plate, kind: vehicle.kind,
                              seats: String(vehicle.seats), note: vehicle.note ?? '',
                            });
                            setVehicleEditing(vehicle.vehicleId);
                            setVehicleOpen(true);
                          }}>
                          {t('transport.edit')}
                        </button>
                      )}
                      {capabilities.archive && (
                        <button type="button" className="as-btn as-btn--sm" disabled={busy} onClick={() => void archiveVehicle(vehicle)}>
                          {vehicle.active
                            ? <><Archive size={13} aria-hidden="true" /> {t('transport.archive')}</>
                            : <><RotateCcw size={13} aria-hidden="true" /> {t('transport.restore')}</>}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="tr-card">
        <div className="tr-bar">
          <h2 className="tr-h2">{t('transport.drivers.section')}</h2>
          <span className="tr-count">{t('transport.drivers.count', { count: drivers.length })}</span>
          <span className="tr-bar__spacer" />
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" disabled={busy}
              onClick={() => { setDriverDraft(EMPTY_DRIVER); setDriverEditing(null); setDriverOpen(true); }}>
              <Plus size={14} aria-hidden="true" /> {t('transport.drivers.new')}
            </button>
          )}
        </div>

        {driverOpen && (
          <div className="tr-form">
            <div className="tr-field">
              <label className="tr-label" htmlFor="dr-name">{t('transport.drivers.fields.name')}</label>
              <input id="dr-name" className="as-input" value={driverDraft.name}
                onChange={(event) => setDriverDraft({ ...driverDraft, name: event.target.value })} />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="dr-phone">{t('transport.drivers.fields.phone')}</label>
              <input id="dr-phone" className="as-input" dir="ltr" value={driverDraft.phone}
                onChange={(event) => setDriverDraft({ ...driverDraft, phone: event.target.value })} />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="dr-licence">{t('transport.drivers.fields.licence')}</label>
              <input id="dr-licence" className="as-input" dir="ltr" value={driverDraft.licenceNo}
                onChange={(event) => setDriverDraft({ ...driverDraft, licenceNo: event.target.value })} />
            </div>
            <div className="tr-field">
              <span className="tr-label">{t('transport.drivers.fields.licenceExpires')}</span>
              <DateField mode="date" label={t('transport.drivers.fields.licenceExpires')}
                value={driverDraft.licenceExpiresOn}
                onChange={(value) => setDriverDraft({ ...driverDraft, licenceExpiresOn: value })} />
            </div>
            <div className="tr-field tr-form__wide">
              <label className="tr-label" htmlFor="dr-note">{t('transport.drivers.fields.note')}</label>
              <input id="dr-note" className="as-input" value={driverDraft.note}
                onChange={(event) => setDriverDraft({ ...driverDraft, note: event.target.value })} />
            </div>
            <div className="tr-actions tr-form__wide">
              <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void saveDriver()}>
                {busy ? t('transport.saving') : t('transport.save')}
              </button>
              <button type="button" className="as-btn" disabled={busy} onClick={() => setDriverOpen(false)}>
                {t('transport.cancel')}
              </button>
            </div>
          </div>
        )}

        {drivers.length === 0 ? (
          <p className="tr-empty">{t('transport.drivers.empty')}</p>
        ) : (
          <table className="tr-table">
            <thead>
              <tr>
                <th scope="col">{t('transport.drivers.columns.name')}</th>
                <th scope="col">{t('transport.drivers.columns.phone')}</th>
                <th scope="col">{t('transport.drivers.columns.licence')}</th>
                <th scope="col">{t('transport.drivers.columns.expires')}</th>
                <th scope="col">{t('transport.drivers.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((driver) => (
                <tr key={driver.driverId} data-expired={driver.licenceExpired ? 'true' : 'false'}>
                  <td data-label={t('transport.drivers.columns.name')}>
                    <span className="tr-name">{driver.name}</span>
                    {!driver.active && <span className="as-badge as-badge--plain"> {t('transport.inactive')}</span>}
                  </td>
                  <td data-label={t('transport.drivers.columns.phone')}><span dir="ltr">{driver.phone ?? t('transport.none')}</span></td>
                  <td data-label={t('transport.drivers.columns.licence')}><span dir="ltr">{driver.licenceNo ?? t('transport.none')}</span></td>
                  <td data-label={t('transport.drivers.columns.expires')}>
                    {driver.licenceExpiresOn ? formatDate(driver.licenceExpiresOn, 'en') : t('transport.none')}
                    {driver.licenceExpired && (
                      <span className="tr-warn"><TriangleAlert size={12} aria-hidden="true" /> {t('transport.drivers.licenceExpired')}</span>
                    )}
                  </td>
                  <td data-label={t('transport.drivers.columns.actions')}>
                    <div className="tr-row-actions">
                      {capabilities.update && (
                        <button type="button" className="as-btn as-btn--sm" disabled={busy}
                          onClick={() => {
                            setDriverDraft({
                              name: driver.name, phone: driver.phone ?? '', licenceNo: driver.licenceNo ?? '',
                              licenceExpiresOn: driver.licenceExpiresOn ?? '', note: driver.note ?? '',
                            });
                            setDriverEditing(driver.driverId);
                            setDriverOpen(true);
                          }}>
                          {t('transport.edit')}
                        </button>
                      )}
                      {capabilities.archive && (
                        <button type="button" className="as-btn as-btn--sm" disabled={busy} onClick={() => void archiveDriver(driver)}>
                          {driver.active
                            ? <><Archive size={13} aria-hidden="true" /> {t('transport.archive')}</>
                            : <><RotateCcw size={13} aria-hidden="true" /> {t('transport.restore')}</>}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
