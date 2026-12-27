#!/usr/bin/env node
// 0151 gate — `app.effective_permissions` answers for the caller, and for somebody else only to a role that may ask.
//
// The hole this closes was live: any signed-in account could read any other account's whole permission list. So the
// checks are about who is refused, not only about what is returned — a test that only proves the list still works
// would pass on the broken version too.
//
// Usage: node db/scripts/verify-effective-permissions.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.ASOS_ROOT ?? path.resolve(here, '..', '..');
const migrationsDir = path.join(root, 'supabase', 'migrations');
const supportDir = path.join(root, 'tests', 'db', 'support');

let pass = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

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
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
let applied = 0;
for (const f of files) {
  try {
    await db.exec(await readFile(path.join(migrationsDir, f), 'utf8'));
    applied += 1;
  } catch (e) {
    check(`migration ${f} applied`, false, e.message);
  }
}
check('migrations applied to a fresh database', applied === files.length, `${applied}/${files.length}`);
check('0151 is in the tree', files.some((f) => f.startsWith('0151_')));

const org = (await q(`insert into organizations (code,name_ar,name_en) values ('alpha','ألفا','Alpha') returning id`))[0].id;
const sec = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'s1','قطاع','Sector') returning id`, [org]))[0].id;
const stM = (await q(`insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age) values ($1,'male','cub','شبل','Cub',8,11) returning id`, [org]))[0].id;
const unit = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'A','وحدة أ','Unit A') returning id`, [sec, stM]))[0].id;

async function makeUser(name) {
  const id = (await q(`insert into auth.users (email) values ($1) returning id`, [`${encodeURIComponent(name)}@asos.test`]))[0].id;
  await q(`insert into profiles (id, full_name_ar, locale) values ($1,$2,'ar')`, [id, name]);
  return id;
}

const admin = await makeUser('مدير');
const leader = await makeUser('قائد');
const auditor = await makeUser('مراجع');
const plain = await makeUser('عضو');

await q(`insert into user_roles (user_id, role_code, scope_type) values ($1,'admin','organization')`, [admin]);
await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,'leader','unit',$2)`, [leader, unit]);
// The auditor holds `audit.view` and nothing else: the code that may ask about another person, without being an
// administrator.
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, reason)
  values ($1,'audit.view','allow','organization','مراجعة سجل التدقيق')`, [auditor]);
// The access manager who is neither: `users.view` only, which is what opens the M23 screen.
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, reason)
  values ($1,'users.view','allow','organization','إدارة الوصول بدون إدارة النظام')`, [plain]);

async function as(userId, fn) {
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await q(`select set_config('request.jwt.claims', $1, false)`,
    [JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal2', session_id: 'sess-' + String(userId).slice(0, 8) })]);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

async function asAnon(fn) {
  await db.exec('reset role');
  await db.exec('set role anon');
  await q(`select set_config('request.jwt.claims', '{"role":"anon"}', false)`);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

async function refusal(fn) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.code ?? 'error';
  }
}

const count = async (userId, target) =>
  as(userId, async () => (await q(`select count(*)::int n from app.effective_permissions($1)`, [target]))[0].n);

// ---------------------------------------------------------------- own list: always

const own = await count(leader, leader);
check('a person always reads their own list', own > 0, `${own} permissions`);

const ownAdmin = await count(admin, admin);
check('the administrator reads their own list too', ownAdmin > 0, `${ownAdmin} permissions`);

// ---------------------------------------------------------------- somebody else's: only for two roles

const plainReadsOther = await refusal(() => as(plain, async () => q(`select * from app.effective_permissions($1)`, [leader])));
check('an account with nothing special cannot read another person\'s permissions', plainReadsOther === '42501', String(plainReadsOther));

const adminReadsOther = await count(admin, leader);
check('the administrator can', adminReadsOther > 0, `${adminReadsOther} permissions`);

const auditorReadsOther = await count(auditor, leader);
check('a holder of audit.view can', auditorReadsOther > 0, `${auditorReadsOther} permissions`);

const leaderReadsAdmin = await refusal(() => as(leader, async () => q(`select * from app.effective_permissions($1)`, [admin])));
check('a unit leader cannot read the administrator\'s permissions', leaderReadsAdmin === '42501', String(leaderReadsAdmin));

// ---------------------------------------------------------------- the computation is not reachable by a client

const directComputation = await refusal(() => as(admin, async () => q(`select * from app.effective_permissions_for($1)`, [leader])));
check('the computation behind it is not executable by a signed-in user', directComputation === '42501', String(directComputation));

const anonCall = await refusal(() => asAnon(async () => q(`select * from app.effective_permissions($1)`, [leader])));
check('an anonymous caller has no execute at all', anonCall === '42501', String(anonCall));

// ---------------------------------------------------------------- the screen still works
//
// This half of the fix belongs to M23's `0142`: `app.person_access` and the `app.scope_label` it calls arrive there.
// Until that migration is in the tree the checks are reported as skipped, not passed — a skipped check that printed
// PASS would be a lie about coverage.
const hasPersonAccess = (await q(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname = 'person_access'`))[0].n > 0;
if (hasPersonAccess) {

  const screenRead = await as(plain, async () => {
    const body = (await q(`select app.person_access($1) as a`, [leader]))[0].a;
    return { roles: body.roles.length, effective: body.effective.length };
  });
  check('the access manager (users.view, not admin, not audit.view) still reads one person on the screen',
    screenRead.effective > 0, `${screenRead.roles} roles, ${screenRead.effective} effective`);

  const screenRefused = await refusal(() => as(leader, async () => q(`select app.person_access($1)`, [plain])));
  check('and a person without the screen permission is still refused', screenRefused === '42501', String(screenRefused));

} else {
  console.log('SKIP  the access-manager screen read and its refusal (app.person_access arrives with 0142)');
}

// ---------------------------------------------------------------- the database itself is not a person

const ownerCall = await q(`select count(*)::int n from app.effective_permissions($1)`, [leader]);
check('a migration or the harness (no caller) still reads the list', ownerCall[0].n > 0, `${ownerCall[0].n} permissions`);

console.log();
if (failures.length === 0) {
  console.log(`${pass} passed, 0 failed, ${pass} checks`);
  process.exit(0);
}
console.log(`${pass} passed, ${failures.length} failed`);
for (const f of failures) console.log(` - ${f}`);
process.exit(1);
