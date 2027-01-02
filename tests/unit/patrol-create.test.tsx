import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Organization } from '../../src/app/pages/Organization';
import {
  setOrgRepository,
  type ChartResult,
  type OrgRepository,
  type PatrolInput,
} from '../../src/core/org';
import { setPatrolsRepository, type PatrolsRepository } from '../../src/core/patrols';

/**
 * The patrol form on the organisation screen.
 *
 * The patrols screen says «الطلائع بتتعمل من الهيكل التنظيمي», so this form is the door that sentence points at. What
 * matters here is that it asks the database the right questions before it offers anything: the leader list is the
 * unit's own scouts (`unit_patrol_candidates`), the form cannot be submitted without a unit, and a refusal from the
 * database reaches the screen as words rather than as a crash.
 */

const renderPage = () =>
  render(
    <MemoryRouter>
      <Organization />
    </MemoryRouter>,
  );

const CHART: ChartResult = {
  ok: true,
  chart: {
    organization: { id: 'org-1', nameAr: 'مجموعات ألفا الكشفية', nameEn: 'Alpha Scouts' },
    sections: [
      {
        sectionId: 'sec-1',
        code: 'SEC-A',
        nameAr: 'قطاع الأشبال',
        nameEn: 'Cubs section',
        active: true,
        units: [
          {
            unitId: 'unit-scouts',
            code: 'A-K-1',
            nameAr: 'غير موزَّعين — كشافة',
            nameEn: 'Unassigned scouts',
            stageId: 'st-kashafa',
            stageNameAr: 'الكشافة',
            stageNameEn: 'Scouts',
            capacity: 200,
            active: true,
            members: 4,
            subunits: 1,
            leaderAr: 'قائد',
            leaderEn: 'Leader',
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

const patrolsWith = (candidates: { memberId: string; scoutCode: string; nameAr: string }[]): PatrolsRepository =>
  ({
    isConfigured: true,
    candidates: async () => ({
      ok: true,
      data: candidates.map((c) => ({ ...c, stageNameAr: 'الكشافة', subunitId: null, subunitNameAr: null })),
    }),
  }) as unknown as PatrolsRepository;

const orgWith = (createPatrol: (input: PatrolInput) => Promise<{ ok: boolean; message?: string }>): OrgRepository =>
  ({
    isConfigured: true,
    load: async () => ({ ok: false, reason: 'not_configured', messageKey: 'org.states.notConfigured' }),
    chart: async () => CHART,
    stages: async () => ({ ok: true, stages: [] }),
    createSection: async () => ({ ok: true }),
    createUnit: async () => ({ ok: true }),
    createPatrol,
    archiveUnit: async () => ({ ok: true }),
    restoreUnit: async () => ({ ok: true }),
    moveUnit: async () => ({ ok: true }),
    archiveSection: async () => ({ ok: true }),
  }) as OrgRepository;

afterEach(() => {
  setOrgRepository(null);
  setPatrolsRepository(null);
});

describe('the patrol form', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('stays closed until it is asked for', async () => {
    setOrgRepository(orgWith(async () => ({ ok: true })));
    setPatrolsRepository(patrolsWith([]));
    renderPage();
    await screen.findByRole('button', { name: 'طليعة جديدة' });
    expect(screen.queryByText('قائد الطليعة (اختياري)')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'طليعة جديدة' }));
    expect(await screen.findByText('قائد الطليعة (اختياري)')).toBeInTheDocument();
  });

  it('offers the unit\'s own scouts as leaders, and nobody before a unit is chosen', async () => {
    setOrgRepository(orgWith(async () => ({ ok: true })));
    setPatrolsRepository(
      patrolsWith([
        { memberId: 'mem-1', scoutCode: 'AS-0059', nameAr: 'قائد LEADER' },
        { memberId: 'mem-2', scoutCode: 'AS-0040', nameAr: 'محمد فهمي' },
      ]),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'طليعة جديدة' }));

    const leader = await screen.findByLabelText('قائد الطليعة (اختياري)');
    expect(leader).toBeDisabled();
    expect(screen.queryByRole('option', { name: /AS-0059/ })).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('الفرقة'), 'unit-scouts');
    await waitFor(() => expect(leader).not.toBeDisabled());
    expect(await screen.findByRole('option', { name: 'قائد LEADER — AS-0059' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'محمد فهمي — AS-0040' })).toBeInTheDocument();
  });

  it('sends the patrol the person filled in, with the leader he chose', async () => {
    const createPatrol = vi.fn(async () => ({ ok: true }));
    setOrgRepository(orgWith(createPatrol));
    setPatrolsRepository(patrolsWith([{ memberId: 'mem-1', scoutCode: 'AS-0059', nameAr: 'قائد LEADER' }]));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'طليعة جديدة' }));

    await userEvent.selectOptions(screen.getByLabelText('الفرقة'), 'unit-scouts');
    await userEvent.type(screen.getByLabelText('الكود'), 'VRF-2');
    await userEvent.type(screen.getByLabelText('الاسم بالعربي'), 'طليعة تحقق');
    await userEvent.type(screen.getByLabelText('الاسم بالإنجليزي'), 'Verification patrol');
    await waitFor(() => expect(screen.getByLabelText('قائد الطليعة (اختياري)')).not.toBeDisabled());
    await userEvent.selectOptions(screen.getByLabelText('قائد الطليعة (اختياري)'), 'mem-1');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }));

    await waitFor(() => expect(createPatrol).toHaveBeenCalledTimes(1));
    expect(createPatrol).toHaveBeenCalledWith({
      unitId: 'unit-scouts',
      code: 'VRF-2',
      nameAr: 'طليعة تحقق',
      nameEn: 'Verification patrol',
      capacity: 8,
      leaderMemberId: 'mem-1',
    });
  });

  it('shows the refusal the database gave instead of a blank screen', async () => {
    setOrgRepository(orgWith(async () => ({ ok: false, message: 'org.writes.invalid' })));
    setPatrolsRepository(patrolsWith([]));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'طليعة جديدة' }));

    await userEvent.selectOptions(screen.getByLabelText('الفرقة'), 'unit-scouts');
    await userEvent.type(screen.getByLabelText('الكود'), 'VRF-1');
    await userEvent.type(screen.getByLabelText('الاسم بالعربي'), 'طليعة تحقق');
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('الكود مش مقبول أو مستخدم قبل كده.');
    // The form stays open with what was typed: a refusal is not a reason to throw the work away.
    expect(screen.getByLabelText('الكود')).toHaveValue('VRF-1');
  });
});
