#!/usr/bin/env node
/**
 * Renders one PNG per certificate kind, all on the approved illustrated sheet, in the masculine form — which is what
 * the paper prints for a record with no gender on file.
 *
 *   node design/certificates/kinds-preview.mjs [outDir]
 */
import { renderJobs } from './sheet.mjs';
import { KINDS, kindJob } from './kinds.mjs';

const out = process.argv[2] ?? '/tmp/certificate-kinds';
await renderJobs(KINDS.map((kind, index) => kindJob(kind, index)), out);
