import { useEffect, useState } from 'react';
import {
  ALL_CERTIFICATE_CAPABILITIES,
  getCertificateRepository,
  type CertificateCapabilities,
} from '../core/certificates';

/**
 * What this account may do inside the certificate module, as the module's own door answers it
 * (`app.certificate_capabilities`, 0111).
 *
 * It starts at "everything visible" and narrows once the server answers, the same rule the shell's menu follows: a
 * failed or missing answer hides nothing, and the screen behind each control still reports its own refusal. A control
 * the server would refuse is not drawn once the answer is in.
 */
export function useCertificateCapabilities(): CertificateCapabilities {
  const [capabilities, setCapabilities] = useState<CertificateCapabilities>({ ...ALL_CERTIFICATE_CAPABILITIES });

  useEffect(() => {
    let alive = true;
    void getCertificateRepository()
      .capabilities()
      .then((answer) => {
        if (alive && answer) setCapabilities(answer);
      });
    return () => {
      alive = false;
    };
  }, []);

  return capabilities;
}
