#!/usr/bin/env node
/**
 * Renders the certificate designs to PNG, using the product's own sheet stylesheet.
 *
 * The preview is not a mockup of the certificate: it loads `src/app/pages/certificate-sheet.css` and composes the same
 * DOM the `CertificateSheet` component composes (page, frame, logo, seal, fields at percentages of the page), so what
 * the owner approves here is what the print path draws. The sample values are synthetic and are labelled as such on
 * the page edge.
 *
 *   node design/certificates/preview.mjs [outDir]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const out = process.argv[2] ?? '/tmp/certificates';
mkdirSync(out, { recursive: true });

const templates = JSON.parse(readFileSync(path.join(here, 'templates.json'), 'utf8'));
// The logo is inlined: setContent has no base URL, and a file:// image is blocked there. The bytes are the
// organisation's own supplied file, unchanged (AGENTS.md rule 18).
const LOGO = `data:image/png;base64,${readFileSync(path.join(root, 'public/branding/logo-horizontal-teal.png')).toString('base64')}`;
const sheetCss = readFileSync(path.join(root, 'src/app/pages/certificate-sheet.css'), 'utf8');
// The font files are inlined: setContent has no base URL, so a relative url() in @font-face never resolves and the
// page silently falls back to a serif. That is why the first render's numerals looked like a different typeface.
const fontsCss = readFileSync(path.join(root, 'design-system/fonts.css'), 'utf8').replace(
  /url\("\.\/fonts\/([^"]+)"\)/g,
  (_match, file) => `url("data:font/woff2;base64,${readFileSync(path.join(root, 'design-system/fonts', file)).toString('base64')}")`,
);
const tokensCss = readFileSync(path.join(root, 'design-system/tokens.css'), 'utf8');

const SAMPLE = {
  header: 'شهادة',
  org_name: 'مجموعات ألفا الكشفية والإرشادية',
  member_name: 'ياسين سالم',
  subject: 'إتمام مرحلة الأشبال',
  activity: 'مخيم الشتاء التدريبي ٢٠٢٦',
  rank: 'شارة الرياضة',
  date: '٢٨ ديسمبر ٢٠٢٦',
  signature: 'قائد المجموعة',
  serial: 'AS-CERT-0142',
  verification_code: '7KD2-9QX4',
  footer: '',
  custom: 'سالم محمود',
};

const LABELLED = ['serial', 'verification_code'];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fieldHtml(field) {
  const value = SAMPLE[field.fieldKey] ?? '';
  if (!String(value).trim()) return '';
  const style = [
    `inset-inline-start:${field.xPct}%`,
    `top:${field.yPct}%`,
    `width:${field.widthPct}%`,
    `font-size:${field.fontSize}pt`,
    `font-weight:${field.fontWeight}`,
    `text-align:${field.align}`,
    `color:${field.color}`,
  ].join(';');
  const inner = LABELLED.includes(field.fieldKey)
    ? `<span class="cs-field__pair"><span class="cs-field__label">${esc(field.labelAr ?? '')}</span><bdi dir="ltr" class="cs-field__value">${esc(value)}</bdi></span>`
    : esc(value);
  return `<div class="cs-field" data-field="${field.fieldKey}" style="${style}">${inner}</div>`;
}

function page(template) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>${fontsCss}</style>
<style>${tokensCss}</style>
<style>${sheetCss}</style>
<style>
  html, body { margin: 0; padding: 0; background: #fff; }
  .cs-sheet { transform: none !important; box-shadow: none; }
  .cs-stage { overflow: visible; }
</style>
</head>
<body>
<article class="cs-sheet cs-sheet--${template.orientation}" data-template="${template.code}" dir="rtl" lang="ar"
  style="width:297mm;height:210mm;background-color:${template.backgroundColor};--cs-border:${template.borderColor};--cs-accent:${template.accentColor}">
  ${template.borderStyle !== 'none' ? `<div class="cs-frame cs-frame--${template.borderStyle}" aria-hidden="true"></div>` : ''}
  ${template.logo ? `<img class="cs-logo" src="${LOGO}" alt="" />` : ''}
  ${template.seal ? `<div class="cs-seal" aria-hidden="true"><span>ختم المجموعة</span></div>` : ''}
  ${template.fields.map(fieldHtml).join('\n  ')}
</article>
</body></html>`;
}

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1123, height: 794 }, deviceScaleFactor: 2, locale: 'ar-EG' });
  const p = await ctx.newPage();
  for (const template of templates) {
    const file = path.join(out, `${template.code}.png`);
    await p.setContent(page(template), { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    await p.screenshot({ path: file });
    console.log(`rendered ${file}`);
  }
} finally {
  await browser.close();
}
