import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, TriangleAlert, UserPlus } from 'lucide-react';
import {
  getTransportRepository,
  type CandidateRow,
  type ParticipantAction,
  type ParticipantRow,
  type TransportCapabilities,
  type TripDetail,
} from '../../core/transport';
import { formatDateTime, formatNumber } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './transport.css';

/**
 * One trip's manifest: who is on it, where they get on, and whether they got on and got back.
 *
 * The screen is the printed sheet's screen. Boarding and returning are buttons with a time written by the server, so
 * the manifest at print time says the same thing as the row — and a person who has travelled is never deleted off the
 * trip, because the record of a child on a bus is not a line to tidy up.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; detail: TripDetail; capabilities: TransportCapabilities };

export function TripParticipants() {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const { tripId = '' } = useParams();
  const repo = getTransportRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [seat, setSeat] = useState('');
  const [stop, setStop] = useState('');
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
    const detail = await guard(() => repo.tripDetail(tripId), () => setLoad({ kind: 'failed', messageKey: 'transport.states.error', reason: 'error' }));
    if (!detail) return;;
    if (!detail.ok) {
      setLoad({ kind: 'failed', messageKey: detail.messageKey, reason: detail.reason });
      return;
    }
    setLoad({ kind: 'ready', detail: detail.data, capabilities: capabilities.data });
  }, [repo, tripId]);

  useEffect(() => {
    void read();
  }, [read]);

  const search = async (text: string) => {
    setQuery(text);
    const result = await repo.candidates(tripId, text);
    setCandidates(result.ok ? result.data : []);
  };

  const add = async (memberId: string) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.addParticipant(
      tripId,
      memberId,
      stop === '' ? null : stop,
      seat.trim() === '' ? null : Number(seat),
    );
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setNotice(t('transport.notices.participantAdded'));
    setSeat('');
    await search(query);
    await read();
  };

  const act = async (participant: ParticipantRow, action: ParticipantAction) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.checkParticipant(participant.participantId, action);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setNotice(t(`transport.notices.participant.${action}`));
    await read();
  };

  const remove = async (participant: ParticipantRow) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.removeParticipant(participant.participantId);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.refusal
        ? t(`transport.problem.${result.refusal.code}`, result.refusal.params)
        : t('transport.states.error'));
      return;
    }
    setNotice(t('transport.notices.participantRemoved'));
    await read();
  };

  if (load.kind === 'loading') return <p className="tr-empty">{t('transport.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="tr-page">
        <h1 className="tr-title">{t(load.messageKey)}</h1>
        <Link className="as-btn" to={`${base}/transport`}>{t('transport.trips.back')}</Link>
      </div>
    );
  }

  const { detail, capabilities } = load;
  const trip = detail.trip;
  const closed = trip.state === 'returned' || trip.state === 'cancelled';
  const openReturns = detail.participants.filter((p) => p.state === 'boarded' && p.returnedAt === null).length;
  const nextSeat = (trip.vehicleSeats ?? 0) > 0
    ? String(Math.min(detail.participants.length + 1, trip.vehicleSeats ?? 0))
    : '';

  return (
    <div className="tr-page">
      <header>
        <Link className="tr-link" to={`${base}/transport`}>
          <ArrowLeft size={14} aria-hidden="true" /> {t('transport.trips.back')}
        </Link>
        <h1 className="tr-title">{trip.title}</h1>
        <p className="tr-sub">
          {formatDateTime(trip.departsAt, arabic ? 'ar' : 'en')}
          {trip.routeName ? ` · ${trip.routeName}` : ''}
          {trip.activityTitle ? ` · ${trip.activityTitle}` : ''}
        </p>
        <p className="tr-meta">
          <span className={`tr-state tr-state--${trip.state}`}>{t(`transport.state.${trip.state}`)}</span>
          <span>
            {trip.vehicleCode
              ? `${trip.vehicleCode} · ${trip.vehiclePlate} · ${t('transport.vehicles.seatsShort', { count: trip.vehicleSeats ?? 0 })}`
              : t('transport.trips.capacityUnknownLong')}
          </span>
          <span>{trip.driverName ?? t('transport.trips.fields.driverNone')}</span>
          {trip.driverPhone && <span dir="ltr">{trip.driverPhone}</span>}
        </p>
      </header>

      {problem && <p className="tr-problem" role="alert">{problem}</p>}
      {notice && <p className="tr-saved"><Check size={14} aria-hidden="true" /><span>{notice}</span></p>}
      {openReturns > 0 && (
        <p className="tr-alert">
          <TriangleAlert size={14} aria-hidden="true" />
          <span>{t('transport.trips.openReturns', { count: openReturns })}</span>
        </p>
      )}

      <section className="tr-card">
        <div className="tr-bar">
          <span className="tr-count tr-count--strong">
            {t('transport.trip.count', { count: detail.participants.length })}
          </span>
          {trip.seatsLeft === null ? (
            <span className="tr-unknown">{t('transport.trips.capacityUnknown')}</span>
          ) : (
            <span className="tr-count">{t('transport.trip.seatsLeft', { count: trip.seatsLeft })}</span>
          )}
          <span className="tr-bar__spacer" />
        </div>

        {capabilities.create && !closed && (
          <div className="tr-add">
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-find">{t('transport.trip.findMember')}</label>
              <input
                id="tr-find"
                className="as-input"
                value={query}
                placeholder={t('transport.trip.findPlaceholder')}
                onChange={(event) => void search(event.target.value)}
              />
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-stop">{t('transport.trip.stop')}</label>
              <select id="tr-stop" className="as-select" value={stop} onChange={(event) => setStop(event.target.value)}>
                <option value="">{t('transport.trip.stopNone')}</option>
                {trip.stops.map((option) => (
                  <option key={option.stopId} value={option.stopId}>
                    {option.position}. {option.name} · {option.pickupAt}
                  </option>
                ))}
              </select>
            </div>
            <div className="tr-field">
              <label className="tr-label" htmlFor="tr-seat">{t('transport.trip.seat')}</label>
              <input
                id="tr-seat"
                className="as-input"
                inputMode="numeric"
                value={seat}
                placeholder={nextSeat}
                onChange={(event) => setSeat(event.target.value)}
              />
            </div>
            <div className="tr-results">
              {query.trim() !== '' && candidates.length === 0 && (
                <p className="tr-hint">{t('transport.trip.noCandidates')}</p>
              )}
              {candidates.map((candidate) => (
                <button
                  key={candidate.memberId}
                  type="button"
                  className="as-btn as-btn--sm tr-candidate"
                  disabled={busy}
                  onClick={() => void add(candidate.memberId)}
                >
                  <UserPlus size={13} aria-hidden="true" />
                  <span>{candidate.label}</span>
                  <span className="tr-code" dir="ltr">{candidate.detail}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {detail.participants.length === 0 ? (
          <p className="tr-empty">{t('transport.trip.empty')}</p>
        ) : (
          <table className="tr-table">
            <thead>
              <tr>
                <th scope="col">{t('transport.trip.columns.seat')}</th>
                <th scope="col">{t('transport.trip.columns.member')}</th>
                <th scope="col">{t('transport.trip.columns.stop')}</th>
                <th scope="col">{t('transport.trip.columns.state')}</th>
                <th scope="col">{t('transport.trip.columns.times')}</th>
                <th scope="col">{t('transport.trip.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {detail.participants.map((participant) => (
                <tr key={participant.participantId} data-state={participant.state}>
                  <td data-label={t('transport.trip.columns.seat')} className="tr-num">
                    {participant.seatNo === null ? '—' : formatNumber(participant.seatNo)}
                  </td>
                  <td data-label={t('transport.trip.columns.member')}>
                    <span className="tr-name">{participant.memberName}</span>
                    <span className="tr-code" dir="ltr">{participant.memberCode}</span>
                    {participant.unitName && <span className="tr-sub-line">{participant.unitName}</span>}
                  </td>
                  <td data-label={t('transport.trip.columns.stop')}>
                    {participant.stopName ?? t('transport.none')}
                  </td>
                  <td data-label={t('transport.trip.columns.state')}>
                    <span className={`tr-state tr-state--${participant.state}`}>
                      {t(`transport.participant.${participant.state}`)}
                    </span>
                  </td>
                  <td data-label={t('transport.trip.columns.times')} className="tr-num">
                    {participant.boardedAt && <span>{t('transport.trip.boardedAt')} {formatDateTime(participant.boardedAt, arabic ? 'ar' : 'en')}</span>}
                    {participant.returnedAt && <span>{t('transport.trip.returnedAt')} {formatDateTime(participant.returnedAt, arabic ? 'ar' : 'en')}</span>}
                    {!participant.boardedAt && !participant.returnedAt && <span className="tr-unknown">—</span>}
                  </td>
                  <td data-label={t('transport.trip.columns.actions')}>
                    <div className="tr-row-actions">
                      {capabilities.board && (participant.state === 'booked' || participant.state === 'absent') && !closed && (
                        <button type="button" className="as-btn as-btn--sm" disabled={busy}
                          onClick={() => void act(participant, 'board')}>
                          {t('transport.trip.board')}
                        </button>
                      )}
                      {capabilities.board && participant.state === 'boarded' && (
                        <button type="button" className="as-btn as-btn--sm as-btn--primary" disabled={busy}
                          onClick={() => void act(participant, 'return')}>
                          {t('transport.trip.return')}
                        </button>
                      )}
                      {capabilities.board && participant.state === 'booked' && !closed && (
                        <button type="button" className="as-btn as-btn--sm" disabled={busy}
                          onClick={() => void act(participant, 'absent')}>
                          {t('transport.trip.absent')}
                        </button>
                      )}
                      {capabilities.update && (participant.state === 'booked' || participant.state === 'absent') && !closed && (
                        <button type="button" className="as-btn as-btn--sm" disabled={busy}
                          onClick={() => void remove(participant)}>
                          {t('transport.trip.remove')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!capabilities.board && <p className="tr-hint">{t('transport.readOnly')}</p>}
      </section>
    </div>
  );
}
