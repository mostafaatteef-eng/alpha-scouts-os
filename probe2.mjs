import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
const root = process.cwd();
const migrationsDir = path.join(root, 'supabase', 'migrations');
const supportDir = path.join(root, 'tests', 'db', 'support');
const db = new PGlite({ extensions: { pgcrypto } });
const q = async (sql, params) => (await db.query(sql, params)).rows;
await db.exec(`create schema if not exists storage;
  create table if not exists storage.buckets (id text primary key, name text not null, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
  create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null references storage.buckets(id), name text not null, metadata jsonb, unique (bucket_id, name));
  alter table storage.objects enable row level security;`);
await db.exec(await readFile(path.join(supportDir, '00-auth-shim.sql'), 'utf8'));
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) await db.exec(await readFile(path.join(migrationsDir, f), 'utf8'));
await db.exec(await readFile(path.join(root, 'supabase', 'seed.sql'), 'utf8'));
console.log('migrations applied:', files.length, 'last:', files[files.length - 1]);

const org = (await q(`select id from organizations limit 1`))[0].id;
const sec = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'s1','قطاع','Sector') returning id`, [org]))[0].id;
const st = (await q(`select id from scout_stages where gender='male' and code='kashafa' limit 1`))[0].id;
const unit = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'A','وحدة أ','Unit A') returning id`, [sec, st]))[0].id;
async function user(n) {
  const id = (await q(`insert into auth.users (email) values ($1) returning id`, [`${n}@asos.test`]))[0].id;
  await q(`insert into profiles (id, full_name_ar, locale) values ($1,$2,'ar')`, [id, n]);
  return id;
}
async function as(u, fn) {
  await db.exec('reset role'); await db.exec('set role authenticated');
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: u, role: 'authenticated', aal: 'aal2' })]);
  try { return await fn(); } finally { await db.exec('reset role'); }
}
const roles = ['gsl', 'dgsl', 'unit_leader', 'leader', 'admin', 'membership', 'member'];
for (const code of roles) {
  const u = await user('u-' + code);
  const scope = code === 'unit_leader' || code === 'leader' ? `,'unit','${unit}'` : `,'organization',null`;
  await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,$2${scope})`, [u, code]);
  const r = await as(u, async () => (await q(`select app.my_portal() p, app.portal_access() a`))[0]);
  console.log(code.padEnd(12), 'portal=', String(r.p).padEnd(8), 'access=', JSON.stringify(r.a));
}
// a leader made by appointment only (no user_roles row) — the real shape
const post = await q(`select pd.id from position_definitions pd where pd.code='GSL' limit 1`);
if (post.length) {
  const u = await user('appointed-gsl');
  await q(`insert into leadership_positions (user_id, title_ar, title_en, position_definition_id, starts_on) values ($1,'قائد المجموعة','Group Scout Leader',$2,current_date)`, [u, post[0].id]);
  const r = await as(u, async () => (await q(`select app.my_portal() p, app.portal_access() a`))[0]);
  const roles = (await q(`select app.account_roles($1) roles`, [u]))[0].roles;
  console.log('appointed GSL', 'portal=', r.p, 'access=', JSON.stringify(r.a), 'roles=', roles);
}
const ul = await q(`select pd.id from position_definitions pd where pd.code='UL' limit 1`);
if (ul.length) {
  const u = await user('appointed-ul');
  await q(`insert into leadership_positions (user_id, unit_id, title_ar, title_en, position_definition_id, starts_on) values ($1,$2,'قائد فريق','Unit Leader',$3,current_date)`, [u, unit, ul[0].id]);
  const r = await as(u, async () => (await q(`select app.my_portal() p, app.portal_access() a`))[0]);
  const roles = (await q(`select app.account_roles($1) roles`, [u]))[0].roles;
  console.log('appointed UL ', 'portal=', r.p, 'access=', JSON.stringify(r.a), 'roles=', roles);
}
// leader synonym
const g = await q(`select (select count(*)::int from role_permissions where role_code='leader') l, (select count(*)::int from role_permissions where role_code='unit_leader') u`);
const missing = await q(`select rp.permission_code from role_permissions rp where rp.role_code='unit_leader' and not exists (select 1 from role_permissions l where l.role_code='leader' and l.permission_code=rp.permission_code)`);
console.log('grants leader=', g[0].l, 'unit_leader=', g[0].u, 'unit_leader codes missing from leader=', missing.length);
