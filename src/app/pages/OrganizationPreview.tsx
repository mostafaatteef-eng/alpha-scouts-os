import { useEffect, useState } from 'react';
import { Organization } from './Organization';
import { setOrgRepository, type ChartResult, type OrgRepository } from '../../core/org';

/**
 * Development harness for the organisation chart.
 *
 * Fixture data, not a live read: the chart needs a signed-in session and a server. Every screenshot
 * taken from this page is a harness screenshot. `?viewer=1` renders it read-only, the way a person
 * without the structure permissions sees it.
 */
const allow = () => true;
const ADMIN_CAPS = { canCreate: true, canArchive: true, canAssign: true, canUpdate: true, archive: allow, assign: allow, update: allow };
const deny = () => false;
const VIEWER_CAPS = { canCreate: false, canArchive: false, canAssign: false, canUpdate: false, archive: deny, assign: deny, update: deny };

const CHART: ChartResult = {
  ok: true,
  chart: {
    organization: { id: 'org', nameAr: 'مجموعات ألفا الكشفية والإرشادية', nameEn: 'Alpha Scouts and Guides' },
    sections: [
      {
        sectionId: 'sec-ashbal',
        code: 'SEC-ASHBAL',
        nameAr: 'قطاع الأشبال',
        nameEn: 'Cubs',
        active: true,
        units: [
          {
            unitId: 'u1', code: 'AS-1', nameAr: 'أشبال النور', nameEn: 'Light Cubs',
            stageId: 'st-ashbal', stageNameAr: 'الأشبال', stageNameEn: 'Cubs',
            capacity: 24, active: true, members: 18, subunits: 3,
            leaderAr: 'أحمد سيد إبراهيم', leaderEn: 'Ahmed Sayed',
          },
          {
            unitId: 'u2', code: 'AS-2', nameAr: 'أشبال الفجر', nameEn: 'Dawn Cubs',
            stageId: 'st-ashbal', stageNameAr: 'الأشبال', stageNameEn: 'Cubs',
            capacity: 24, active: true, members: 24, subunits: 3,
            leaderAr: 'منى سعيد', leaderEn: 'Mona Said',
          },
        ],
      },
      {
        sectionId: 'sec-kashafa',
        code: 'SEC-KASHAFA',
        nameAr: 'قطاع الكشافة',
        nameEn: 'Scouts',
        active: true,
        units: [
          {
            unitId: 'u3', code: 'KS-1', nameAr: 'كشافة الفجر', nameEn: 'Dawn Scouts',
            stageId: 'st-kashafa', stageNameAr: 'الكشافة', stageNameEn: 'Scouts',
            capacity: 30, active: true, members: 21, subunits: 4,
            leaderAr: 'يوسف طارق', leaderEn: 'Youssef Tarek',
          },
          {
            unitId: 'u4', code: 'KS-2', nameAr: 'كشافة النيل', nameEn: 'Nile Scouts',
            stageId: 'st-kashafa', stageNameAr: 'الكشافة', stageNameEn: 'Scouts',
            capacity: 30, active: true, members: 9, subunits: 2,
            leaderAr: null, leaderEn: null,
          },
        ],
      },
      {
        sectionId: 'sec-zahrat',
        code: 'SEC-ZAHRAT',
        nameAr: 'قطاع الزهرات',
        nameEn: 'Guides',
        active: true,
        units: [
          {
            unitId: 'u5', code: 'ZH-1', nameAr: 'زهرات السلام', nameEn: 'Peace Guides',
            stageId: 'st-zahrat', stageNameAr: 'الزهرات', stageNameEn: 'Guides',
            capacity: 24, active: true, members: 14, subunits: 2,
            leaderAr: 'مريم خالد', leaderEn: 'Mariam Khaled',
          },
        ],
      },
      {
        sectionId: 'sec-old',
        code: 'SEC-OLD',
        nameAr: 'قطاع قديم',
        nameEn: 'Old section',
        active: false,
        units: [
          {
            unitId: 'u9', code: 'OLD-1', nameAr: 'فرقة مؤرشفة', nameEn: 'Archived unit',
            stageId: 'st-ashbal', stageNameAr: 'الأشبال', stageNameEn: 'Cubs',
            capacity: 20, active: false, members: 0, subunits: 0,
            leaderAr: null, leaderEn: null,
          },
        ],
      },
    ],
  },
  capabilities: ADMIN_CAPS,
};

const VIEWER: ChartResult = { ...CHART, capabilities: VIEWER_CAPS };

const EMPTY: ChartResult = {
  ok: true,
  chart: { organization: { id: 'org', nameAr: 'مجموعات ألفا الكشفية والإرشادية', nameEn: 'Alpha Scouts' }, sections: [] },
  capabilities: ADMIN_CAPS,
};

const STAGES = [
  { id: 'st-baraem', code: 'baraem', nameAr: 'البراعم', nameEn: 'Cubs (shared stage)', sortOrder: 10 },
  { id: 'st-ashbal', code: 'ashbal', nameAr: 'الأشبال', nameEn: 'Scouts (male, junior)', sortOrder: 20 },
  { id: 'st-kashafa', code: 'kashafa', nameAr: 'الكشافة', nameEn: 'Scouts (male)', sortOrder: 30 },
  { id: 'st-kashaf-motaqadem', code: 'kashaf-motaqadem', nameAr: 'الكشاف المتقدم', nameEn: 'Senior Scouts (male)', sortOrder: 40 },
  { id: 'st-jawala', code: 'jawala', nameAr: 'الجوالة', nameEn: 'Rovers (male)', sortOrder: 50 },
  { id: 'st-zahrat', code: 'zahrat', nameAr: 'الزهرات', nameEn: 'Guides (female, junior)', sortOrder: 60 },
  { id: 'st-murshidat', code: 'murshidat', nameAr: 'المرشدات', nameEn: 'Guides (female)', sortOrder: 70 },
  { id: 'st-murshidat-motaqademat', code: 'murshidat-motaqademat', nameAr: 'المرشدات المتقدمات', nameEn: 'Senior Guides (female)', sortOrder: 80 },
  { id: 'st-jawalat', code: 'jawalat', nameAr: 'الجوالات', nameEn: 'Rovers (female)', sortOrder: 90 },
];

const repository = (result: ChartResult): OrgRepository => ({
  isConfigured: true,
  load: async () => ({ ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' }),
  chart: async () => result,
  stages: async () => ({ ok: true, stages: STAGES }),
  createSection: async () => ({ ok: true }),
  createUnit: async () => ({ ok: true }),
  createPatrol: async () => ({ ok: true }),
  archiveUnit: async () => ({ ok: true }),
  restoreUnit: async () => ({ ok: true }),
  moveUnit: async () => ({ ok: true }),
  archiveSection: async () => ({ ok: true }),
});

export function OrganizationPreview() {
  const [ready, setReady] = useState(false);
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const viewer = params.get('viewer') === '1';
  const empty = params.get('empty') === '1';
  useEffect(() => {
    setOrgRepository(repository(empty ? EMPTY : viewer ? VIEWER : CHART));
    setReady(true);
    return () => setOrgRepository(null);
  }, [viewer, empty]);
  return ready ? <Organization /> : null;
}
