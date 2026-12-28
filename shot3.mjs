import { chromium } from 'playwright';
const browser = await chromium.launch();
for (const width of [390, 1440]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  await page.goto('http://localhost:5199/#/dev/preview/references', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const heading = await page.locator('h1').first().textContent();
  await page.screenshot({ path: `/downloads/references-renamed-${width}.png`, fullPage: true });
  console.log(JSON.stringify({ width, heading }));
  await page.close();
}
await browser.close();
