import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Appointments } from '../../src/app/pages/Appointments';
import {
  setAppointmentsRepository,
  type Appointment,
  type AppointmentsRepository,
} from '../../src/core/appointments';
import { setOrgRepository } from '../../src/core/org';
import { NO_ORG_WRITES } from '../../src/core/org/stub';

const renderPage = () =>
  render(
    <MemoryRouter>
      <Appointments />
    </MemoryRouter>,
  );

const appointment = (overrides: Partial<Appointment> = {}): Appointment => ({
  appointmentId: 'ap-1',
  profileId: 'p-1',
  personNameAr: 'أحمد سيد',
  personNameEn: null,
  positionCode: 'UL',
  positionTitleAr: 'قائد وحدة',
  positionTitleEn: null,
  roleCode: 'leader',
  scopeType: 'unit',
  scopeId: 'u1',
  scopeNameAr: 'أشبال النور',
  scopeNameEn: null,
  startsOn: '2026-09-01',
  endsOn: null,
  isActive: true,
  endedReason: null,
  ...overrides,
});

const repo = (rows: Appointment[], canAssign = true, held?: string[]): AppointmentsRepository => ({
  isConfigured: true,
  async load() {
    return {
      ok: true,
      appointments: rows,
      people: [{ profileId: 'p-1', nameAr: 'أحمد سيد', nameEn: null, accountStatus: 'active' }],
      positions: [{ code: 'UL', titleAr: 'قائد وحدة', titleEn: null, roleCode: 'leader', level: 'unit' }],
      canAssign,
      // Phase B: the row asks about its own scope. `held` names the scopes this caller holds; by default
      // every row's scope is held, which is the administrator the earlier tests describe.
      canAssignAt: (scope) => canAssign && (held ? Boolean(scope.id && held.includes(scope.id)) : true),
    };
  },
  async create() {
    return { ok: true };
  },
  async end() {
    return { ok: true };
  },
});

afterEach(() => {
  setAppointmentsRepository(null);
  setOrgRepository(null);
});

describe('appointments screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('lists a live appointment with its person, post, scope and period', async () => {
    setAppointmentsRepository(repo([appointment()]));
    renderPage();
    expect(await screen.findByText('أحمد سيد')).toBeInTheDocument();
    expect(screen.getByText('قائد وحدة')).toBeInTheDocument();
    expect(screen.getByText('أشبال النور')).toBeInTheDocument();
    expect(screen.getByText('نشط')).toBeInTheDocument();
  });

  it('says an appointment is open-ended rather than showing an empty date', async () => {
    setAppointmentsRepository(repo([appointment({ endsOn: null })]));
    renderPage();
    expect(await screen.findByText(/بلا نهاية/)).toBeInTheDocument();
  });

  // ASOS-04-029: `isActive` is false both for a post that has ended and for one that has not begun, and the screen read
  // that false as «منتهي» — so an appointment starting next week announced itself as over. Three states, three words.
  it('says a post that has not begun is upcoming, not ended', async () => {
    const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(Date.now() + 86_400_000));
    setAppointmentsRepository(repo([appointment({ isActive: false, startsOn: tomorrow, endsOn: null, endedReason: null })]));
    renderPage();
    expect(await screen.findByText('قادم')).toBeInTheDocument();
    expect(screen.queryByText('منتهي')).toBeNull();
    expect(screen.queryByRole('button', { name: 'إنهاء' })).toBeNull();
  });

  it('keeps the three states apart on one screen', async () => {
    const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(Date.now() + 86_400_000));
    const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(Date.now() - 86_400_000));
    setAppointmentsRepository(repo([
      appointment({ appointmentId: 'a-up', startsOn: tomorrow, isActive: false, endedReason: null }),
      appointment({ appointmentId: 'a-on', startsOn: yesterday, isActive: true }),
      appointment({ appointmentId: 'a-end', startsOn: yesterday, isActive: false, endsOn: yesterday, endedReason: 'انتهاء' }),
    ]));
    renderPage();
    expect(await screen.findByText('قادم')).toBeInTheDocument();
    expect(screen.getByText('نشط')).toBeInTheDocument();
    expect(screen.getByText('منتهي')).toBeInTheDocument();
  });

  it('marks an ended appointment and keeps it out of the action list', async () => {
    setAppointmentsRepository(repo([appointment({ isActive: false, endsOn: '2026-08-31', endedReason: 'انتهاء' })]));
    renderPage();
    expect(await screen.findByText('منتهي')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'إنهاء' })).toBeNull();
  });

  it('offers the end action only on the rows whose scope the caller holds', async () => {
    // Two posts, two scopes; the caller holds one of them. The action belongs to the row it was granted
    // on, not to the screen.
    const rows = [
      appointment({ appointmentId: 'a-1', scopeType: 'unit', scopeId: 'u-held', scopeNameAr: 'وحدتي' }),
      appointment({ appointmentId: 'a-2', scopeType: 'unit', scopeId: 'u-other', scopeNameAr: 'وحدة تانية' }),
    ];
    setAppointmentsRepository(repo(rows, true, ['u-held']));
    renderPage();

    expect(await screen.findByText('وحدتي')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'إنهاء' })).toHaveLength(1);
  });

  it('offers no create control and says why when the user cannot appoint', async () => {
    setAppointmentsRepository(repo([appointment()], false));
    renderPage();
    expect(await screen.findByText(/عرض فقط/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /تعيين جديد/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'إنهاء' })).toBeNull();
  });

  it('shows an honest empty state when nobody holds a post', async () => {
    setAppointmentsRepository(repo([]));
    renderPage();
    expect(await screen.findByText('مفيش تعيينات بعد')).toBeInTheDocument();
  });
});
