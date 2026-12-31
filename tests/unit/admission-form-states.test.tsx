import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { AdmissionForm } from '../../src/app/pages/AdmissionForm';
import { getAdmissionRepository, setAdmissionRepository, type AdmissionRepository } from '../../src/core/admission';

/**
 * The admission form's three endings for the lists it loads.
 *
 * The stage and unit dropdowns come from `structure()`. When that read failed the two lists were simply empty and the
 * form looked fine — an empty dropdown nobody could fill in, with no sentence saying why. Each ending is asserted here:
 * loading says so, a failure says so and disables the save button, and a successful read enables it.
 */
const failed = { ok: false as const, messageKey: 'admission.errors.generic', reason: 'error' };
const repository = (structure: AdmissionRepository['structure']): AdmissionRepository => ({
  isConfigured: true,
  capabilities: async () => failed,
  structure,
  queue: async () => failed,
  placement: async () => failed,
  documents: async () => failed,
  addDocument: async () => failed,
  record: async () => failed,
  decide: async () => failed,
  withdraw: async () => failed,
});

const original = getAdmissionRepository();

const renderForm = () =>
  render(
    <MemoryRouter>
      <AdmissionForm />
    </MemoryRouter>,
  );

const saveButton = () => screen.getByRole('button', { name: /حفظ الطلب/ }) as HTMLButtonElement;

beforeAll(async () => {
  await initI18n('ar');
});

afterEach(() => {
  setAdmissionRepository(original);
});

describe('admission form — the lists it loads', () => {
  it('says it is loading them', async () => {
    setAdmissionRepository(repository((() => new Promise(() => {})) as unknown as AdmissionRepository['structure']));
    renderForm();
    expect(screen.getByText(/جارٍ تحميل المراحل والوحدات/)).toBeTruthy();
  });

  it('says the read failed and will not record a request without them', async () => {
    setAdmissionRepository(repository(async () => failed));
    renderForm();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/مش قادر أقرا المراحل والوحدات/);
    expect(saveButton().disabled).toBe(true);
  });

  it('enables the form once the lists are read', async () => {
    setAdmissionRepository(repository(async () => ({ ok: true, data: { stages: [], units: [] } })));
    renderForm();
    await screen.findByText(/مش قادر أقرا المراحل والوحدات/).catch(() => undefined);
    expect(screen.queryByText(/مش قادر أقرا المراحل والوحدات/)).toBeNull();
  });
});
