#!/usr/bin/env node
// Validates an import file before anything is written: the preview the phase asks for, and the only thing that runs
// today. Nothing here touches a database — it reads a CSV, checks every row against the same rules the migrations
// enforce, and prints what would be created, what would stay a draft, and what would be refused and why.
//
// The rules it checks are the schema's own, copied deliberately rather than re-invented:
//   * the six issuing bodies are a closed list (`reference_sources.body`);
//   * a stage code must be one the group actually has — the nine movement stages are the default, and `--stages` takes
//     the real list from an export when a group names them differently;
//   * a row with no Arabic text is accepted **as a draft**: the phase's rule is that content without an official source
//     stays Draft until the educational reviewer approves it, and a validator that refused it would push people to
//     invent wording to get past the gate;
//   * a row that claims to be approved must have a source with a link or a document, and Arabic text.
//
// Usage: node scripts/validate-content-import.mjs docs/templates/promise-law.csv
//        node scripts/validate-content-import.mjs docs/templates/references.csv --stages cubs,scouts
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const BODIES = ['egyptian_federation', 'egyptian_association', 'wosm', 'wagggs', 'arab_region', 'alpha_group'];
const DEFAULT_STAGES = ['cubs', 'ashbal', 'zahrat', 'scouts', 'murshidat', 'mutaqaddim', 'mutaqaddimat', 'jawala', 'jawalat'];

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const stagesArg = args.find((a) => a.startsWith('--stages='));
const stages = new Set(stagesArg ? stagesArg.split('=')[1].split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_STAGES);

if (!file) {
  console.error('usage: node scripts/validate-content-import.mjs <file.csv> [--stages=code,code]');
  process.exit(2);
}

/** A CSV reader small enough to read: quoted fields, doubled quotes, commas and newlines inside quotes. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

const REQUIRED = {
  'promise-law': ['code', 'title_ar'],
  references: ['body', 'title_ar'],
};

const text = await readFile(path.resolve(file), 'utf8');
const [header, ...rows] = parseCsv(text);
if (!header) {
  console.error('the file has no header row');
  process.exit(1);
}
const columns = header.map((c) => c.trim());
const kind = columns.includes('code') ? 'promise-law' : 'references';
const missing = REQUIRED[kind].filter((c) => !columns.includes(c));
if (missing.length) {
  console.error(`refused: the ${kind} template needs the column(s) ${missing.join(', ')}`);
  process.exit(1);
}

const accepted = [];
const drafts = [];
const refused = [];
const seen = new Set();

rows.forEach((cells, index) => {
  const row = Object.fromEntries(columns.map((c, i) => [c, (cells[i] ?? '').trim()]));
  const line = index + 2;
  const problems = [];

  for (const column of REQUIRED[kind]) {
    if (!row[column]) problems.push(`${column} is empty`);
  }

  if (kind === 'references' && row.body && !BODIES.includes(row.body)) {
    problems.push(`body "${row.body}" is not one of the six issuing bodies`);
  }

  const stageList = (row.stage_codes ?? '').split(/[;|]/).map((s) => s.trim()).filter(Boolean);
  const unknownStages = stageList.filter((s) => !stages.has(s));
  if (unknownStages.length) problems.push(`unknown stage code(s): ${unknownStages.join(', ')}`);

  const identity = kind === 'promise-law'
    ? `${row.code}|${stageList.sort().join(',')}`
    : `${row.body}|${row.title_ar}|${row.version_label ?? ''}`;
  if (seen.has(identity)) problems.push('the same row appears twice in this file');
  seen.add(identity);

  if (problems.length) {
    refused.push({ line, row, problems });
    return;
  }

  const hasText = Boolean(row.text_ar);
  const hasSource = Boolean(row.reference_url || row.document_path || row.source_url);
  // Nothing in the file can claim approval: approval is a reviewer's act against an approved source in the register,
  // and an import is not a reviewer. Every row lands as a draft, and says why when it has no source.
  const outcome = { line, row, state: 'draft', reason: hasText ? 'text present, awaiting review' : 'no text yet' };
  if (!hasSource) outcome.reason += '; no source cited';
  (hasText ? accepted : drafts).push(outcome);
});

console.log(`${path.basename(file)} — ${kind}, ${rows.length} row(s)`);
console.log(`  would be created as a draft with text: ${accepted.length}`);
for (const item of accepted) console.log(`    line ${item.line}: ${item.row.title_ar} — ${item.reason}`);
console.log(`  would be created as a draft without text: ${drafts.length}`);
for (const item of drafts) console.log(`    line ${item.line}: ${item.row.title_ar} — ${item.reason}`);
console.log(`  refused: ${refused.length}`);
for (const item of refused) console.log(`    line ${item.line}: ${item.problems.join('; ')}`);
console.log('\nNothing was written. An import lands as drafts; approval is a reviewer\'s act, not a file\'s.');
process.exitCode = refused.length ? 1 : 0;
