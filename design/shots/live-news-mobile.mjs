import { chromium } from '@playwright/test';
const url = 'https://mostafaatteef-eng.github.io/alpha-scouts-os/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ar-EG', isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(4000);
const state = await page.evaluate(() => {
  const feature = document.querySelector('.lp-feature__media img');
  const gallery = [...document.querySelectorAll('.lp-gallery img')].slice(0, 3);
  const info = (img) => {
    if (!img) return null;
    const box = img.getBoundingClientRect();
    const s = getComputedStyle(img);
    return { box: `${Math.round(box.width)}x${Math.round(box.height)}`, natural: `${img.naturalWidth}x${img.naturalHeight}`,
      fit: s.objectFit, ratio: s.aspectRatio, src: img.currentSrc.split('/').pop() };
  };
  return {
    feature: info(feature),
    gallery: gallery.map(info),
    viewerPresent: Boolean(document.querySelector('.iv-panel')),
    controls: document.querySelectorAll('.lp-feature__open, .lp-gallery__open').length,
    linksAroundImages: [...document.querySelectorAll('.lp-gallery a, .lp-feature a')].length,
  };
});
console.log(JSON.stringify(state, null, 1));
await page.screenshot({ path: '/downloads/asos-phase01/news/live-mobile-news.png', fullPage: false });
await browser.close();
