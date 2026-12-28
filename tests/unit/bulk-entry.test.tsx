import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { BulkEntry } from '../../src/app/pages/BulkEntry';
import { setBulkRepository, type BulkRepository } from '../../src/core/bulk';
import { setMembersRepository, type MembersRepository } from '../../src/core/members';
import { setOrgRepository, type OrgRepository } from '../../src/core/org';

/**
 * The bulk screen: it sends the batch whole and shows what the server answered.
 *
 * The defect these guard is the reason a bulk path is worth building carefully at all: a screen that decides which
 * rows are valid writes the rows it kept and says nothing about the one it dropped. So the screen must not filter —
 * it sends every selected member and renders the server's refusal with the row it named.
 */

const MEMBERS = [
  { memberId: 'm-1', scoutCode: 'AS-0001', nameAr: 'ياسين سالم', nameEn: null, gender: 'male' as const, birthDate: '2014-04-02', status: 'active' as const, stageCode: 'cub', stageNameAr: 'الأشبال', stageNameEn: 'Cubs' },
  { memberId: 'm-2', scoutCode: 'AS-0002', nameAr: 'كريم سالم', nameEn: null, gender: 'male' as const, birthDate: '2014-05-02', status: 'active' as const, stageCode: 'cub', stageNameAr: 'الأشبال', stageNameEn: 'Cubs' },
];

function bulk(overrides: Partial<BulkRepository> = {}): BulkRepository {
  return {
    isConfigured: true,
    missingGuardians: async () => ({ ok: true, data: [] }),
    assignUnit: async () => ({ ok: true, data: { applied: 2 } }),
    linkGuardian: async () => ({ ok: true, data: { applied: 2 } }),
    createGuardians: async () => ({ ok: true, data: { applied: 2 } }),
    recordConsent: async () => ({ ok: true, data: { applied: 2 } }),
    upsertHealth: async () => ({ ok: true, data: { applied: 2 } }),
    subscribe: async () => ({ ok: true, data: { applied: 2 } }),
    ...overrides,
  };
}

beforeAll(async () => {
  await initI18n('ar');
});

function stubMembersAndOrg() {
  setMembersRepository({
    isConfigured: true,
    search: async () => ({ ok: true, page: { rows: MEMBERS, total: MEMBERS.length } }),
  } as unknown as MembersRepository);
  setOrgRepository({
    isConfigured: true,
    load: async () => ({
      ok: true as const,
      snapshot: {
        organization: { id: 'org-1', code: 'AS', nameAr: 'الكشافة', nameEn: 'Scouts' },
        rows: [{
          sectionId: 's', sectionCode: 'S', sectionNameAr: 'قطاع', sectionNameEn: 'Section', sectionSynthetic: false,
          stageId: 'st', stageCode: 'cub', stageNameAr: 'الأشبال', stageNameEn: 'Cubs', stageGender: 'male',
          unitId: 'u-1', unitCode: 'A', unitNameAr: 'فرقة أ', unitNameEn: 'Unit A', unitGender: 'male',
          capacity: 40, active: true, synthetic: false, parentUnitId: null, activeMembers: 2, subunits: 0, capacityLeft: 38,
        }],
        positions: [],
      },
    }),
  } as unknown as OrgRepository);
}

describe('the bulk entry screen', () => {
  it('sends every selected member and reports what the server applied', async () => {
    stubMembersAndOrg();
    const assignUnit = vi.fn(async () => ({ ok: true as const, data: { applied: 2 } }));
    setBulkRepository(bulk({ assignUnit }));
    render(<MemoryRouter><BulkEntry /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('ياسين سالم')).toBeTruthy());

    await userEvent.click(screen.getByRole('tab', { name: /توزيع على وحدة/ }));
    const boxes = screen.getAllByRole('checkbox');
    await userEvent.click(boxes[0]);
    await userEvent.click(boxes[1]);
    await userEvent.click(screen.getByText('أرسل الدفعة'));

    await waitFor(() => expect(assignUnit).toHaveBeenCalledTimes(1));
    expect(assignUnit.mock.calls[0]).toEqual(['u-1', ['m-1', 'm-2']]);
    await waitFor(() => expect(screen.getByText(/طُبِّق على/)).toBeTruthy());
  });

  it('shows the row the server refused, and does not claim success', async () => {
    stubMembersAndOrg();
    const upsertHealth = vi.fn(async () => ({
      ok: false as const, code: 'bulk_health_empty_row', row: 2, member: 'm-2', messageKey: 'bulk.problem.bulk_health_empty_row',
    }));
    setBulkRepository(bulk({ upsertHealth }));
    render(<MemoryRouter><BulkEntry /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('ياسين سالم')).toBeTruthy());

    // The health surface is the one that needs no extra value: select two members and send.
    await userEvent.click(screen.getByRole('tab', { name: /سجل طبي/ }));
    // The health surface needs one value before it will send: the field the server reads as the row's note.
    await userEvent.type(screen.getByRole('textbox'), 'حساسية من الفول السوداني');
    const boxes = screen.getAllByRole('checkbox');
    await userEvent.click(boxes[0]);
    await userEvent.click(boxes[1]);
    await userEvent.click(screen.getByText('أرسل الدفعة'));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/الصف 2/));
    expect(screen.queryByText(/طُبِّق على/)).toBeNull();
    // The batch went up whole: the screen did not drop the row it could not verify.
    expect(upsertHealth.mock.calls[0][0]).toHaveLength(2);
  });

  it('lists the members with no guardian and can select them for the bulk link', async () => {
    stubMembersAndOrg();
    setBulkRepository(bulk({
      missingGuardians: async () => ({ ok: true, data: [{
        memberId: 'm-9', scoutCode: 'AS-0009', fullNameAr: 'سلمى فؤاد', stageNameAr: 'الزهرات', unitNameAr: 'فرقة أ', status: 'active',
      }] }),
    }));
    render(<MemoryRouter><BulkEntry /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('سلمى فؤاد')).toBeTruthy());
    await userEvent.click(screen.getByRole("button", { name: /اربط/ }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /أولياء الأمور/ }).getAttribute('aria-selected')).toBe('true'));
    // The member with no guardian is selected even though they are not in this unit's list — the action carries them.
    expect(screen.getByText(/عضو واحد مختار/)).toBeTruthy();
  });
});
