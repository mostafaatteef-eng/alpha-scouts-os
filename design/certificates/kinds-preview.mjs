#!/usr/bin/env node
/**
 * Renders one PNG per certificate kind, all on the approved illustrated sheet.
 *
 * The module defines six kinds (CERTIFICATE_KINDS in src/core/certificates). Each kind carries a different fact, so
 * each one prints a different sentence: a rank, a badge and an activity are completions of a record, a participation
 * is taking part, a service certificate prints only what the issuer wrote as its subject, and an appreciation thanks
 * someone rather than certifying a completion. The wording below is design-time text carried by the template (the same
 * mechanism as `header`, `signature` and `footer`); the subject is the value the issuer types at issue time.
 *
 *   node design/certificates/kinds-preview.mjs [outDir]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderJobs, SAMPLE } from './sheet.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const out = process.argv[2] ?? '/tmp/certificate-kinds';
const templates = JSON.parse(readFileSync(path.join(here, 'templates.json'), 'utf8'));
const illustrated = templates.find((t) => t.code === 'alpha-illustrated');

const ORG_SENTENCE = 'تشهد مجموعات ألفا الكشفية والإرشادية بأن';

/**
 * The six kinds, in the module's own order, with the sentence each one prints.
 *
 * `verb` is the fixed line under the name; an empty verb prints nothing rather than a claim. `subject` stands in for
 * the value the issuer types (and which the database freezes into the snapshot).
 */
const KINDS = [
  { file: 'kind-1-rank', title: 'شهادة ترقية', verb: 'قد أتم بنجاح متطلبات', subject: 'رتبة كشاف ثانٍ' },
  { file: 'kind-2-badge', title: 'شهادة نيل شارة', verb: 'قد أتم بنجاح متطلبات', subject: 'شارة الطيار الشراعي' },
  { file: 'kind-3-activity', title: 'شهادة إتمام نشاط', verb: 'قد أتم بنجاح', subject: 'معسكر الشتاء التدريبي' },
  // A service certificate prints the subject verbatim: the hours are the issuer's words, not a number this sheet
  // computes from the service register. The verb stays because «تشهد … بأن [name] ٢٤ ساعة خدمة مجتمع» has no predicate;
  // it adds no fact the subject does not already carry.
  { file: 'kind-4-service', title: 'شهادة خدمة مجتمع', verb: 'قد أدّى', subject: '٢٤ ساعة' },
  { file: 'kind-5-participation', title: 'شهادة مشاركة', verb: 'قد شارك في', subject: 'معسكر الشتاء التدريبي' },
  // Appreciation thanks; it does not certify a completion, so even the organisation's line changes.
  {
    file: 'kind-6-appreciation',
    title: 'شهادة تقدير',
    org: 'تتقدّم مجموعات ألفا الكشفية والإرشادية بالشكر والتقدير إلى',
    verb: 'على الإسهام في',
    subject: 'تنظيم معسكر الشتاء التدريبي',
  },
];

const FIELD = { title: 0, org: 1, verb: 3, subject: 4, activity: 5, rank: 6, serial: 12, code: 13 };

const jobs = KINDS.map((kind, index) => {
  const fields = illustrated.fields.map((field) => ({ ...field }));
  fields[FIELD.title].labelAr = kind.title;
  fields[FIELD.org].labelAr = kind.org ?? ORG_SENTENCE;
  fields[FIELD.verb].labelAr = kind.verb;
  return {
    file: kind.file,
    template: { ...illustrated, fields },
    sample: {
      ...SAMPLE,
      subject: kind.subject,
      // One award line per kind: the record's own name is inside the subject, so the record fields stay empty rather
      // than printing the same words twice.
      activity: '',
      rank: '',
      serial: `ASOS-2026-00014${index + 1}`,
      verification_code: `QK7M2P9XR${index + 1}`,
    },
  };
});

await renderJobs(jobs, out);
