#!/usr/bin/env node
// What the tree grants, against what production grants.
//
// `role_permissions` is written by migrations and by hand. The two drift quietly: a grant added in the dashboard belongs
// to no migration and is re-created on the next environment; a grant written in a migration that nobody applied is a
// capability the tree believes it has and production does not. Neither shows up in a test, because every test builds its
// database from the same files that are wrong.
//
// So: build the tree's answer by applying every migration to an in-process database, read production's answer, and print
// the difference in both directions. It reports and does not block — a grant that is deliberately held outside the tree
// is a decision, not a failure, and a check that stops a deploy on a difference nobody has judged yet teaches people to
// ignore it.
//
// Usage: node db/scripts/check-grants.mjs            (needs SUPABASE_DB_URL)
// Exit: 0 reported (with or without differences) · 2 production could not be read
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = process.env.ASOS_ROOT ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const dir = path.join(root, 'supabase/migrations');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

// ---------------------------------------------------------------- the tree's answer
const db = new PGlite({ extensions: { pgcrypto } });
// A Supabase project has a storage schema; the in-process database does not, and migrations that touch the bucket rules
// would fail without it.
// The auth shim the schema tests use: the migrations read `auth.uid()`, and the in-process database has no auth schema.
await db.exec(readFileSync(path.join(root, 'tests/db/support/00-auth-shim.sql'), 'utf8'));

await db.exec(`
  create schema if not exists storage;
  create table if not exists storage.buckets (
    id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text not null references storage.buckets(id),
    name text not null, metadata jsonb, unique (bucket_id, name)
  );
`);

for (const file of files) {
  const sql = readFileSync(path.join(dir, file), 'utf8');
  try {
    await db.exec(sql);
  } catch (error) {
    console.error(`FAIL  ${file} did not apply to the in-process database: ${String(error.message ?? error).slice(0, 300)}`);
    process.exit(1);
  }
}

const intended = (await db.query('select role_code, permission_code from role_permissions order by 1, 2')).rows;
const intendedSet = new Set(intended.map((r) => `${r.role_code}|${r.permission_code}`));

// ---------------------------------------------------------------- production's answer
if (!process.env.SUPABASE_DB_URL) {
  console.log(`SKIP  no SUPABASE_DB_URL: the tree grants ${intendedSet.size} pairs, and production was not read.`);
  console.log('      Run this where the production connection exists.');
  process.exit(2);
}

let live;
try {
  const out = execFileSync('psql', [
    process.env.SUPABASE_DB_URL, '-At', '-F', '|', '-c',
    'select role_code, permission_code from role_permissions order by 1, 2',
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  live = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
} catch (error) {
  console.error('cannot read role_permissions from the database:', String(error.stderr ?? error).slice(0, 400));
  process.exit(2);
}

const liveSet = new Set(live);

// ---------------------------------------------------------------- the difference, both ways
const onlyLive = [...liveSet].filter((pair) => !intendedSet.has(pair)).sort();
const onlyTree = [...intendedSet].filter((pair) => !liveSet.has(pair)).sort();

const byRole = (pairs) => {
  const map = new Map();
  for (const pair of pairs) {
    const [role, permission] = pair.split('|');
    if (!map.has(role)) map.set(role, []);
    map.get(role).push(permission);
  }
  return map;
};

console.log(`tree: ${intendedSet.size} grants · production: ${liveSet.size} grants`);

if (onlyLive.length) {
  console.log(`\nIN PRODUCTION AND NOT IN THE TREE — ${onlyLive.length}: written by hand, or by a migration this commit does not carry`);
  for (const [role, permissions] of byRole(onlyLive)) console.log(`  ${role}: ${permissions.join(', ')}`);
}

if (onlyTree.length) {
  console.log(`\nIN THE TREE AND NOT IN PRODUCTION — ${onlyTree.length}: a migration on this commit that production has not applied, or a grant removed by hand`);
  for (const [role, permissions] of byRole(onlyTree)) console.log(`  ${role}: ${permissions.join(', ')}`);
}

if (!onlyLive.length && !onlyTree.length) console.log('\nOK  the tree and production grant the same pairs');
else console.log('\nREPORTED  differences above; this check does not block, and each line is either a decision to record or a migration to apply');
