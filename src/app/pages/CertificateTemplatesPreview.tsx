/** Development harness for the design editor: the real editor over one landscape and one portrait design. */
import { setCertificateRepository } from '../../core/certificates';
import { makeCertificateFixture } from '../preview/certificateFixtures';
import { CertificateTemplates } from './CertificateTemplates';

export function CertificateTemplatesPreview() {
  setCertificateRepository(makeCertificateFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <CertificateTemplates />
    </div>
  );
}
