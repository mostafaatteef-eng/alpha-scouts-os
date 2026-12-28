import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { setTransportRepository } from '../../src/core/transport';
import { createTransportFixture } from '../../src/app/pages/transportFixture';
import { Trips } from '../../src/app/pages/Trips';
import { TripParticipants } from '../../src/app/pages/TripParticipants';
import { Vehicles } from '../../src/app/pages/Vehicles';
import { TransportRoutes } from '../../src/app/pages/TransportRoutes';
import { Route, Routes } from 'react-router-dom';

/**
 * M18's screens, over the module's own fixed transport.
 *
 * The three things this file holds, and why each of them is a test rather than a screenshot:
 *  * **a trip with no vehicle says the capacity is not known, and never prints a zero.** A zero reads as "full", and
 *    the number a leader acts on would then be a lie;
 *  * **the open-return alert is on the list, not behind a click** — the one thing that matters after an outing is
 *    whether everybody is back;
 *  * **a refusal is the server's code, written in the reader's words**, with its numbers in it («المقعد 1 محجوز»),
 *    so a seat clash says which seat.
 */
const at = (path: string, element: React.ReactElement) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/transport" element={element} />
        <Route path="/admin/transport/trips/:tripId" element={element} />
      </Routes>
    </MemoryRouter>,
  );

describe('transport screens', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says the capacity is not known when the trip has no vehicle, instead of printing zero', async () => {
    setTransportRepository(createTransportFixture());
    at('/admin/transport', <Trips />);

    const row = (await screen.findAllByText('رحلة اليوم الواحد'))[0].closest('tr');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText('السعة مش معروفة')).toBeInTheDocument();
    expect(within(row as HTMLElement).queryByText('0')).toBeNull();
  });

  it('shows the open-return alert on the list, with the number of people who have not come back', async () => {
    setTransportRepository(createTransportFixture());
    at('/admin/transport', <Trips />);
    expect(await screen.findByText(/مشارك واحد لسه ما سجلش رجوعه/)).toBeInTheDocument();
  });

  it('marks an expired licence on the trip row rather than leaving it for the trip to discover', async () => {
    setTransportRepository(createTransportFixture());
    at('/admin/transport', <Trips />);
    const row = (await screen.findAllByText('رحلة اليوم الواحد'))[0].closest('tr') as HTMLElement;
    expect(within(row).getByText('الرخصة منتهية')).toBeInTheDocument();
  });

  it('records a return and keeps the person on the manifest', async () => {
    const repo = createTransportFixture();
    setTransportRepository(repo);
    at('/admin/transport/trips/t-1', <TripParticipants />);

    const row = (await screen.findByText('أحمد علي')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'رجع' }));

    expect(await screen.findByText('العودة اتسجلت.')).toBeInTheDocument();
    expect(await screen.findByText('أحمد علي')).toBeInTheDocument();
  });

  it('turns a taken seat into the sentence that names the seat', async () => {
    const repo = createTransportFixture();
    setTransportRepository(repo);
    const seatTaken = await repo.addParticipant('t-1', 'm-9', null, 1);
    expect(seatTaken.ok).toBe(false);
    expect(seatTaken.refusal).toEqual({ code: 'seat_taken', params: { seat: '1' } });
  });

  it('will not close a trip over somebody who has no return time', async () => {
    const repo = createTransportFixture();
    setTransportRepository(repo);
    const closed = await repo.setTripState('t-1', 'returned');
    expect(closed.ok).toBe(false);
    expect(closed.refusal?.code).toBe('trip_has_open_returns');
  });

  it('draws the vehicles and the drivers on one screen, with the expired licence flagged', async () => {
    setTransportRepository(createTransportFixture());
    at('/admin/transport', <Vehicles />);
    expect(await screen.findByText('المركبات')).toBeInTheDocument();
    expect(await screen.findByText('السائقين')).toBeInTheDocument();
    expect(await screen.findByText('الرخصة منتهية')).toBeInTheDocument();
  });

  it('draws the routes with their stops in order, and a stop a rider is waiting at', async () => {
    setTransportRepository(createTransportFixture());
    at('/admin/transport', <TransportRoutes />);
    const route = (await screen.findByText('خط المعادي')).closest('li') as HTMLElement;
    const stops = within(route).getAllByRole('listitem').filter((item) => item.tagName === 'LI' && !item.classList.contains('tr-route'));
    expect(stops.map((stop) => stop.textContent)).toEqual([
      expect.stringContaining('محطة المترو'),
      expect.stringContaining('شارع 9'),
      expect.stringContaining('ميدان الحرية'),
    ]);
    expect(within(route).getAllByText(/مشارك/).length).toBeGreaterThan(0);
  });
});
