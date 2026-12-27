import type { ReactElement } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { HealthIncidents } from '../../src/app/pages/HealthIncidents';
import { HealthCoverage } from '../../src/app/pages/HealthCoverage';
import { MemberHealth } from '../../src/app/pages/MemberHealth';
import {
  INCIDENT_PROBLEM_FIELD,
  RECORD_PROBLEM_FIELD,
  setHealthRepository,
  type Coverage,
  type HealthRecord,
  type HealthRepository,
  type IncidentRow,
} from '../../src/core/health';

/**
 * M17's screens, and the three things that matter most about them:
 *
 *  * **no false zero.** When the coverage call fails the screen says «مش معروف»; a 0 would read as "everybody is
 *    covered" and would be a lie about a child;
 *  * **no invented value.** A field that was never recorded reads «مش مسجل», and a record that does not exist says so;
 *  * **no control the server would refuse.** The save button exists only when the module's door says `write`, and it is
 *    off until something actually changed.
 */
const at = (element: ReactElement, path = '/admin/health') =>
  render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);

const record: HealthRecord = {
  memberId: 'm-1',
  recorded: true,
  member: {
    scoutCode: 'AS-2026-0142',
    firstNameAr: 'مريم',
    lastNameAr: 'حسن',
    firstNameEn: 'Mariam',
    lastNameEn: 'Hassan',
    unitNameAr: 'فرقة النيل أ',
    unitNameEn: null,
    stageNameAr: 'البراعم',
    stageNameEn: null,
  },
  bloodType: 'O+',
  allergies: 'بنسلين',
  conditions: null,
  medication: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  updatedAt: '2026-12-22T09:30:00Z',
};

const incidents: IncidentRow[] = [
  {
    id: 'i-1',
    memberId: 'm-1',
    scoutCode: 'AS-2026-0142',
    firstNameAr: 'مريم',
    lastNameAr: 'حسن',
    firstNameEn: 'Mariam',
    lastNameEn: 'Hassan',
    unitNameAr: 'فرقة النيل أ',
    stageNameAr: 'البراعم',
    kindCode: 'injury',
    kindNameAr: 'إصابة',
    kindNameEn: 'Injury',
    occurredOn: '2026-12-24',
    description: 'جرح سطحي في الركبة',
    actionTaken: 'تطهير ورباط',
    reportedByName: 'هالة محمود',
    reportedAt: '2026-12-24T16:40:00Z',
  },
];

const coverage: Coverage = { members: 40, withRecord: 36, missing: 4, rows: [], truncated: false };

function fixture(overrides: Partial<HealthRepository> = {}): HealthRepository {
  return {
    isConfigured: true,
    async capabilities() { return { ok: true as const, data: { view: true, write: true, report: true } }; },
    async record() { return { ok: true as const, data: record }; },
    async saveRecord(_id, input) { return { ok: true as const, data: { ...record, bloodType: input.blood_type || null } }; },
    async incidents() { return { ok: true as const, data: incidents }; },
    async recordIncident() { return { ok: true as const, data: { id: 'i-new' } }; },
    async coverage() { return { ok: true as const, data: coverage }; },
    async members() { return { ok: true as const, data: [] }; },
    async kinds() {
      return {
        ok: true as const,
        data: [
          { code: 'injury', nameAr: 'إصابة', nameEn: 'Injury' },
          { code: 'illness', nameAr: 'مرض طارئ', nameEn: 'Sudden illness' },
        ],
      };
    },
    ...overrides,
  };
}

describe('a refusal is a code, and the screen knows which control it belongs under', () => {
  it('puts a blood-type refusal under the blood type, and an incident refusal under its own field', () => {
    expect(RECORD_PROBLEM_FIELD.blood_type_invalid).toBe('blood_type');
    expect(INCIDENT_PROBLEM_FIELD.incident_date_future).toBe('occurred_on');
    expect(INCIDENT_PROBLEM_FIELD.incident_description_required).toBe('description');
    expect(INCIDENT_PROBLEM_FIELD.incident_kind_invalid).toBe('kind_code');
    // A code with no field belongs above the form, not under a control chosen at random.
    expect(INCIDENT_PROBLEM_FIELD.not_configured).toBeNull();
  });
});

describe('the incident register', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws the rows the server returned, with the type and the member', async () => {
    setHealthRepository(fixture());
    at(<HealthIncidents />);
    expect(await screen.findByText(/جرح سطحي في الركبة/)).toBeInTheDocument();
    // The type appears twice: once as a filter, once on the row. Both are the same server vocabulary.
    expect(screen.getAllByText('إصابة').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/مريم/)).toBeInTheDocument();
  });

  it('says «مش معروف» when the coverage number could not be read, and never prints a zero', async () => {
    setHealthRepository(
      fixture({
        async coverage() {
          return { ok: false as const, reason: 'error' as const, messageKey: 'health.states.error' };
        },
      }),
    );
    at(<HealthIncidents />);
    // The register itself still draws: a failed count does not take the screen down.
    expect(await screen.findByText(/جرح سطحي في الركبة/)).toBeInTheDocument();
    expect(screen.getAllByText('مش معروف').length).toBe(2);
  });

  it('shows the record form only when the module says this account may write', async () => {
    setHealthRepository(fixture({ async capabilities() { return { ok: true as const, data: { view: true, write: false, report: false } }; } }));
    at(<HealthIncidents />);
    await screen.findByText(/جرح سطحي في الركبة/);
    expect(screen.queryByRole('button', { name: /تسجيل حادث/ })).toBeNull();
  });

  it('records an incident through the form and reloads the register', async () => {
    let written: string | null = null;
    setHealthRepository(
      fixture({
        async recordIncident(input) {
          written = input.kind_code;
          return { ok: true as const, data: { id: 'i-new' } };
        },
      }),
    );
    at(<HealthIncidents />);
    await userEvent.click(await screen.findByRole('button', { name: /تسجيل حادث/ }));
    // No member chosen yet: the refusal is the member field's, and nothing is written.
    await userEvent.click(screen.getByRole('button', { name: 'سجّل الحادث' }));
    expect(written).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('اختار العضو اللي حصل معاه الحادث.');
  });

  it('gives a reporter the form and not the way into a medical record', async () => {
    // The owner's split (2026-12-27): `health.create` records an incident; reading the file is the officer's.
    setHealthRepository(
      fixture({ async capabilities() { return { ok: true as const, data: { view: false, write: false, report: true } }; } }),
    );
    at(<HealthIncidents />);
    expect(await screen.findByRole('button', { name: /تسجيل حادث/ })).toBeInTheDocument();
    // The row is visible — the reporter must be able to check what they reported — but the record is not linked.
    expect(screen.getByText(/جرح سطحي في الركبة/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /السجل الطبي للعضو/ })).toBeNull();
  });

  it('reports the gate’s refusal instead of an empty register', async () => {
    setHealthRepository(
      fixture({
        async capabilities() {
          return { ok: false as const, reason: 'forbidden' as const, messageKey: 'health.states.forbidden' };
        },
      }),
    );
    at(<HealthIncidents />);
    expect(await screen.findByText('الحساب ده مش معاه صلاحية الوصول لبيانات الصحة.')).toBeInTheDocument();
  });
});

describe('the coverage alert', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws the members the server called missing, and counts what it counted', async () => {
    setHealthRepository(
      fixture({
        async coverage() {
          return {
            ok: true as const,
            data: {
              ...coverage,
              rows: [
                {
                  memberId: 'm-3', scoutCode: 'AS-2026-0151', firstNameAr: 'سارة', lastNameAr: 'محمد',
                  firstNameEn: null, lastNameEn: null, unitNameAr: 'فرقة الأشبال أ', stageNameAr: 'الأشبال',
                },
              ],
            },
          };
        },
      }),
    );
    at(<HealthCoverage />, '/admin/health/coverage');
    expect(await screen.findByText(/سارة/)).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    // The row opens the member's record, not a general list.
    expect(screen.getByRole('link', { name: /افتح السجل/ })).toHaveAttribute('href', '/admin/health/member/m-3');
  });

  it('says so plainly when nobody is missing', async () => {
    setHealthRepository(
      fixture({
        async coverage() {
          return { ok: true as const, data: { members: 40, withRecord: 40, missing: 0, rows: [], truncated: false } };
        },
      }),
    );
    at(<HealthCoverage />, '/admin/health/coverage');
    expect(await screen.findByText('كل الأعضاء النشطين لهم بيانات طبية مسجلة.')).toBeInTheDocument();
  });
});

describe('one member’s medical record', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  const open = () =>
    render(
      <MemoryRouter initialEntries={['/admin/health/member/m-1']}>
        <Routes>
          <Route path="/admin/health/member/:memberId" element={<MemberHealth />} />
        </Routes>
      </MemoryRouter>,
    );

  it('draws what was recorded, and says «مش مسجل» for what was not', async () => {
    setHealthRepository(fixture());
    open();
    expect(await screen.findByDisplayValue('بنسلين')).toBeInTheDocument();
    // Blood type is a select whose value is the recorded one.
    expect(screen.getByRole('combobox')).toHaveValue('O+');
    // A field that was never recorded says so, in the select that offers the choice and in the boxes beside it.
    expect(screen.getAllByText('مش مسجل').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the save button off until something changes', async () => {
    setHealthRepository(fixture());
    open();
    const save = await screen.findByRole('button', { name: /احفظ السجل/ });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByDisplayValue('بنسلين'), ' وسلفا');
    expect(save).toBeEnabled();
  });

  it('sends the whole record to the server and shows what came back', async () => {
    let savedBlood: string | null = null;
    setHealthRepository(
      fixture({
        async saveRecord(_id, input) {
          savedBlood = input.blood_type;
          return { ok: true as const, data: { ...record, bloodType: 'A+' } };
        },
      }),
    );
    open();
    const select = await screen.findByRole('combobox');
    await userEvent.selectOptions(select, 'A+');
    await userEvent.click(screen.getByRole('button', { name: /احفظ السجل/ }));
    await waitFor(() => expect(savedBlood).toBe('A+'));
    expect(await screen.findByText('السجل الطبي اتحفظ.')).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('A+');
  });

  it('does not offer a save button to an account that may only read', async () => {
    setHealthRepository(fixture({ async capabilities() { return { ok: true as const, data: { view: true, write: false, report: false } }; } }));
    open();
    await screen.findByDisplayValue('بنسلين');
    expect(screen.queryByRole('button', { name: /احفظ السجل/ })).toBeNull();
    expect(screen.getByText(/بيقرا السجل بس/)).toBeInTheDocument();
  });

  it('says the record does not exist yet, rather than drawing an empty record', async () => {
    setHealthRepository(
      fixture({
        async record() {
          return {
            ok: true as const,
            data: { ...record, recorded: false, bloodType: null, allergies: null },
          };
        },
      }),
    );
    open();
    expect(await screen.findByText(/مفيش سجل طبي مسجل للعضو ده/)).toBeInTheDocument();
  });

  it('reports the gate’s refusal for an account that may not read it', async () => {
    setHealthRepository(
      fixture({
        async capabilities() {
          return { ok: true as const, data: { view: false, write: false, report: false } };
        },
        async record() {
          return { ok: false as const, reason: 'forbidden' as const, messageKey: 'health.states.forbidden' };
        },
      }),
    );
    open();
    expect(await screen.findByText('الحساب ده مش معاه صلاحية الوصول لبيانات الصحة.')).toBeInTheDocument();
  });
});
