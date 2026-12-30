#!/usr/bin/env node
/**
 * check-copy — the product may not talk about how it was built.
 *
 * A sentence about a database, a build, a migration or a bundle is a sentence about the software, not about the work
 * of the person reading it. The owner asked for every one of them to leave the product (2026-12-29), and then asked
 * that the rule flow through the whole system rather than a pass over the screens that happened to be open. So the
 * rule is a gate: this script reads every source of user-facing copy and fails the build on the families that must
 * never reach a reader.
 *
 * What it reads:
 *   * both locale files, every value, not only the keys a screen reads today;
 *   * `src/**` string literals, comments stripped, minus the development previews — that covers the module
 *     dictionaries (`src/core/access/copy.ts`) and the export headers in `src/core/reports`, which reach a spreadsheet
 *     and therefore a person;
 *   * the documents, against their own narrower list: they are the engineering record and name Supabase and migrations
 *     on purpose, but they may not speak as the side that produced the work.
 *
 * What it cannot read: a sentence assembled at runtime from fragments, and a string built from data. Those are found by
 * reading the screen, which is why the preview registry exists.
 *
 * Run: node scripts/check-copy.mjs        (npm run check:copy; part of npm run verify)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();

/** The families that must not reach a reader. Each one is a way the product used to talk about itself. */
const BANNED = [
  // the machine room
  { name: 'the database', pattern: /قاعدة البيانات|قواعد البيانات|الداتابيز|\bdatabase\b/i },
  { name: 'the build it is', pattern: /هذه النسخة|النسخة دي|\bthis build\b|\bthe build\b/i },
  { name: 'the server, addressed to the reader', pattern: /الخادم|السيرفر|\bbackend\b|\bthe server\b|\bthe backend\b/i },
  { name: 'the schema and the pipeline', pattern: /Supabase|سوبابيس|seed\.sql|مايجريشن|ميجريشن|\bmigrations?\b/i },
  { name: 'the connection state', pattern: /غير مهيأة|مش مهيأة|مش مضبوط|مش متصلة|مش متوصلة|متصلة بقاعدة|not connected|no database|database connection/i },
  // the reassurance that nothing was invented
  { name: 'invented data', pattern: /وهمي|مختلق|يُختلق|مُختلق|تقديري|fabricat|invented|synthetic data|\bplaceholder\b/i },
  // the naming the owner settled
  { name: 'the administrator, misnamed', pattern: /مسؤول النظام/ },
  { name: 'staff as a word for a person', pattern: /موظف|\bstaff\b/i },
  // the build's progress and the permission model, explained to the reader
  { name: 'the build is still being built', pattern: /بعض الشاشات لسه بتتجهز|still being built|under construction/i },
  { name: 'the permission model, described', pattern: /ما يظهر لك محدود|limited by your permissions|enforced on the server/i },
  // a gate explaining the routing model instead of saying what to do
  { name: 'the route explained', pattern: /المسار موجود|محتاج جلسة وصلاحية|the route exists|needs a session and a permission/i },
  // an instruction to the reader: the product states what is, it does not tell him which button to press to begin.
  // «مفيش تغيير لسه — اضغط حالة عشان تبدأ» shipped on the register and read as advice, and the gate had never seen the
  // family, so it passed 12,129 strings without it.
  { name: 'an instruction to press something to begin', pattern: /اضغط[^.]{0,40}(عشان|لـ|كي)?\s*(تبدأ|نبدأ|للبدء)|(press|click|tap)[^.]{0,40}\bto (start|begin)\b/i },
];

/**
 * The sentences the copy sweep removed, kept out of the record as well.
 *
 * The archive says what was decided, not the words that left (the owner, 30 December: «شيلها»). A document that quotes
 * one of these is quoting removed product copy back into the repository, which is how a sentence nobody wants returns
 * one honest-looking line at a time.
 */
const REMOVED_QUOTES = [
  'لا تُعرض أسماء وهمية',
  'النسخة دي مش متصلة بقاعدة البيانات',
  'الخدمة مش متاحة دلوقتي',
  'جرّب تاني بعد شوية',
  'كلّم مدير النظام',
  'لم يُختلق أي اسم',
  'الشاشة لا ترسم مخططًا وهميًا',
  'جارٍ تحميل الهيكل من قاعدة البيانات',
  'وضع المعاينة — بدون خادم',
  'No names are invented',
];

/** The documents' own list: the engineering record keeps its vocabulary, but not the voice of the producing side. */
const DOC_BANNED = [
  { name: 'the producing side', pattern: /this side\b|that side\b|provisioning agent|provider-side agent|another agent|this agent\b/i },
  { name: 'a removed sentence quoted back', pattern: new RegExp(REMOVED_QUOTES.join('|')) },
];

/** Legitimate uses: a phrase that carries a banned token without being about the software. */
const ALLOW = [
  'sample data',   // the rule-8 label on development data
];

const DOC_FILES = ['README.md', 'IMPLEMENTATION_STATUS.md', 'CHANGELOG.md', 'DECISIONS.md'];
const SKIP_SOURCE = [/(^|\/)preview\//, /Preview\.tsx$/, /\.test\./, /devSession\.ts$/, /\/auth\//, /\/supabase\//];

function stripComments(text) {
  const out = [];
  let inBlock = false;
  for (const line of text.split('\n')) {
    let s = line;
    if (inBlock) {
      const end = s.indexOf('*/');
      if (end === -1) { out.push(''); continue; }
      s = s.slice(end + 2);
      inBlock = false;
    }
    for (;;) {
      const start = s.indexOf('/*');
      if (start === -1) break;
      const end = s.indexOf('*/', start);
      if (end === -1) { s = s.slice(0, start); inBlock = true; break; }
      s = s.slice(0, start) + s.slice(end + 2);
    }
    const slashes = s.indexOf('//');
    if (slashes !== -1 && !/https?:\/\//.test(s.slice(Math.max(0, slashes - 6), slashes + 1))) s = s.slice(0, slashes);
    out.push(s);
  }
  return out;
}

const STRING = /(['"`])((?:\\.|(?!\1).)*)\1/g;

/**
 * Only sentences. A module path, an environment variable, a thrown error and a translation key are not copy: they
 * carry a banned token without ever being read by a person. A sentence has a space in it and is not a dotted key.
 */
const KEY_SHAPE = /^[a-z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const isSentence = (text) => text.includes(' ') && !text.includes('${') && !KEY_SHAPE.test(text) && !/^[\w./@:-]+$/.test(text);

function literalsOf(file) {
  const lines = stripComments(readFileSync(join(ROOT, file), 'utf8'));
  const found = [];
  lines.forEach((line, index) => {
    for (const match of line.matchAll(STRING)) if (isSentence(match[2])) found.push({ line: index + 1, text: match[2] });
  });
  return found;
}

function localeValues(file) {
  const doc = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
  const found = [];
  const walk = (node, path) => {
    if (typeof node === 'string') return found.push({ line: path, text: node });
    if (Array.isArray(node)) return node.forEach((child, i) => walk(child, `${path}[${i}]`));
    if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
  };
  walk(doc, '');
  return found;
}

function sourceFiles(dir) {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (SKIP_SOURCE.some((pattern) => pattern.test(rel))) return [];
    if (statSync(join(ROOT, rel)).isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx)$/.test(name) ? [rel] : [];
  });
}

const copySources = [
  ...['src/app/locales/ar.json', 'src/app/locales/en.json'].map((file) => ({ file, entries: localeValues(file) })),
  ...sourceFiles('src').map((file) => ({ file, entries: literalsOf(file) })),
];
const docSources = DOC_FILES.map((file) => ({
  file,
  entries: readFileSync(join(ROOT, file), 'utf8').split('\n').map((text, i) => ({ line: i + 1, text })),
}));

const failures = [];
const scan = (sources, families) => {
  for (const { file, entries } of sources) {
    for (const { line, text } of entries) {
      if (ALLOW.some((phrase) => text.toLowerCase().includes(phrase))) continue;
      for (const family of families) {
        if (family.pattern.test(text)) {
          failures.push({ file: relative(ROOT, file), line, family: family.name, text: text.trim().slice(0, 160) });
        }
      }
    }
  }
};
scan(copySources, BANNED);
scan(docSources, DOC_BANNED);

if (failures.length) {
  console.error(`check-copy: ${failures.length} sentence(s) talk about the software instead of the work.\n`);
  for (const failure of failures) {
    console.error(`  ${failure.file}:${failure.line}  [${failure.family}]`);
    console.error(`    ${failure.text}`);
  }
  console.error('\nEach line above is rewritten as what the reader needs, or deleted. See DECISIONS.md ADR-COPY-01.');
  process.exit(1);
}

const strings = copySources.reduce((sum, source) => sum + source.entries.length, 0);
console.log(
  `check-copy: ${copySources.length} copy sources, ${strings} strings, none of the ${BANNED.length} banned families; ` +
  `${docSources.length} documents, none of the ${DOC_BANNED.length} document families.`,
);
