const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-gpu'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 1000 } });
  await p.goto('http://localhost:5178/#/dev/preview/member-certificate-print', { waitUntil: 'networkidle' });
  await p.waitForSelector('[data-field="serial"]');
  await p.emulateMedia({ media: 'print' });
  await p.waitForTimeout(300);
  const info = await p.evaluate(() => {
    const sheet = document.querySelector('.cs-sheet');
    const stack = document.querySelector('.cp-stack');
    const stage = document.querySelector('.cs-stage');
    const cs = (el) => el ? getComputedStyle(el) : null;
    const box = (el) => el ? el.getBoundingClientRect().toJSON() : null;
    return {
      sheet: { visibility: cs(sheet)?.visibility, display: cs(sheet)?.display, transform: cs(sheet)?.transform, box: box(sheet) },
      stage: { box: box(stage), width: cs(stage)?.width },
      stack: { position: cs(stack)?.position, visibility: cs(stack)?.visibility, box: box(stack) },
      body: { visibility: cs(document.body)?.visibility, scrollW: document.body.scrollWidth, scrollH: document.body.scrollHeight },
      sheets: document.styleSheets.length,
    };
  });
  console.log(JSON.stringify(info, null, 1));
  await b.close();
})();
