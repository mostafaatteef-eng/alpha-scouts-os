/**
 * The six certificate kinds, as designs to render.
 *
 * The module defines them (`CERTIFICATE_KINDS` in src/core/certificates); this file says what each one prints on the
 * approved illustrated sheet. Each kind carries a different fact, so each prints a different sentence: a rank, a badge
 * and an activity are completions of a record, a participation is taking part, a service certificate prints only what
 * the issuer wrote as its subject, and an appreciation thanks someone rather than certifying a completion.
 *
 * No gendered word is typed here. A verb is a token (`{verb:completed}`) that the person's own record fills, so the
 * same design prints «قد أتمّ» or «قد أتمّت» without a second template.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SAMPLE } from './sheet.mjs';
import { rankLabel } from './wording.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const templates = JSON.parse(readFileSync(path.join(here, 'templates.json'), 'utf8'));
export const illustrated = templates.find((t) => t.code === 'alpha-illustrated');

const ORG_SENTENCE = 'تشهد مجموعات ألفا الكشفية والإرشادية بأن';

export const KINDS = [
  // A rank certificate names the rank, and the rank has two forms: the stage in the member's own spelling and the
  // level's ordinal. The award line is composed from the record by the same function the app uses, never typed here.
  {
    file: 'kind-1-rank',
    title: 'شهادة ترقية',
    verb: '{verb:completed} بنجاح متطلبات',
    rank: { stageAr: 'كشاف', stageFemaleAr: 'مرشدة', level: 2 },
  },
  { file: 'kind-2-badge', title: 'شهادة نيل شارة', verb: '{verb:completed} بنجاح متطلبات', subject: 'شارة الطيار الشراعي' },
  { file: 'kind-3-activity', title: 'شهادة إتمام نشاط', verb: '{verb:completed} بنجاح', subject: 'معسكر الشتاء التدريبي' },
  // A service certificate prints the subject verbatim: the hours are the issuer's words, not a number this sheet
  // computes from the service register. The verb stays because «تشهد … بأن [name] ٢٤ ساعة» has no predicate; it adds no
  // fact the subject does not already carry.
  { file: 'kind-4-service', title: 'شهادة خدمة مجتمع', verb: '{verb:performed}', subject: '٢٤ ساعة' },
  { file: 'kind-5-participation', title: 'شهادة مشاركة', verb: '{verb:participated} في', subject: 'معسكر الشتاء التدريبي' },
  // Appreciation thanks; it does not certify a completion, so even the organisation's line changes, and no verb of
  // completion appears at all.
  {
    file: 'kind-6-appreciation',
    title: 'شهادة تقدير',
    org: 'تتقدّم مجموعات ألفا الكشفية والإرشادية بالشكر والتقدير إلى',
    verb: 'على الإسهام في',
    subject: 'تنظيم معسكر الشتاء التدريبي',
  },
];

const FIELD = { title: 0, org: 1, verb: 3, subject: 4, activity: 5, rank: 6, serial: 12, code: 13 };

/** One kind as a render job. `gender` is what the person's record carries: 'male', 'female', or null for unknown. */
export function kindJob(kind, index, { gender = null, memberName = SAMPLE.member_name, file = kind.file } = {}) {
  const fields = illustrated.fields.map((field) => ({ ...field }));
  fields[FIELD.title].labelAr = kind.title;
  fields[FIELD.org].labelAr = kind.org ?? ORG_SENTENCE;
  fields[FIELD.verb].labelAr = kind.verb;
  return {
    file,
    template: { ...illustrated, fields },
    gender,
    sample: {
      ...SAMPLE,
      member_name: memberName,
      // A kind that carries a rank composes its award line from the record; the rest print the subject the issuer typed.
      subject: kind.rank ? rankLabel(kind.rank, gender) : kind.subject,
      // One award line per kind: the record's own name is inside the subject, so the record fields stay empty rather
      // than printing the same words twice.
      activity: '',
      rank: '',
      serial: `ASOS-2026-00014${index + 1}`,
      verification_code: `QK7M2P9XR${index + 1}`,
      memberGender: gender,
    },
  };
}
