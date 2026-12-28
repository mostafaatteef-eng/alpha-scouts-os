import { chromium } from 'playwright';

const url = 'http://localhost:5199/#/dev/preview/promise-law';
const widths = [320, 390, 1440];

const browser = await chromium.launch();
for (const width of widths) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const title = await page.title();
  const heading = await page.locator('h1').first().textContent().catch(() => null);
  const counters = await page.locator('.pl-counters li').allTextContents().catch(() => []);
  const cards = await page.locator('.pl-card').count();
  await page.screenshot({ path: `/downloads/promise-law-${width}.png`, fullPage: true });
  console.log(JSON.stringify({ width, title, heading, counters, cards }));
  await page.close();
}
await browser.close();
