#!/usr/bin/env node
/**
 * One kind, twice: the same sheet for a male member and for a female one, in a single comparison image.
 *
 * This is the check the owner asked for — that «قد أتمّت متطلبات» sits correctly in the line and the type does not
 * shift — so it is one comparison, not six. Both sheets also land as their own PNGs, because a comparison image is for
 * judging and a sheet is for keeping.
 *
 *   node design/certificates/gender-compare.mjs [outDir]
 */
import { renderComparison, renderJobs } from './sheet.mjs';
import { KINDS, kindJob } from './kinds.mjs';

const out = process.argv[2] ?? '/tmp/certificate-gender';
const rank = KINDS.find((kind) => kind.file === 'kind-1-rank');

const male = kindJob(rank, 0, { gender: 'male', memberName: 'ياسين سالم', file: 'rank-male' });
const female = kindJob(rank, 0, { gender: 'female', memberName: 'ملك سامي', file: 'rank-female' });

await renderJobs([male, female], out);
await renderComparison(
  [
    { ...male, caption: 'ذكر — «قد أتم بنجاح متطلبات»' },
    { ...female, caption: 'أنثى — «قد أتمّت بنجاح متطلبات»' },
  ],
  out,
  'rank-male-female',
);
