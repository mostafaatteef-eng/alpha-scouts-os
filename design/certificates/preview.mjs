#!/usr/bin/env node
/**
 * Renders the certificate designs to PNG, using the product's own sheet stylesheet.
 *
 * The page is composed by `sheet.mjs`, which `kinds-preview.mjs` shares: it loads `src/app/pages/certificate-sheet.css`
 * and composes the same DOM the `CertificateSheet` component composes (page, frame, logo, seal, QR, fields at
 * percentages of the page), so what the owner approves here is what the print path draws. The sample values are
 * synthetic.
 *
 *   node design/certificates/preview.mjs [outDir]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderJobs } from './sheet.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const out = process.argv[2] ?? '/tmp/certificates';
const templates = JSON.parse(readFileSync(path.join(here, 'templates.json'), 'utf8'));

await renderJobs(
  templates.map((template) => ({ file: template.code, template })),
  out,
);
