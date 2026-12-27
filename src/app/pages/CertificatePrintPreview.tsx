/** Development harness for the printed document: two A4 pages, one of them a withdrawn certificate. */
import { setCertificateRepository } from '../../core/certificates';
import { makeCertificateFixture } from '../preview/certificateFixtures';
import { CertificatePrint } from './CertificatePrint';

export function CertificatePrintPreview() {
  setCertificateRepository(makeCertificateFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <CertificatePrint />
    </div>
  );
}
