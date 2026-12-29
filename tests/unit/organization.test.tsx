import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Organization } from '../../src/app/pages/Organization';
import {
  setOrgRepository,
  type ChartResult,
  type ChartSection,
  type ChartUnit,
  type OrgCapabilities,
  type OrgRepository,
} from '../../src/core/org';

const renderPage = () =>
  render(
    <MemoryRouter>
      <Organization />
    </MemoryRouter>,
  );

const WRITES: Pick<OrgRepository, 'createUnit' | 'archiveUnit' | 'restoreUnit' | 'moveUnit' | 'archiveSection'> = {
  createUnit: async () => ({ ok: true }),
  archiveUnit: async () => ({ ok: true }),
  restoreUnit: async () => ({ ok: true }),
  moveUnit: async () => ({ ok: true }),
  archiveSection: async () => ({ ok: true }),
};

const STAGES = [
  { id: 'st-baraem', code: 'baraem', nameAr: 'البراعم', nameEn: 'Cubs', sortOrder: 10 },
  { id: 'st-ashbal', code: 'ashbal', nameAr: 'الأشبال', nameEn: 'Scouts', sortOrder: 20 },
  { id: 'st-kashafa', code: 'kashafa', nameAr: 'الكشافة', nameEn: 'Scouts', sortOrder: 30 },
  { id: 'st-kashaf-motaqadem', code: 'kashaf-motaqadem', nameAr: 'الكشاف المتقدم', nameEn: 'Senior Scouts', sortOrder: 40 },
  { id: 'st-jawala', code: 'jawala', nameAr: 'الجوالة', nameEn: 'Rovers', sortOrder: 50 },
  { id: 'st-zahrat', code: 'zahrat', nameAr: 'الزهرات', nameEn: 'Guides', sortOrder: 60 },
  { id: 'st-murshidat', code: 'murshidat', nameAr: 'المرشدات', nameEn: 'Guides', sortOrder: 70 },
  { id: 'st-murshidat-motaqademat', code: 'murshidat-motaqademat', nameAr: 'المرشدات المتقدمات', nameEn: 'Senior Guides', sortOrder: 80 },
  { id: 'st-jawalat', code: 'jawalat', nameAr: 'الجوالات', nameEn: 'Rovers', sortOrder: 90 },
];

const repository = (result: ChartResult, stages = STAGES): OrgRepository => ({
  isConfigured: true,
  load: async () => ({ ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' }),
  chart: async () => result,
  stages: async () => ({ ok: true, stages }),
  createSection: async () => ({ ok: true }),
  ...WRITES,
});

const SECTIONS_ONLY: ChartResult = {
  ok: true,
  chart: {
    organization: { id: 'org', nameAr: 'مجموعات ألفا', nameEn: 'Alpha Scouts' },
    sections: ['boys', 'girls', 'mixed'].map((code, index) => ({
      sectionId: `sec-${code}`,
      code,
      nameAr: code === 'boys' ? 'بنين' : code === 'girls' ? 'بنات' : 'مشترك',
      nameEn: code,
      active: true,
      units: [],
    })) as ChartSection[],
  },
  capabilities: {
    canCreate: true, canArchive: true, canAssign: true, canUpdate: true,
    archive: () => true, assign: () => true, update: () => true,
  },
};

const allow = () => true;
const deny = () => false;
const ADMIN: OrgCapabilities = {
  canCreate: true, canArchive: true, canAssign: true, canUpdate: true,
  archive: allow, assign: allow, update: allow,
};
const VIEWER: OrgCapabilities = {
  canCreate: false, canArchive: false, canAssign: false, canUpdate: false,
  archive: deny, assign: deny, update: deny,
};

const unit = (overrides: Partial<ChartUnit> = {}): ChartUnit => ({
  unitId: 'unit-1',
  code: 'A-AS-1',
  nameAr: 'أشبال أ',
  nameEn: 'Scouts A1',
  stageId: 'stage-1',
  stageNameAr: 'الأشبال',
  stageNameEn: 'Cubs',
  capacity: 10,
  active: true,
  members: 2,
  subunits: 1,
  leaderAr: 'أحمد سيد',
  leaderEn: 'Ahmed',
  ...overrides,
});

const section = (overrides: Partial<ChartSection> = {}): ChartSection => ({
  sectionId: 'sec-1',
  code: 'SEC-A',
  nameAr: 'قطاع الأشبال',
  nameEn: 'Cubs section',
  active: true,
  units: [unit()],
  ...overrides,
});

const chart = (sections: ChartSection[], capabilities: OrgCapabilities = ADMIN): ChartResult => ({
  ok: true,
  chart: { organization: { id: 'org-1', nameAr: 'مجموعات ألفا الكشفية', nameEn: 'Alpha Scouts' }, sections },
  capabilities,
});

afterEach(() => {
  setOrgRepository(null);
});

describe('organisational chart', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says the backend is not connected instead of drawing a tree', async () => {
    setOrgRepository(repository({ ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' }));
    renderPage();
    expect(await screen.findByText('مفيش بيانات للعرض')).toBeInTheDocument();
  });

  it('asks for a session rather than reading the organisation with a public key', async () => {
    setOrgRepository(repository({ ok: false, reason: 'no_session', messageKey: 'org.states.noSession' }));
    renderPage();
    expect(await screen.findByText('يلزم تسجيل الدخول')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'الذهاب إلى تسجيل الدخول' })).toHaveAttribute('href', '/login');
  });

  it('reports a failed read and offers a retry', async () => {
    setOrgRepository(repository({ ok: false, reason: 'error', messageKey: 'org.states.error' }));
    renderPage();
    expect(await screen.findByText('تعذّر تحميل الهيكل')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument();
  });

  it('draws the sections and units it was given, with the counts under them', async () => {
    setOrgRepository(repository(chart([section()])));
    renderPage();

    expect(await screen.findByRole('heading', { name: 'قطاع الأشبال' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'أشبال أ' })).toBeInTheDocument();
    // the unit's own numbers, and the leader it actually has
    expect(screen.getByText('/ 10')).toBeInTheDocument();
    expect(screen.getAllByText('2').length).toBeGreaterThan(0);
    expect(screen.getByText('أحمد سيد')).toBeInTheDocument();
  });

  it('says a unit has no leader instead of leaving the line blank', async () => {
    setOrgRepository(repository(chart([section({ units: [unit({ leaderAr: null, leaderEn: null })] })])));
    renderPage();
    expect(await screen.findByText('من غير قائد')).toBeInTheDocument();
  });

  it('says a section has no units instead of drawing an empty box', async () => {
    setOrgRepository(repository(chart([section({ units: [] })])));
    renderPage();
    expect(await screen.findByText('القسم ده من غير فرق.')).toBeInTheDocument();
  });

  it('shows the empty organisation honestly when there is no section at all', async () => {
    setOrgRepository(repository(chart([])));
    renderPage();
    expect(await screen.findByText('مفيش وحدات بعد')).toBeInTheDocument();
  });

  it('offers no action at all to someone without the permissions, and says why', async () => {
    setOrgRepository(repository(chart([section()], VIEWER)));
    renderPage();

    expect(await screen.findByText(/عرض فقط/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /فرقة جديدة/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'أرشفة' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'نقل' })).toBeNull();
  });

  it('offers the actions the database said this user holds, and only those', async () => {
    setOrgRepository(repository(chart([section()], { ...VIEWER, canArchive: true, archive: allow })));
    renderPage();

    expect(await screen.findByRole('button', { name: 'أرشفة' })).toBeInTheDocument();
    // move needs organization.assign, which this user does not have
    expect(screen.queryByRole('button', { name: 'نقل' })).toBeNull();
    expect(screen.queryByRole('button', { name: /فرقة جديدة/ })).toBeNull();
  });

  it('offers an action on the node it was granted on, and not on its neighbours', async () => {
    // Phase B: a post held on one unit is not a post held on the chart. The screen asks per node, so the
    // same user sees the archive action on the unit they hold and nothing on the one beside it.
    const held = unit({ unitId: 'unit-held', nameAr: 'فرقة مسؤولة' });
    const other = unit({ unitId: 'unit-other', nameAr: 'فرقة تانية' });
    setOrgRepository(
      repository(
        chart([section({ units: [held, other] })], {
          ...VIEWER,
          canArchive: true,
          archive: (scope) => scope.type === 'unit' && scope.id === 'unit-held',
        }),
      ),
    );
    renderPage();

    expect(await screen.findByRole('heading', { name: 'قطاع الأشبال' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'أرشفة' })).toHaveLength(1);
  });

  it('keeps archived units out of the tree and in the record', async () => {
    const archived = section({
      sectionId: 'sec-2',
      nameAr: 'قطاع مؤرشف',
      active: false,
      units: [unit({ unitId: 'unit-2', nameAr: 'فرقة قديمة', active: false })],
    });
    setOrgRepository(repository(chart([section(), archived])));
    renderPage();

    expect(await screen.findByRole('heading', { name: 'قطاع الأشبال' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'قطاع مؤرشف' })).toBeNull();
    expect(screen.getByText('فرقة قديمة')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /استرجاع/ })).toBeInTheDocument();
  });
});

describe('the unit form asks the catalogue, not the units', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('offers the nine stages of the organisation before any unit exists', async () => {
    // The chart has three sections and no units at all: the defect this guards against filled the stage list from the
    // stages of existing units, so it was empty on a new organisation while `scout_stages` held nine rows.
    setOrgRepository(repository(SECTIONS_ONLY, STAGES));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /فرقة جديدة/ }));
    const stage = screen.getByLabelText('المرحلة');
    expect(stage.querySelectorAll('option')).toHaveLength(STAGES.length + 1); // + the empty choice
    expect(screen.getByRole('option', { name: 'الجوالات' })).toBeInTheDocument();
  });

  it('offers the sections that exist, so a unit can actually be placed', async () => {
    setOrgRepository(repository(SECTIONS_ONLY, STAGES));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /فرقة جديدة/ }));
    const section = screen.getByLabelText('القسم');
    expect(section.querySelectorAll('option')).toHaveLength(SECTIONS_ONLY.chart.sections.length + 1);
  });

  it('shows a form that creates a section, because the unit form needs one to exist', async () => {
    setOrgRepository(repository(SECTIONS_ONLY, STAGES));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /قسم جديد/ }));
    expect(screen.getByLabelText('الكود')).toBeInTheDocument();
    expect(screen.getByLabelText('الاسم بالعربي')).toBeInTheDocument();
  });
});

describe('creating a unit from the form', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('creates the unit and redraws the tree from the server, without a manual reload', async () => {
    let chartCalls = 0;
    const withUnit: ChartResult = {
      ok: true,
      chart: {
        organization: { id: 'org', nameAr: 'مجموعات ألفا', nameEn: 'Alpha Scouts' },
        sections: [
          {
            sectionId: 'sec-boys',
            code: 'boys',
            nameAr: 'بنين',
            nameEn: 'boys',
            active: true,
            units: [
              {
                unitId: 'u-1',
                code: 'B-1',
                nameAr: 'فرقة النور',
                nameEn: 'Nour',
                stageId: 'st-ashbal',
                stageNameAr: 'الأشبال',
                stageNameEn: 'Scouts',
                gender: null,
                capacity: 20,
                active: true,
                synthetic: false,
                parentUnitId: null,
                activeMembers: 0,
                subunits: 0,
                capacityLeft: 20,
                leaderAr: null,
                leaderEn: null,
              },
            ],
          },
        ],
      },
      capabilities: {
        canCreate: true, canArchive: true, canAssign: true, canUpdate: true,
        archive: () => true, assign: () => true, update: () => true,
      },
    };

    setOrgRepository({
      isConfigured: true,
      load: async () => ({ ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' }),
      // The first read is the empty structure; every read after the create returns the unit.
      chart: async () => {
        chartCalls += 1;
        return chartCalls === 1 ? SECTIONS_ONLY : withUnit;
      },
      stages: async () => ({ ok: true, stages: STAGES }),
      createSection: async () => ({ ok: true }),
      createUnit: async () => ({ ok: true }),
      archiveUnit: async () => ({ ok: true }),
      restoreUnit: async () => ({ ok: true }),
      moveUnit: async () => ({ ok: true }),
      archiveSection: async () => ({ ok: true }),
    });

    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /فرقة جديدة/ }));
    await userEvent.selectOptions(screen.getByLabelText('القسم'), 'sec-boys');
    await userEvent.selectOptions(screen.getByLabelText('المرحلة'), 'st-ashbal');
    await userEvent.type(screen.getByLabelText('الكود'), 'B-1');
    await userEvent.type(screen.getByLabelText('الاسم بالعربي'), 'فرقة النور');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }));

    // The tree is read again after the write, and the unit the server now reports is on the screen.
    await waitFor(() => expect(chartCalls).toBe(2));
    expect(await screen.findByText('فرقة النور')).toBeInTheDocument();
  });
});
