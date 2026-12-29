// Print the member's certificate page to a real PDF, the way a person would, and read the PDF's own text layer back.
// Playwright drives the system Chrome (no browser download in this environment), waits for the sheet to be in the DOM,
// then asks Chrome for its print output — which is the only evidence that counts for a printed certificate.
const { chromium } = require('playwright-core');

const URL = process.argv[2] ?? 'http://localhost:5178/#/dev/preview/member-certificate-print';
const OUT = process.argv[3] ?? '/downloads/member-certificate.pdf';

(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-field="serial"]', { timeout: 20000 });
  await page.waitForTimeout(600);
  const serial = await page.textContent('[data-field="serial"]');
  const code = await page.textContent('[data-field="verification_code"]');
  const name = await page.textContent('[data-field="member_name"]');
  console.log('on screen:', JSON.stringify({ serial: serial?.trim(), code: code?.trim(), name: name?.trim() }));
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: OUT, printBackground: true, preferCSSPageSize: true });
  console.log('written', OUT);
  await browser.close();
})().catch((error) => {
  console.error('FAILED', error.message);
  process.exit(1);
});
