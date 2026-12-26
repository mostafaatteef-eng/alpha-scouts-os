#!/usr/bin/env node
// Applies the migrations and the seed files to an in-process PostgreSQL (PGlite)
// and asserts that the reference configuration actually lands. This is the check
// that the seed files are valid SQL and that the nine confirmed stages exist;
// it never touches a remote database.
// Usage: node db/scripts/seed.mjs [--with-synthetic]
import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.ASOS_ROOT ?? path.resolve(here, '..', '..');
const withSynthetic = process.argv.includes('--with-synthetic');

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
const run = async (file) => db.exec(await readFile(file, 'utf8'));

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

await run(path.join(root, 'tests/db/support/00-auth-shim.sql'));
for (const file of (await readdir(path.join(root, 'supabase/migrations'))).filter((f) => f.endsWith('.sql')).sort()) {
  await run(path.join(root, 'supabase/migrations', file));
}
await run(path.join(root, 'supabase/seed.sql'));

const stages = await q(`select gender, code, name_ar, min_age, max_age from scout_stages order by sort_order`);
check('seed: nine scout stages', stages.length === 9, `${stages.length} rows`);
check('seed: البراعم is one shared stage', stages.filter((s) => s.gender === 'mixed').length === 1);
check('seed: four male and four female stages',
  stages.filter((s) => s.gender === 'male').length === 4 && stages.filter((s) => s.gender === 'female').length === 4);

const positions = await q(`select code, is_defined from position_definitions order by sort_order`);
check('seed: fifteen position codes', positions.length === 15, `${positions.length} rows`);
check('seed: no position is defined without a source', positions.every((p) => p.is_defined === false));

const types = await q(`select code from subunit_types order by sort_order`);
check('seed: three group types', types.map((t) => t.code).join(',') === 'patrol,six,raht', types.map((t) => t.code).join(','));

const seasons = await q(`select count(*)::int n from scout_seasons where is_current`);
check('seed: exactly one current season', seasons[0].n === 1);

const members = await q(`select count(*)::int n from members`);
check('seed: no member data is seeded', members[0].n === 0);
// Reference data only: a real database receives the organisation and its configuration, never
// operational records. This guard fails the moment someone adds a sample record to seed.sql.
for (const [table, label] of [
  ['applications', 'applications'],
  ['attendance', 'attendance'],
  ['transactions', 'money'],
  ['guardians', 'guardians'],
  ['units', 'units'],
]) {
  const rows = await q(`select count(*)::int n from ${table}`);
  check(`seed: no operational ${label} rows in the reference seed`, rows[0].n === 0, `${rows[0].n} rows`);
}

if (withSynthetic) {
  await run(path.join(root, 'supabase/seed/dev-synthetic.sql'));
  const units = await q(`select count(*)::int n from units where is_synthetic`);
  check('synthetic: example units load and are flagged', units[0].n === 5, `${units[0].n} units`);
  const tree = await q(`select count(*)::int n from app.org_tree((select id from organizations where code='alpha-scouts'))`);
  check('synthetic: the organisation tree reads back', tree[0].n === 5, `${tree[0].n} rows`);
  const unlabelled = await q(`select count(*)::int n from units where not is_synthetic`);
  check('synthetic: no unit is left unflagged', unlabelled[0].n === 0);
}

console.log(failures === 0 ? '\nseed: all checks passed' : `\nseed: ${failures} checks failed`);
process.exit(failures === 0 ? 0 : 1);
