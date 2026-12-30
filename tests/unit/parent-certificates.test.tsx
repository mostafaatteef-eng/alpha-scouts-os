import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ParentCertificates } from '../../src/app/pages/ParentCertificates';
import {
  setGuardianCertificateRepository,
  type GuardianCertificateRepository,
  type GuardianChildCertificates,
} from '../../src/core/guardians/certificates';
import type { MyCertificate } from '../../src/core/member/certificates';

/**
 * The guardian's certificates.
 *
 * What must not be got wrong: a revoked certificate is shown as revoked with its date rather than dropped, an ask that
 * is still with the group leader reads as waiting and not as "nothing", and a child with nothing issued is told which
 * of the two waits they are in. A parent who is told "no certificates" when one is waiting has been told something
 * false about their own child.
 */

beforeAll(async () => {
  await initI18n('ar');
});

afterEach(() => {
  setGuardianCertificateRepository(null);
});

const certificate = (over: Partial<MyCertificate> = {}): MyCertificate => ({
  id: 'cert-1',
  serial: 'AS-CERT-0007',
  verificationCode: 'K4P2QX',
  kind: 'badge',
  subjectAr: 'شارة المستكشف',
  issuedOn: '2026-12-01',
  state: 'issued',
  templateNameAr: 'شهادة المجموعة',
  revokedOn: null,
  ...over,
});

const child = (over: Partial<GuardianChildCertificates> = {}): GuardianChildCertificates => ({
  memberId: 'm-1',
  scoutCode: 'AS-0046',
  name: 'آية احمد محمد المؤمن',
  relation: 'father',
  isPrimary: true,
  status: 'active',
  designReady: true,
  certificates: [],
  pending: [],
  ...over,
});

function fake(children: GuardianChildCertificates[]) {
  const repo = {
    isConfigured: true,
    load: vi.fn(async () => ({ ok: true as const, data: children })),
    paper: vi.fn(),
    backgroundUrl: vi.fn(async () => null),
  } as unknown as GuardianCertificateRepository;
  setGuardianCertificateRepository(repo);
  return repo;
}

function renderScreen() {
  return render(
    <MemoryRouter>
      <ParentCertificates />
    </MemoryRouter>,
  );
}

describe('the guardian certificates screen', () => {
  it('shows every child, not only the first', async () => {
    fake([
      child(),
      child({ memberId: 'm-2', name: 'أحمد طارق', scoutCode: 'AS-0026' }),
    ]);
    renderScreen();
    await waitFor(() => expect(screen.getByText(/آية احمد محمد المؤمن/)).toBeTruthy());
    expect(screen.getByText(/أحمد طارق/)).toBeTruthy();
  });

  it('shows a revoked certificate as revoked, with its date', async () => {
    fake([child({ certificates: [certificate({ state: 'revoked', revokedOn: '2026-12-20' })] })]);
    renderScreen();
    await waitFor(() => expect(screen.getByText('شارة المستكشف')).toBeTruthy());
    expect(screen.getByText('ملغية')).toBeTruthy();
    expect(screen.queryByText('صادرة')).toBeNull();
  });

  it('reads an ask that is still with the group leader as waiting', async () => {
    fake([child({ pending: [{ kind: 'badge', subjectAr: 'شارة النجمة', issuedOn: '2026-12-10', requestedAt: '2026-12-12' }] })]);
    renderScreen();
    await waitFor(() => expect(screen.getByText('شارة النجمة')).toBeTruthy());
    expect(screen.getByText(/مستنية موافقة قائد المجموعة/)).toBeTruthy();
  });

  it('says nobody can be issued anything when the group has no active design', async () => {
    fake([child({ designReady: false })]);
    renderScreen();
    await waitFor(() => expect(screen.getByText(/مالهاش تصميم شهادة شغّال/)).toBeTruthy());
  });

  it('says the child has no certificates yet when there is a design but nothing issued', async () => {
    fake([child({ designReady: true })]);
    renderScreen();
    await waitFor(() => expect(screen.getByText('لسه مافيش شهادات صادرة لابنك.')).toBeTruthy());
  });
});
