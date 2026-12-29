/** Development harness for the scout's own printed certificate: the same paper the office prints, from his record. */
import { setMyCertificateRepository } from '../../core/member/certificates';
import { makeMyCertificateFixture } from '../preview/myCertificateFixtures';
import { MemberCertificatePrint } from './MemberCertificatePrint';

export function MemberCertificatePrintPreview() {
  setMyCertificateRepository(makeMyCertificateFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MemberCertificatePrint certificateId="cert-1" />
    </div>
  );
}
