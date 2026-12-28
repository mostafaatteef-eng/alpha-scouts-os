import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import {
  ALL_CERTIFICATE_CAPABILITIES,
  NO_CERTIFICATE_CAPABILITIES,
  setCertificateRepository,
  type CertificateRepository,
} from '../../src/core/certificates';
import { makeCertificateFixture } from '../../src/app/preview/certificateFixtures';
import { CertificateQueue } from '../../src/app/pages/CertificateQueue';
import { CertificateRequest } from '../../src/app/pages/CertificateRequest';

/**
 * The two screens the ask and the grant live on (0241, 0242).
 *
 * What they must not do: promise a serial before a person decided, draw the queue for an account that may not grant,
 * or turn an empty queue into a blank list. What they must do: show the serial at the moment of the grant.
 */

beforeAll(async () => {
  await initI18n('ar');
});

const at = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

function fixture(overrides: Partial<CertificateRepository> = {}): CertificateRepository {
  const base = makeCertificateFixture();
  return {
    ...base,
    async requests() {
      return { ok: true, data: [] };
    },
    async request() {
      return { ok: true, data: { id: 'req-1' } };
    },
    async decide() {
      return { ok: true, data: { id: 'req-1', state: 'approved', certificateId: 'cert-1', serial: 'ASOS-2027-000777' } };
    },
    ...overrides,
  } as CertificateRepository;
}

describe('the ask screen', () => {
  it('says why the list is empty instead of showing nothing', async () => {
    setCertificateRepository(fixture());
    at(<CertificateRequest />);
    expect(await screen.findByText(/مفيش طلبات مفتوحة/)).toBeInTheDocument();
  });

  it('never promises a serial, because a pending ask has none', async () => {
    setCertificateRepository(fixture());
    at(<CertificateRequest />);
    await screen.findByText(/مفيش طلبات مفتوحة/);
    expect(screen.queryByText(/ASOS-/)).toBeNull();
  });
});

describe('the queue', () => {
  it('says it is not yours when the door did not open the grant', async () => {
    setCertificateRepository(fixture());
    // The hook starts from "everything visible" and narrows when the door answers; the fixture's capabilities are the
    // all-true set, so the refusal is exercised through the door's own answer instead.
    const base = makeCertificateFixture();
    setCertificateRepository({
      ...fixture(),
      async capabilities() {
        return { ...NO_CERTIFICATE_CAPABILITIES, view: true };
      },
    } as CertificateRepository);
    at(<CertificateQueue />);
    expect(await screen.findByText(/القرار مش من صلاحيتك/)).toBeInTheDocument();
    expect(base.isConfigured).toBe(true);
  });

  it('shows the serial at the moment of the grant', async () => {
    const decide = vi.fn(async () => ({
      ok: true as const,
      data: { id: 'req-1', state: 'approved' as const, certificateId: 'cert-1', serial: 'ASOS-2027-000777' },
    }));
    setCertificateRepository({
      ...fixture(),
      async capabilities() {
        return { ...ALL_CERTIFICATE_CAPABILITIES };
      },
      async requests() {
        return {
          ok: true,
          data: [{
            id: 'req-1', memberId: 'm-1', memberName: 'كريم فؤاد', scoutCode: 'S-001',
            kind: 'participation' as const, subjectAr: 'شهادة مشاركة', issuedOn: '2027-05-01',
            state: 'pending' as const, requestedAt: '2026-12-28T00:00:00Z', decidedAt: null,
            decisionReason: null, serial: null,
          }],
        };
      },
      async decide(id: string, decision: 'approved' | 'rejected' | 'withdrawn') {
        void id; void decision;
        return decide();
      },
    } as CertificateRepository);

    at(<CertificateQueue />);
    const open = await screen.findByRole('button', { name: 'افتح الطلب' });
    await userEvent.click(open);
    await userEvent.click(screen.getByRole('button', { name: 'وافق وأصدر' }));
    await waitFor(() => expect(decide).toHaveBeenCalled());
    expect(await screen.findByText(/ASOS-2027-000777/)).toBeInTheDocument();
  });
});
