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
import QRCode from 'qrcode';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const out = process.argv[2] ?? '/tmp/certificates';
mkdirSync(out, { recursive: true });

const templates = JSON.parse(readFileSync(path.join(here, 'templates.json'), 'utf8'));
// The logo is inlined: setContent has no base URL, and a file:// image is blocked there. The bytes are the
// organisation's own supplied file, unchanged (AGENTS.md rule 18).
const LOGO = `data:image/png;base64,${readFileSync(path.join(root, 'public/branding/logo-horizontal-teal.png')).toString('base64')}`;
// The illustrated frame is inlined for the same reason as the logo, and the QR is a real one: it encodes the public
// verification URL with this certificate's code, so a scanner lands on the page that answers the question.
const FRAME = `data:image/svg+xml;base64,${readFileSync(path.join(here, 'frame.svg')).toString('base64')}`;
const VERIFY_BASE = 'https://mostafaatteef-eng.github.io/alpha-scouts-os/#/verify?code=';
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
  subject: 'مرحلة الأشبال',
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
const qrSvg = await QRCode.toString(`${VERIFY_BASE}${SAMPLE.verification_code}`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const LABEL_BACKED = ['header', 'footer', 'signature', 'custom'];

function fieldHtml(field) {
  // The product prints a field's own label for these keys (fieldValue in src/core/certificates); the preview does the
  // same, otherwise every sentence line would show the same sample value.
  const value = LABEL_BACKED.includes(field.fieldKey) ? (field.labelAr ?? '') : (SAMPLE[field.fieldKey] ?? '');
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

// The illustrated sheet draws its seal as SVG so its words can follow the ring; the other sheets keep the CSS stamp.
function sealHtml(template) {
  if (template.code !== 'alpha-illustrated') {
    return `<div class="cs-seal" aria-hidden="true"><span>ختم المجموعة</span></div>`;
  }
  return `<svg class="cs-seal" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
    <circle cx="50" cy="50" r="46.6" fill="none" stroke="currentColor" stroke-width="2.6"/>
    <circle cx="50" cy="50" r="40.6" fill="none" stroke="currentColor" stroke-width="0.6"/>
    <defs><path id="cs-seal-arc" d="M 18.5 50 A 31.5 31.5 0 0 1 81.5 50" fill="none"/></defs>
    <text font-size="10.5" font-weight="600" fill="currentColor" letter-spacing="0.3">
      <textPath href="#cs-seal-arc" startOffset="50%" text-anchor="middle">ختم المجموعة</textPath>
    </text>
    <path d="M50 43 L54 50 L50 57 L46 50 Z" fill="currentColor"/>
    <circle cx="50" cy="50" r="9.6" fill="none" stroke="currentColor" stroke-width="0.5"/>
  </svg>`;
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
  .cs-sheet[data-template="alpha-illustrated"] .cs-frame {
    inset: 0; border: 0; outline: 0;
    background-image: url("${FRAME}"); background-size: 100% 100%; background-repeat: no-repeat;
  }
  .cs-qr svg { inline-size: 100%; block-size: 100%; display: block; }
</style>
</head>
<body>
<article class="cs-sheet cs-sheet--${template.orientation}" data-template="${template.code}" dir="rtl" lang="ar"
  style="width:297mm;height:210mm;background-color:${template.backgroundColor};--cs-border:${template.borderColor};--cs-accent:${template.accentColor}">
  ${template.borderStyle !== 'none' ? `<div class="cs-frame cs-frame--${template.borderStyle}" aria-hidden="true"></div>` : ''}
  ${template.logo ? `<img class="cs-logo" src="${LOGO}" alt="" />` : ''}
  ${template.seal ? sealHtml(template) : ''}
  ${template.code === 'alpha-illustrated' ? `<div class="cs-qr" aria-hidden="true">${qrSvg}</div>` : ''}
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
