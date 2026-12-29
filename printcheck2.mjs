import { chromium } from 'playwright';
const BASE = 'https://mostafaatteef-eng.github.io/alpha-scouts-os/';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ar-EG' });
const p = await ctx.newPage();
await p.goto(BASE + '#/login', { waitUntil: 'load' });
await p.waitForTimeout(2500);
await p.locator('input').nth(0).fill('L-3MA25Y');
await p.locator('input[type=password]').fill('P4-Fixture-2026!');
await p.getByRole('button', { name: /تسجيل الدخول|دخول/ }).first().click();
await p.waitForTimeout(7000);
await p.goto(BASE + '#/admin/certificates/print/batch/96b5bfe2-cdc5-4b5e-af46-e75c7e52fe89', { waitUntil: 'load' });
await p.waitForTimeout(6000);
const sheets = await p.locator('[class*="cs-sheet"], .cs-sheet').count();
const body = (await p.locator('body').innerText()).slice(-400);
console.log('sheets:', sheets);
console.log('tail:', JSON.stringify(body));
if (sheets > 0) {
  await p.emulateMedia({ media: 'print' });
  await p.waitForTimeout(800);
  await p.pdf({ path: '/downloads/staff-single-certificate.pdf', preferCSSPageSize: true, printBackground: true });
  console.log('pdf written');
}
await b.close();
