import qrcode from 'qrcode-generator';

/**
 * The verification QR a printed certificate carries.
 *
 * It is not decoration: the payload is the public check page with this certificate's own two numbers in it, so a
 * scanner lands on the page that already answers whether the paper is genuine. The encoder is `qrcode-generator`
 * (MIT, no canvas, no DOM): a printed sheet cannot depend on a canvas being available, and a QR that only renders in
 * one browser is a QR that fails on the wall of a school that checks it.
 *
 * The URL shape is the one `VerifyCertificate` reads (`#/verify?s=…&c=…`); change one and change the other.
 */
export function verifyUrl(serial: string, code: string): string {
  const base = typeof window === 'undefined' ? '' : `${window.location.origin}${import.meta.env.BASE_URL}`;
  return `${base}#/verify?s=${encodeURIComponent(serial)}&c=${encodeURIComponent(code)}`;
}

export function CertificateQr({ serial, code }: { serial: string; code: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(verifyUrl(serial, code));
  qr.make();
  const count = qr.getModuleCount();
  // One path for the whole code: a printed page is one draw, and a hundred rects is a hundred chances to misalign.
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) path += `M${col} ${row}h1v1h-1z`;
    }
  }
  return (
    <svg viewBox={`0 0 ${count} ${count}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d={path} fill="currentColor" />
    </svg>
  );
}
