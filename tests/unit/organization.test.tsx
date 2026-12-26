import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Organization } from '../../src/app/pages/Organization';
import { setOrgRepository, type OrgRepository, type OrgResult, type OrgSnapshot } from '../../src/core/org';

const renderPage = () =>
  render(
    <MemoryRouter>
      <Organization />
    </MemoryRouter>,
  );

const repository = (result: OrgResult): OrgRepository => ({ isConfigured: true, load: async () => result });

const snapshot = (overrides: Partial<OrgSnapshot> = {}): OrgSnapshot => ({
  organization: { id: 'org-1', code: 'alpha-scouts', nameAr: 'ألفا سكاوتس', nameEn: 'Alpha Scouts' },
  rows: [],
  positions: [],
  ...overrides,
});

const row = {
  sectionId: 'sec-1',
  sectionCode: 'demo-a',
  sectionNameAr: 'قطاع تجريبي أ',
  sectionNameEn: 'Demo sector A',
  sectionSynthetic: true,
  stageId: 'stage-1',
  stageCode: 'ashbal',
  stageNameAr: 'الأشبال',
  stageNameEn: 'Scouts',
  stageGender: 'male' as const,
  unitId: 'unit-1',
  unitCode: 'A-AS-1',
  unitNameAr: 'أشبال أ ١',
  unitNameEn: 'Scouts A1',
  unitGender: null,
  capacity: 10,
  active: true,
  synthetic: true,
  parentUnitId: null,
  activeMembers: 2,
  subunits: 1,
  capacityLeft: 8,
};

afterEach(() => {
  setOrgRepository(null);
});

describe('organisational screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says the backend is not connected instead of drawing a chart', async () => {
    setOrgRepository(repository({ ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' }));
    renderPage();
    expect(await screen.findByText('الخادم غير موصول')).toBeInTheDocument();
    expect(screen.queryByTestId('org-summary')).toBeNull();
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

  it('shows an empty state when the organisation exists but no unit does', async () => {
    setOrgRepository(repository({ ok: true, snapshot: snapshot() }));
    renderPage();
    expect(await screen.findByText('لا توجد فرق بعد')).toBeInTheDocument();
  });

  it('reports a missing organisation record plainly', async () => {
    setOrgRepository(repository({ ok: true, snapshot: snapshot({ organization: null }) }));
    renderPage();
    expect(await screen.findByText('لا توجد منظمة مسجّلة')).toBeInTheDocument();
  });

  it('renders the real structure, its capacity, and labels example data', async () => {
    setOrgRepository(
      repository({
        ok: true,
        snapshot: snapshot({
          rows: [row],
          positions: [
            { code: 'GSL', titleAr: null, titleEn: null, level: null, isDefined: false, source: null },
            { code: 'UL', titleAr: null, titleEn: null, level: null, isDefined: false, source: null },
          ],
        }),
      }),
    );
    renderPage();

    expect(await screen.findByRole('heading', { name: 'قطاع تجريبي أ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /الأشبال/ })).toBeInTheDocument();
    expect(screen.getByText('2/10')).toBeInTheDocument();
    expect(screen.getByText('تحتوي هذه القائمة على بيانات تجريبية')).toBeInTheDocument();
    expect(screen.getAllByText('تجريبي').length).toBeGreaterThanOrEqual(2);

    const summary = screen.getByTestId('org-summary');
    expect(summary).toHaveTextContent('القطاعات');
    expect(summary).toHaveTextContent('الأعضاء النشطون');

    expect(screen.getByText('2 بلا تعريف')).toBeInTheDocument();
    expect(screen.getAllByTitle('بلا تعريف')).toHaveLength(2);
  });
});
