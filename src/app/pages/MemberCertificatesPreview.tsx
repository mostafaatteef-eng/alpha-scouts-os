/** Development harness for the scout's certificate list: three certificates, one withdrawn, and one ask waiting. */
import { setMyCertificateRepository } from '../../core/member/certificates';
import { makeMyCertificateFixture } from '../preview/myCertificateFixtures';
import { MemberCertificates } from './MemberCertificates';

export function MemberCertificatesPreview() {
  setMyCertificateRepository(makeMyCertificateFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MemberCertificates />
    </div>
  );
}
