#!/usr/bin/env node
/**
 * The sheet the owner judges the female wording on: a rank certificate for a female member, with the stage, the level
 * and the verb all in her form on one paper — «رتبة مرشدة ثانية» and «قد أتمّت بنجاح متطلبات».
 *
 * It renders from the same design and the same wording functions the app uses, so what is approved here is what the
 * print path draws. Both forms are written, because the point of the comparison is that nothing else moves.
 *
 *   node design/certificates/stage-female.mjs [outDir]
 */
import { renderComparison, renderJobs } from './sheet.mjs';
import { KINDS, kindJob } from './kinds.mjs';

const out = process.argv[2] ?? '/tmp/certificate-stage';
const rank = KINDS.find((kind) => kind.file === 'kind-1-rank');

const male = kindJob(rank, 0, { gender: 'male', memberName: 'ياسين سالم', file: 'stage-rank-male' });
const female = kindJob(rank, 0, { gender: 'female', memberName: 'ملك سامي', file: 'stage-rank-female' });

await renderJobs([female], out);
await renderComparison(
  [
    { ...male, caption: 'ذكر — «رتبة كشاف ثانٍ» / «قد أتم بنجاح متطلبات»' },
    { ...female, caption: 'أنثى — «رتبة مرشدة ثانية» / «قد أتمّت بنجاح متطلبات»' },
  ],
  out,
  'stage-rank-both',
);
