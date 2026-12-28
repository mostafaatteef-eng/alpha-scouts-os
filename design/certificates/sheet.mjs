/**
 * The shared page builder for the certificate design previews.
 *
 * The preview is not a mockup of the certificate: it loads `src/app/pages/certificate-sheet.css` and composes the same
 * DOM the `CertificateSheet` component composes (page, frame, logo, seal, fields at percentages of the page), so what
 * the owner approves here is what the print path draws. Both `preview.mjs` (one PNG per design) and
 * `kinds-preview.mjs` (one PNG per certificate kind) render through this file, so a design and a kind can never
 * disagree about how the paper is built.
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import QRCode from 'qrcode';
import path from 'node:path';
import { resolveWording } from './wording.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');

// The logo is inlined: setContent has no base URL, and a file:// image is blocked there. The bytes are the
// organisation's own supplied file, unchanged (AGENTS.md rule 18).
const LOGO = `data:image/png;base64,${readFileSync(path.join(root, 'public/branding/logo-horizontal-teal.png')).toString('base64')}`;
// The illustrated frame is inlined for the same reason as the logo, and the QR is a real one: it encodes the public
// verification URL with this certificate's code, so a scanner lands on the page that answers the question.
const FRAME = `data:image/svg+xml;base64,${readFileSync(path.join(here, 'frame.svg')).toString('base64')}`;
// setContent has no base URL, so the stylesheet's own image URLs are swapped for data URIs in the preview only.
const EMBLEM = `data:image/png;base64,${readFileSync(path.join(root, 'public/branding/emblem-ink.png')).toString('base64')}`;
// The same URL the sheet component builds (`verifyUrl` in src/app/pages/CertificateQr.tsx): the public check page with
// this certificate's own two numbers in it. Change one and change the other.
const VERIFY_BASE = 'https://mostafaatteef-eng.github.io/alpha-scouts-os/#/verify';
const sheetCss = readFileSync(path.join(root, 'src/app/pages/certificate-sheet.css'), 'utf8');
// The font files are inlined: setContent has no base URL, so a relative url() in @font-face never resolves and the
// page silently falls back to a serif. That is why the first render's numerals looked like a different typeface.
const fontsCss = readFileSync(path.join(root, 'design-system/fonts.css'), 'utf8').replace(
  /url\("\.\/fonts\/([^"]+)"\)/g,
  (_match, file) => `url("data:font/woff2;base64,${readFileSync(path.join(root, 'design-system/fonts', file)).toString('base64')}")`,
);
const tokensCss = readFileSync(path.join(root, 'design-system/tokens.css'), 'utf8');

export const SAMPLE = {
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
const LABEL_BACKED = ['header', 'footer', 'signature', 'custom'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fieldHtml(field, sample, gender) {
  // The product prints a field's own label for these keys (fieldValue in src/core/certificates); the preview does the
  // same, otherwise every sentence line would show the same sample value.
  const value = LABEL_BACKED.includes(field.fieldKey)
    ? resolveWording(field.labelAr ?? '', gender)
    : (sample[field.fieldKey] ?? '');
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

function sealHtml() {
  return `<div class="cs-seal" aria-hidden="true"><span>ختم المجموعة</span></div>`;
}

function stylesHtml() {
  return `<style>${fontsCss}</style>
<style>${tokensCss}</style>
<style>${sheetCss.replace(/url\("\/branding\/emblem-ink\.png"\)/g, `url("${EMBLEM}")`)}</style>
<style>
  html, body { margin: 0; padding: 0; background: #fff; }
  .cs-sheet { transform: none !important; box-shadow: none; }
  .cs-stage { overflow: visible; }
  .cs-sheet[data-template="alpha-illustrated"] .cs-frame {
    inset: 0; border: 0; outline: 0;
    background-image: url("${FRAME}"); background-size: 100% 100%; background-repeat: no-repeat;
  }
  .cs-qr svg { inline-size: 100%; block-size: 100%; display: block; }
</style>`;
}

/** One sheet, as markup. Shared by the single-page render and the comparison render. */
export function sheetMarkup(template, sample = SAMPLE, gender = sample.memberGender ?? null) {
  const qrSvg = QRCodeSync(sample.serial, sample.verification_code);
  return `<article class="cs-sheet cs-sheet--${template.orientation}" data-template="${template.code}" dir="rtl" lang="ar"
  style="width:297mm;height:210mm;background-color:${template.backgroundColor};--cs-border:${template.borderColor};--cs-accent:${template.accentColor}">
  ${template.borderStyle !== 'none' ? `<div class="cs-frame cs-frame--${template.borderStyle}" aria-hidden="true"></div>` : ''}
  ${template.logo ? `<img class="cs-logo" src="${LOGO}" alt="" />` : ''}
  ${template.seal ? sealHtml() : ''}
  ${template.code === 'alpha-illustrated' ? `<div class="cs-qr" aria-hidden="true">${qrSvg}</div>` : ''}
  ${template.fields.map((f) => fieldHtml(f, sample, gender)).join('\n  ')}
</article>`;
}

export function pageHtml(template, sample = SAMPLE, gender = sample.memberGender ?? null) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
${stylesHtml()}
</head>
<body>
${sheetMarkup(template, sample, gender)}
</body></html>`;
}

/**
 * Two sheets in one image, each captioned, for a judgement that is only possible when both are in front of you: does
 * the female verb sit correctly in the line, and does the type hold its position. The sheets are stacked rather than
 * placed left to right because a landscape A4 sheet is already wider than any screen.
 */
export async function renderComparison(jobs, out, file) {
  mkdirSync(out, { recursive: true });
  const body = jobs
    .map(
      (job) => `<section class="cmp">
  <p class="cmp-cap">${esc(job.caption)}</p>
  <div class="cmp-sheet">${sheetMarkup(job.template, job.sample ?? SAMPLE, job.gender ?? null)}</div>
</section>`,
    )
    .join('\n');
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
${stylesHtml()}
<style>
  /* The sheet is a physical A4 and never re-flows, so the comparison scales it rather than laying it out again: the
     box is the scaled size and the sheet is transformed inside it; CSS zoom clipped the frame. */
  html, body { margin: 0; padding: 0; background: #F4F1EA; width: 194mm; }
  .cmp { padding: 5mm 8mm 3mm; }
  .cmp-cap { margin: 0 0 3mm; font-family: 'IBM Plex Sans Arabic', sans-serif; font-size: 12pt; font-weight: 600; color: #123D40; }
  .cmp-sheet { position: relative; inline-size: 178.2mm; block-size: 126mm; overflow: hidden; box-shadow: 0 0 0 0.3mm #C7A15C; }
  .cmp-sheet > .cs-sheet { position: absolute; left: 0; top: 0; transform: scale(0.6) !important; transform-origin: top left; }
</style>
</head>
<body>
${body}
</body></html>`;

  const browser = await chromium.launch();
  try {
    // The viewport is the comparison's own width (194mm at 96dpi), so the image has no empty margin beside it.
    const ctx = await browser.newContext({ viewport: { width: 734, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const p = await ctx.newPage();
    await p.setContent(html, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    const target = path.join(out, `${file}.png`);
    await p.screenshot({ path: target, fullPage: true });
    console.log(`rendered ${target}`);
  } finally {
    await browser.close();
  }
}

/**
 * The QR is generated synchronously so the page builder can stay a plain function. `qrcode`'s `toString` with a
 * callback resolves on the same tick for a string payload, which is what this needs.
 */
const qrCache = new Map();
function QRCodeSync(serial, code) {
  const payload = `${VERIFY_BASE}?s=${encodeURIComponent(serial)}&c=${encodeURIComponent(code)}`;
  if (qrCache.has(payload)) return qrCache.get(payload);
  let out = '';
  QRCode.toString(payload, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }, (_err, svg) => {
    out = svg;
  });
  if (!out) throw new Error(`QR code for ${code} did not render synchronously`);
  qrCache.set(payload, out);
  return out;
}

/** Renders one PNG per job. A job is `{ file, template, sample }`. */
export async function renderJobs(jobs, out) {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1123, height: 794 }, deviceScaleFactor: 2, locale: 'ar-EG' });
    const p = await ctx.newPage();
    for (const job of jobs) {
      const file = path.join(out, `${job.file}.png`);
      await p.setContent(pageHtml(job.template, job.sample ?? SAMPLE), { waitUntil: 'load' });
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(300);
      await p.screenshot({ path: file });
      console.log(`rendered ${file}`);
    }
  } finally {
    await browser.close();
  }
}
