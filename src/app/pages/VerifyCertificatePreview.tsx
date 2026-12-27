/** Development harness for the public check: the real page, with the fixture answering one serial and one code. */
import { setCertificateRepository } from '../../core/certificates';
import { makeCertificateFixture } from '../preview/certificateFixtures';
import { VerifyCertificate } from './VerifyCertificate';

export function VerifyCertificatePreview() {
  setCertificateRepository(makeCertificateFixture());
  return <VerifyCertificate />;
}
