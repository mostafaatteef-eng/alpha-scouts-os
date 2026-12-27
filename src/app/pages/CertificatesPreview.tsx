/** Development harness for the certificate register: the real screen over fixed certificates. */
import { setCertificateRepository } from '../../core/certificates';
import { makeCertificateFixture } from '../preview/certificateFixtures';
import { Certificates } from './Certificates';

export function CertificatesPreview() {
  setCertificateRepository(makeCertificateFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Certificates />
    </div>
  );
}
