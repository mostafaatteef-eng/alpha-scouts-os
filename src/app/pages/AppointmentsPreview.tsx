import { useEffect, useState } from 'react';
import { Appointments } from './Appointments';
import { setAppointmentsRepository, type Appointment, type AppointmentsRepository } from '../../core/appointments';
import { NO_ORG_WRITES } from '../../core/org/stub';
import { setOrgRepository } from '../../core/org';

/**
 * Development harness for the appointments screen.
 *
 * Fixture data, not a live read. `?viewer=1` renders it without the permission, `?empty=1` with no
 * appointment at all.
 */
const appointment = (overrides: Partial<Appointment> = {}): Appointment => ({
  appointmentId: 'ap-1',
  profileId: 'p-1',
  personNameAr: 'أحمد سيد إبراهيم',
  personNameEn: 'Ahmed Sayed',
  positionCode: 'UL',
  positionTitleAr: 'قائد وحدة',
  positionTitleEn: 'Unit leader',
  roleCode: 'leader',
  scopeType: 'unit',
  scopeId: 'u1',
  scopeNameAr: 'أشبال النور',
  scopeNameEn: 'Light Cubs',
  startsOn: '2026-09-01',
  endsOn: null,
  isActive: true,
  endedReason: null,
  ...overrides,
});

const ROWS: Appointment[] = [
  appointment(),
  appointment({
    appointmentId: 'ap-2',
    profileId: 'p-2',
    personNameAr: 'منى سعيد',
    personNameEn: 'Mona Said',
    positionCode: 'GSL',
    positionTitleAr: 'قائد عام',
    positionTitleEn: 'Group Scout Leader',
    roleCode: 'admin',
    scopeType: 'organization',
    scopeId: null,
    scopeNameAr: null,
    scopeNameEn: null,
    startsOn: '2026-01-15',
  }),
  appointment({
    appointmentId: 'ap-3',
    profileId: 'p-3',
    personNameAr: 'يوسف طارق',
    personNameEn: 'Youssef Tarek',
    scopeType: 'section',
    scopeId: 'sec-kashafa',
    scopeNameAr: 'قطاع الكشافة',
    scopeNameEn: 'Scouts section',
    startsOn: '2025-09-01',
    endsOn: '2026-08-31',
    isActive: false,
    endedReason: 'انتهاء الدورة السنوية',
  }),
];

const repository = (opts: { rows: Appointment[]; canAssign: boolean; positions?: boolean }): AppointmentsRepository => ({
  isConfigured: true,
  async load() {
    return {
      ok: true,
      appointments: opts.rows,
      people: [
        { profileId: 'p-1', nameAr: 'أحمد سيد إبراهيم', nameEn: 'Ahmed Sayed', accountStatus: 'active' },
        { profileId: 'p-2', nameAr: 'منى سعيد', nameEn: 'Mona Said', accountStatus: 'active' },
        { profileId: 'p-3', nameAr: 'يوسف طارق', nameEn: 'Youssef Tarek', accountStatus: 'active' },
      ],
      positions:
        opts.positions === false
          ? []
          : [
              { code: 'GSL', titleAr: 'قائد عام', titleEn: 'Group Scout Leader', roleCode: 'admin', level: 'organization' },
              { code: 'UL', titleAr: 'قائد وحدة', titleEn: 'Unit leader', roleCode: 'leader', level: 'unit' },
            ],
      canAssign: opts.canAssign,
      // The harness models the scoped answer: a viewer holds nothing, an assigner holds every node it draws.
      canAssignAt: (scope) => opts.canAssign && (scope.type === 'unit' || scope.type === 'section' || scope.type === 'organization'),
    };
  },
  async create() {
    return { ok: true };
  },
  async end() {
    return { ok: true };
  },
});

export function AppointmentsPreview() {
  const [ready, setReady] = useState(false);
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const viewer = params.get('viewer') === '1';
  const empty = params.get('empty') === '1';
  // `?nopositions=1` is the state the live database is actually in: no post catalogue at all.
  const noPositions = params.get('nopositions') === '1';

  useEffect(() => {
    setAppointmentsRepository(repository({ rows: empty ? [] : ROWS, canAssign: !viewer, positions: !noPositions }));
    setOrgRepository({
      isConfigured: true,
      load: async () => ({ ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' }),
      ...NO_ORG_WRITES,
      async chart() {
        return {
          ok: true,
          chart: {
            organization: { id: 'org', nameAr: 'مجموعات ألفا الكشفية', nameEn: 'Alpha Scouts' },
            sections: [
              {
                sectionId: 'sec-ashbal', code: 'SEC-A', nameAr: 'قطاع الأشبال', nameEn: 'Cubs', active: true,
                units: [
                  {
                    unitId: 'u1', code: 'AS-1', nameAr: 'أشبال النور', nameEn: 'Light Cubs',
                    stageId: 'st', stageNameAr: 'الأشبال', stageNameEn: 'Cubs',
                    capacity: 24, active: true, members: 18, subunits: 3, leaderAr: null, leaderEn: null,
                  },
                ],
              },
            ],
          },
          capabilities: { canCreate: true, canArchive: true, canAssign: true, canUpdate: true, archive: () => true, assign: () => true, update: () => true },
        };
      },
    });
    setReady(true);
    return () => {
      setAppointmentsRepository(null);
      setOrgRepository(null);
    };
  }, [viewer, empty]);

  return ready ? <Appointments /> : null;
}
