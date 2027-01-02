#!/usr/bin/env node
// Drift gate: a migration file on this commit that production has not recorded.
//
// Why this exists: `0124_member_four_part_names.sql` reached `main` and was never applied. The bundle deployed and the
// form sent `father_name_ar` to a function that did not read it — the two name parts were accepted on screen and
// dropped by the database, with no error and no trace. Every local check was green, because every local check runs
// against a database built from these same files.
//
// The local gate cannot see production, so this check runs where the connection string exists.
//
// Usage:
//   node db/scripts/check-migrations-applied.mjs            # compares origin/main, uses SUPABASE_DB_URL,
//                                                           # ASOS_DRIFT_DB_URL, or ~/.asos-drift-db-url
//   node db/scripts/check-migrations-applied.mjs --with-local
//                                                           # compares the working tree instead (unpushed work)
//   node db/scripts/check-migrations-applied.mjs --applied versions.txt
//                                                           # one version per line, when there is no connection
//   node db/scripts/check-migrations-applied.mjs --warn-when-unmeasured
//                                                           # exit 0 and say so when the applied set cannot be read
// Exit: 0 no drift · 1 files pending in production · 2 cannot verify (no connection and no list)
//
// Where it runs, and how it blocks. `npm run verify` runs it through `npm run db:drift`, which is where the gate lives
// now: the repository owns it, and every push runs it on the machine that holds the connection. The migrations workflow
// runs it after the push and treats exit 2 as a failure. The deploy workflow still has a step for it (see DECISIONS.md,
// "the drift gate is a script, not a workflow step"): it passes SUPABASE_DB_URL and fails the deploy on drift.
//
// `--warn-when-unmeasured` is for the verify chain only. A runner that builds the app without the production secret
// cannot see production, and failing there would stop every deploy including the one that fixes the drift. It prints
// WARN and exits 0, and the warning says the check did not happen, so a green run is never read as "drift was measured".
// Everywhere else the absence of a connection is exit 2: a gate that cannot see production has not passed, it has only
// failed to look.
//
// Exceptions: there are none, and there is no list of tolerated files. Every file on the commit must be recorded in
// production. A migration that genuinely must never be applied (a module that was retired before it ran) belongs in
// RETIRED below, with the reason and the date beside it, added in a reviewed commit — never as a skip in a workflow,
// because a skip is invisible and this whole check exists because an invisible skip cost a live feature.
const RETIRED = new Map([
  // version -> why it is on disk and not in production
]);
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { homedir } from 'node:os';

const root = process.env.ASOS_ROOT ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const dir = path.join(root, 'supabase', 'migrations');
const withLocal = process.argv.includes('--with-local');

// What gets deployed is `origin/main`, not this working tree: a migration written and committed but not pushed is not
// on the branch the deploy workflow builds from, so comparing it here reports drift that does not exist and buries the
// drift that does. `--with-local` compares the working tree, for the moment before a push when the author wants to know
// whether the file they are holding has been applied.
const versionOf = (f) => path.basename(f).split('_')[0];
let onDisk;
let comparing;
if (withLocal) {
  comparing = 'this working tree';
  onDisk = readdirSync(dir).filter((f) => f.endsWith('.sql') && !f.startsWith('TEMPLATE')).map(versionOf).sort();
} else {
  comparing = 'origin/main';
  try {
    const out = execFileSync('git', ['-C', root, 'ls-tree', '--name-only', 'origin/main', 'supabase/migrations/'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    // `TEMPLATE_*` is a skeleton for a human to copy, never applied, so it is not a version on disk.
    onDisk = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.endsWith('.sql') && !path.basename(l).startsWith('TEMPLATE')).map(versionOf).sort();
  } catch (error) {
    console.error('cannot list the migrations on origin/main:', String(error.stderr ?? error).slice(0, 300));
    console.error('      Fetch the branch (git fetch origin) or pass --with-local to compare the working tree instead.');
    process.exit(2);
  }
  if (onDisk.length === 0) {
    console.error('origin/main carries no migration files: the branch was not fetched, or the path is wrong.');
    console.error('      Run git fetch origin, or pass --with-local to compare the working tree instead.');
    process.exit(2);
  }
}

// Where the connection string comes from. A CI runner passes SUPABASE_DB_URL in the environment. A workstation reads
// the drift reader's own connection from a file outside the repository, because the credential belongs to the machine,
// not to the commit: the read-only role `asos_drift` can select the applied-migration list and nothing else.
const driftDbUrl = () => {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL;
  if (process.env.ASOS_DRIFT_DB_URL) return process.env.ASOS_DRIFT_DB_URL;
  const file = process.env.ASOS_DRIFT_DB_URL_FILE ?? path.join(homedir(), '.asos-drift-db-url');
  try {
    const fromFile = readFileSync(file, 'utf8').trim();
    return fromFile || null;
  } catch {
    return null;
  }
};

const argFile = process.argv.indexOf('--applied');
let applied = null;

if (argFile !== -1 && process.argv[argFile + 1]) {
  applied = readFileSync(process.argv[argFile + 1], 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
} else if (driftDbUrl()) {
  try {
    const out = execFileSync(
      'psql',
      [driftDbUrl(), '-At', '-c', 'select version from supabase_migrations.schema_migrations order by version'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    applied = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  } catch (error) {
    console.error('cannot read the applied migrations from the database:', String(error.stderr ?? error).slice(0, 400));
    process.exit(2);
  }
}

if (applied === null) {
  if (process.argv.includes('--warn-when-unmeasured')) {
    console.log('WARN  drift was NOT measured: no connection string and no --applied list, so the applied set cannot be read from here.');
    console.log('      This is a skip, not a pass. Run `npm run db:drift` where the production connection exists.');
    process.exit(0);
  }
  console.log('SKIP  no connection string and no --applied list: the applied set cannot be read from here.');
  console.log('      This check is only meaningful where the production connection exists (deploy and migrations workflows).');
  process.exit(2);
}

const appliedSet = new Set(applied);
const pending = onDisk.filter((v) => !appliedSet.has(v) && !RETIRED.has(v));
const unknown = applied.filter((v) => !onDisk.includes(v));

console.log(`files on ${comparing}: ${onDisk.length} · recorded in production: ${applied.length}`);

if (unknown.length) {
  // Not a failure: another branch may have applied something this commit does not carry yet.
  console.log(`WARN  recorded in production and absent from ${comparing}: ${unknown.join(', ')}`);
}

if (pending.length) {
  console.error(`FAIL  on ${comparing} and not applied to production: ${pending.join(', ')}`);
  console.error('      A deployed bundle that expects these columns or functions reads and writes them as if they exist.');
  process.exit(1);
}

console.log(`PASS  every migration on ${comparing} is recorded in production`);
