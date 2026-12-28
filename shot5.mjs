import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
await page.goto('http://localhost:5199/#/dev/preview/references', { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
const buttons = await page.locator('button').allTextContents();
await page.screenshot({ path: '/downloads/references-export-390.png', fullPage: false });
console.log(JSON.stringify({ buttons: buttons.map((b) => b.trim()).filter(Boolean) }));
await browser.close();
