#!/usr/bin/env node
// Probe: what each leadership role actually holds, and which portal the database routes it to.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const root = '/workspace/alpha-scouts-os';
const migrationsDir = path.join(root, 'supabase', 'migrations');
const supportDir = path.join(root, 'tests', 'db', 'support');

const db = new PGlite({ extensions: { pgcrypto } });
const q = async (sql, params) => (await db.query(sql, params)).rows;

await db.exec(`
  create schema if not exists storage;
  create table if not exists storage.buckets (
    id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text not null references storage.buckets(id),
    name text not null,
    metadata jsonb,
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
`);
await db.exec(await readFile(path.join(supportDir, '00-auth-shim.sql'), 'utf8'));
for (const f of (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(await readFile(path.join(migrationsDir, f), 'utf8'));
}
await db.exec(await readFile(path.join(root, 'supabase', 'seed.sql'), 'utf8'));

const roles = ['gsl', 'dgsl', 'unit_leader', 'leader', 'activity_lead', 'membership', 'finance', 'admin', 'member', 'parent'];
const out = { roles: {}, grants: {} };

for (const code of roles) {
  const g = await q(
    `select p.module, p.code from role_permissions rp join permissions p on p.code = rp.permission_code
      where rp.role_code = $1 order by p.module, p.code`, [code]);
  out.grants[code] = g.map((r) => r.code);
}

// one user per role, organisation scope; plus a unit_leader scoped to a unit
const org = (await q(`select id from organizations limit 1`))[0].id;
const sec = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'s1','قطاع','Sector') returning id`, [org]))[0].id;
const stM = (await q(`select id from scout_stages where gender='male' and code='kashafa' limit 1`))[0].id;
const unit = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'A','وحدة أ','Unit A') returning id`, [sec, stM]))[0].id;

async function makeUser(name) {
  const id = (await q(`insert into auth.users (email) values ($1) returning id`, [`${encodeURIComponent(name)}@asos.test`]))[0].id;
  await q(`insert into profiles (id, full_name_ar, locale) values ($1,$2,'ar')`, [id, name]);
  return id;
}
async function as(userId, fn) {
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await q(`select set_config('request.jwt.claims', $1, false)`,
    [JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal2', session_id: 'sess-x' })]);
  try { return await fn(); } finally { await db.exec('reset role'); }
}

for (const code of roles) {
  const u = await makeUser('u-' + code);
  const scope = code === 'unit_leader' ? `,'unit','${unit}'` : `,'organization',null`;
  await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,$2${scope})`, [u, code]);
  const caps = await as(u, async () => (await q(`select app.my_capabilities() c, app.my_portal() p`))[0]);
  out.roles[code] = { capabilities: caps.c, portal: caps.p };
}

console.log(JSON.stringify(out, null, 2));
