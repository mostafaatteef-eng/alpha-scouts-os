import { Outlet } from 'react-router-dom';
import { CertificatesTabs } from './CertificatesTabs';
import './certificates.css';

/** The certificate area route: the tab bar, then the screen. The paths under it are unchanged. */
export function CertificatesArea() {
  return (
    <div className="cr-area">
      <CertificatesTabs />
      <Outlet />
    </div>
  );
}
