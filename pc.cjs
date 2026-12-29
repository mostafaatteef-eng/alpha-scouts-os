const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-gpu'] });
  for (const [route, out] of [
    ['#/dev/preview/member-certificate-print', '/downloads/member-certificate.pdf'],
    ['#/dev/preview/certificate-print', '/downloads/staff-certificate.pdf'],
  ]) {
    const p = await b.newPage({ viewport: { width: 1280, height: 1000 } });
    await p.goto('http://localhost:5178/' + route, { waitUntil: 'networkidle' });
    await p.waitForSelector('[data-field="serial"]', { timeout: 20000 });
    await p.waitForTimeout(400);
    await p.emulateMedia({ media: 'print' });
    await p.waitForTimeout(300);
    const box = await p.evaluate(() => {
      const r = document.querySelector('.cs-sheet')?.getBoundingClientRect();
      return r ? `${Math.round(r.width)}x${Math.round(r.height)}` : 'none';
    });
    await p.pdf({ path: out, printBackground: true, preferCSSPageSize: true });
    console.log(route, 'sheet box in print:', box);
    await p.close();
  }
  await b.close();
})();
