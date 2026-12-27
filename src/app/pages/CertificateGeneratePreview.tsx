/** Development harness for issuing: the real screen over a fixed unit, its members, and the programme's ranks. */
import { setCertificateRepository } from '../../core/certificates';
import { makeCertificateFixture } from '../preview/certificateFixtures';
import { CertificateGenerate } from './CertificateGenerate';

export function CertificateGeneratePreview() {
  setCertificateRepository(makeCertificateFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <CertificateGenerate />
    </div>
  );
}
