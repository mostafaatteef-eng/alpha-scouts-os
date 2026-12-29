import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MemberCertificates } from '../../src/app/pages/MemberCertificates';
import { MemberCertificatePrint } from '../../src/app/pages/MemberCertificatePrint';
import { MemberCertificatesPreview } from '../../src/app/pages/MemberCertificatesPreview';
import { MemberCertificatePrintPreview } from '../../src/app/pages/MemberCertificatePrintPreview';
import { makeMyCertificateFixture, FIXTURE_MY_CERTIFICATES } from '../../src/app/preview/myCertificateFixtures';
import { PORTALS } from '../../src/app/portals';
import { setMyCertificateRepository } from '../../src/core/member/certificates';

/**
 * The scout's own certificate screens.
 *
 * What is measured here is what the audit found missing and what the screens must not do: a certificate that exists is
 * reachable with its serial and its verification code, a scout who has none is told which wait he is in rather than
 * promised one, and the paper he prints is the paper the office prints.
 */

const at = (ui: React.ReactElement, path = '/member/certificates') =>
  render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

afterEach(() => setMyCertificateRepository(null));

beforeAll(async () => {
  await initI18n('ar');
});

describe('the scout’s certificate list', () => {
  it('shows each certificate with the serial and the verification code a verifier asks for', async () => {
    setMyCertificateRepository(makeMyCertificateFixture());
    at(<MemberCertificates />);

    const first = (await screen.findByText('ASOS-2027-000042')).closest('li');
    expect(first).not.toBeNull();
    expect(within(first as HTMLElement).getByText('K7M2QP4XZ9')).toBeInTheDocument();
    expect(within(first as HTMLElement).getByText('الرقم التسلسلي')).toBeInTheDocument();
    expect(within(first as HTMLElement).getByText('كود التحقق')).toBeInTheDocument();
  });

  it('opens the paper from the list, on the certificate’s own id', async () => {
    setMyCertificateRepository(makeMyCertificateFixture());
    at(<MemberCertificates />);

    const link = (await screen.findByText('ASOS-2027-000042')).closest('li')?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/member/certificates/cert-1');
  });

  it('keeps a withdrawn certificate visible, with its state and the day it was withdrawn', async () => {
    setMyCertificateRepository(makeMyCertificateFixture());
    at(<MemberCertificates />);

    const revoked = (await screen.findByText('ASOS-2026-000093')).closest('li');
    expect(within(revoked as HTMLElement).getByText('ملغاة')).toBeInTheDocument();
    expect(within(revoked as HTMLElement).getByText(/اتلغت في/)).toBeInTheDocument();
  });

  it('says an ask is waiting for the group leader, without inventing a serial for it', async () => {
    setMyCertificateRepository(makeMyCertificateFixture());
    at(<MemberCertificates />);

    expect(await screen.findByText('طلب مستني الاعتماد')).toBeInTheDocument();
    expect(screen.getByText(/مستنية اعتماد قائد المجموعة/)).toBeInTheDocument();
  });
});

describe('the empty state, which is two different facts', () => {
  it('tells a scout with no certificate yet how one arrives', async () => {
    setMyCertificateRepository(makeMyCertificateFixture({ certificates: [], pending: [] }));
    at(<MemberCertificates />);

    expect(await screen.findByText('لسه مفيش شهادة باسمك')).toBeInTheDocument();
    expect(screen.getByText(/قائد مرحلتك بيطلب الشهادة/)).toBeInTheDocument();
    expect(screen.queryByText('ASOS-2027-000042')).not.toBeInTheDocument();
  });

  it('says the design itself is not active when nobody can be issued a certificate at all', async () => {
    setMyCertificateRepository(makeMyCertificateFixture({ certificates: [], pending: [], designReady: false }));
    at(<MemberCertificates />);

    expect(await screen.findByText('تصميم الشهادة لسه ما اتفعّلش في المجموعة')).toBeInTheDocument();
    expect(screen.queryByText('لسه مفيش شهادة باسمك')).not.toBeInTheDocument();
  });

  it('reports a refusal from the server instead of an empty list', async () => {
    setMyCertificateRepository({
      isConfigured: true,
      load: async () => ({ ok: false, reason: 'forbidden', messageKey: 'memberPortal.states.forbidden' }),
      paper: async () => ({ ok: false, reason: 'forbidden', messageKey: 'memberPortal.states.forbidden' }),
      backgroundUrl: async () => null,
    });
    at(<MemberCertificates />);

    expect(await screen.findByText('الحساب ده مش مربوط بعضو، فمفيش صفحة شخصية يعرضها.')).toBeInTheDocument();
  });
});

describe('the scout’s own printed certificate', () => {
  it('draws the paper from the frozen snapshot, with the serial and the code on it', async () => {
    setMyCertificateRepository(makeMyCertificateFixture());
    at(<MemberCertificatePrint certificateId="cert-1" />, '/member/certificates/cert-1');

    expect(await screen.findByText('كريم فؤاد محمود')).toBeInTheDocument();
    expect(screen.getByText('شهادة ترقية إلى رتبة كشاف ثانٍ')).toBeInTheDocument();
    // On the sheet itself, not only in the toolbar: a printed page has to carry both numbers.
    expect(document.querySelector('[data-field="serial"]')?.textContent).toContain('ASOS-2027-000042');
    expect(document.querySelector('[data-field="verification_code"]')?.textContent).toContain('K7M2QP4XZ9');
  });

  it('names the missing certificate when the link carries no id, instead of printing nothing', async () => {
    setMyCertificateRepository(makeMyCertificateFixture());
    at(<MemberCertificatePrint />);

    expect(await screen.findByText('الشهادة مش متاحة دلوقتي')).toBeInTheDocument();
    expect(screen.getByText(/الشهادة مش موجودة في الرابط/)).toBeInTheDocument();
  });
});

describe('the way to the screen', () => {
  it('the member portal carries the certificate entry, and it opens a screen that exists', () => {
    const entry = PORTALS.member.nav.find((item) => item.path === '/member/certificates');
    expect(entry).toBeDefined();
    expect(entry?.screen).toBe(true);
    expect(entry?.labelKey).toBe('nav.myCertificates');
  });

  it('both previews render, so the screens can be looked at at 390 and 1440 without a backend', async () => {
    const { unmount } = render(
      <MemoryRouter>
        <MemberCertificatesPreview />
      </MemoryRouter>,
    );
    expect(await screen.findByText('ASOS-2027-000042')).toBeInTheDocument();
    unmount();

    render(
      <MemoryRouter>
        <MemberCertificatePrintPreview />
      </MemoryRouter>,
    );
    expect(await screen.findByText('كريم فؤاد محمود')).toBeInTheDocument();
  });
});

describe('the fixture', () => {
  it('carries three certificates and one open ask, so the screen is judged in its full state', () => {
    expect(FIXTURE_MY_CERTIFICATES.certificates).toHaveLength(3);
    expect(FIXTURE_MY_CERTIFICATES.certificates.some((c) => c.state === 'revoked')).toBe(true);
    expect(FIXTURE_MY_CERTIFICATES.pending).toHaveLength(1);
  });
});
