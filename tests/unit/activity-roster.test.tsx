import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ActivityRoster } from '../../src/app/pages/ActivityRoster';
import { setRosterRepository, type RosterHeader, type RosterRow, type RosterRepository } from '../../src/core/activities/roster';

/**
 * The activity roster.
 *
 * What is checked is what the screen would otherwise get wrong quietly: a member the database refuses is shown with its
 * reason and no button; a full activity comes back `waitlisted` and the screen says so instead of pretending he was
 * registered; and every write is followed by a fresh read rather than by the screen editing its own copy.
 */

const header = (over: Partial<RosterHeader> = {}): RosterHeader => ({
  activityId: 'act-1', titleAr: 'رحلة الوحدة', status: 'open', startsAt: '2027-01-05T09:00:00Z', endsAt: null,
  location: 'مركز التدريب', capacity: 2, registered: 1, waitlisted: 0, remaining: 1, unitNameAr: 'فرقة أ', ...over,
});

const row = (over: Partial<RosterRow> = {}): RosterRow => ({
  memberId: 'm-1', scoutCode: 'AS-2026-0142', name: 'أحمد علي', unitNameAr: 'فرقة أ', stageNameAr: 'شبل',
  registrationState: null, registeredAt: null, allowed: true, blockedCode: null, ...over,
});

function fake(over: { rows?: RosterRow[]; register?: RosterRepository['register'] } = {}) {
  const repo: RosterRepository = {
    isConfigured: true,
    header: vi.fn(async () => ({ ok: true as const, data: header() })),
    roster: vi.fn(async () => ({ ok: true as const, data: over.rows ?? [] })),
    register: over.register ?? vi.fn(async () => ({ ok: true as const, data: 'registered' })),
    unregister: vi.fn(async () => ({ ok: true as const, data: 'cancelled' })),
  };
  setRosterRepository(repo);
  return repo;
}

const renderScreen = () => render(
  <MemoryRouter initialEntries={['/admin/activities/act-1/roster']}>
    <Routes><Route path="/admin/activities/:activityId/roster" element={<ActivityRoster />} /></Routes>
  </MemoryRouter>,
);

beforeAll(async () => { await initI18n(); });
afterEach(() => { setRosterRepository(null); vi.clearAllMocks(); });

describe('the activity roster', () => {
  it('puts the members already on the list apart from the ones who may be added', async () => {
    fake({ rows: [row({ memberId: 'm-1', name: 'أحمد علي', registrationState: 'registered' }), row({ memberId: 'm-2', name: 'منى سيد' })] });
    renderScreen();
    await waitFor(() => expect(screen.getByText('رحلة الوحدة')).toBeTruthy());
    expect(screen.getByText('أحمد علي')).toBeTruthy();
    expect(screen.getByText('منى سيد')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /سجّله/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /شيله/ })).toHaveLength(1);
  });

  it('shows the database refusal with its reason and offers no button for it', async () => {
    fake({ rows: [row({ memberId: 'm-3', name: 'سارة محمد', allowed: false, blockedCode: 'member_out_of_unit' })] });
    renderScreen();
    await waitFor(() => expect(screen.getByText('سارة محمد')).toBeTruthy());
    expect(screen.getByText('هو في وحدة تانية.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /سجّله/ })).toBeNull();
  });

  it('registers, says the activity is full when the database waitlists him, and reads the list again', async () => {
    const register = vi.fn(async () => ({ ok: true as const, data: 'waitlisted' }));
    const repo = fake({ rows: [row({ memberId: 'm-2', name: 'منى سيد' })], register });
    renderScreen();
    await waitFor(() => expect(screen.getByText('منى سيد')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /سجّله/ }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('act-1', 'm-2'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('قائمة الانتظار'));
    await waitFor(() => expect(repo.roster).toHaveBeenCalledTimes(2));
  });

  it('writes a refusal instead of a false success', async () => {
    fake({
      rows: [row({ memberId: 'm-2', name: 'منى سيد' })],
      register: vi.fn(async () => ({ ok: false as const, reason: 'forbidden' as const, messageKey: 'activities.roster.states.forbidden' })),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText('منى سيد')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /سجّله/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });
});
