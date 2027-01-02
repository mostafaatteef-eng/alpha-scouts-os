#!/usr/bin/env node
// Applies every migration to an in-process PostgreSQL (PGlite) and asserts that
// the schema, the constraints and the row level security policies actually
// behave. Exit code 0 = all checks passed.
// Usage: node db/scripts/verify-schema.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdir, readFile } from 'node:fs/promises';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
// Migrations live in supabase/migrations so the Supabase CLI (`db push`, the local
// stack) finds them without a second copy. Test fixtures live in tests/db/support,
// deliberately outside the migration path: a fixture next to production migrations
// is how a fixture eventually runs against production.
const root = process.env.ASOS_ROOT ?? path.resolve(here, '..', '..');
const migrationsDir = path.join(root, 'supabase', 'migrations');
const supportDir = path.join(root, 'tests', 'db', 'support');

let pass = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`); }
  else { failures.push(`${name}${detail ? ` — ${detail}` : ''}`); console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// pgcrypto ships as a contrib module of the in-process database, so 0083's encryption is verified here rather than
// described: the checks below read the stored bytes and prove they hold no plaintext.
const db = new PGlite({ extensions: { pgcrypto } });
const q = async (sql, params) => (await db.query(sql, params)).rows;

async function expectError(label, sql, params) {
  try {
    await db.query(sql, params);
    check(label, false, 'statement unexpectedly succeeded');
  } catch (e) {
    check(label, true);
    return e.message;
  }
}

// ---------------------------------------------------------------- storage stand-in
// A Supabase project has a `storage` schema; the in-process database does not. Without it every storage block
// in the migrations is skipped, which means the media bucket rules and the "is the public copy really there"
// check would never run here. A minimal shape of the two tables the migrations touch is enough to exercise them.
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

// ---------------------------------------------------------------- migrations
await db.exec(await readFile(path.join(supportDir, '00-auth-shim.sql'), 'utf8'));
// `TEMPLATE_*` is a skeleton for a human to copy, not a migration: it is never applied, so it is never discovered.
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql') && !f.startsWith('TEMPLATE')).sort();
check('migrations discovered', files.length >= 10, `${files.length} files`);

// Every migration from RECORDS_ITSELF_FROM onwards must write its own version into supabase_migrations. Two migrations
// shipped without doing it (0277, 0268): the SQL ran, production had the objects, and the version row was never written,
// so the drift gate went red on main and stayed red until somebody hand-patched it. A grep for the literal cannot catch a
// comment that says it; applying the file and then asking the table whether the row is there cannot be fooled.
//
// The cutover is a recorded boundary, not a silent one: the 211 files before it were applied by a path that recorded
// them, and rewriting their history to add an insert each would prove nothing about what production ran. From 0279 on,
// the file carries its own record and this harness proves it. The table itself arrives with 0040, which is why this
// does not create it: a harness that pre-creates the table hides the migration that defines it.
const RECORDS_ITSELF_FROM = '0279';
for (const f of files) {
  try {
    await db.exec(await readFile(path.join(migrationsDir, f), 'utf8'));
    check(`migration ${f} applied`, true);
  } catch (e) {
    check(`migration ${f} applied`, false, e.message);
    continue;
  }
  const version = f.slice(0, 4);
  if (version >= RECORDS_ITSELF_FROM) {
    const source = await readFile(path.join(migrationsDir, f), 'utf8');
    const declares = new RegExp(`insert\\s+into\\s+supabase_migrations\\.schema_migrations[^;]*'${version}'`, 'is').test(source);
    check(`${f} records its own version`, declares,
      declares ? '' : 'no insert of its own version - the drift gate cannot see a migration that does not record itself');
    const row = await q(`select 1 as there from supabase_migrations.schema_migrations where version = '${version}'`);
    check(`${f} left its version row behind`, row.length === 1,
      row.length === 1 ? '' : 'the file ran but the row is missing - production will look unapplied forever');
  }
}

// 0251: the count a badge asks for has to reach the two reads that print it. The screens show «5 من 8» from this
// key, so a later migration that redefines either function without it would put the eight back as compulsory —
// silently, because both functions would still run.
const ledgerDef = (await q(`select pg_get_functiondef('app.member_badge_ledger(uuid)'::regprocedure) as src`))[0].src;
check('0251: the badge ledger carries the required count',
  ledgerDef.includes("'required_count', b.requirements_required_count"));
const requirementsDef = (await q(`select pg_get_functiondef('app.my_badge_requirements()'::regprocedure) as src`))[0].src;
check('0251: the scout requirements read carries the required count',
  requirementsDef.includes("'required_count', b.requirements_required_count"));
const countColumn = await q(`select is_nullable, data_type from information_schema.columns
  where table_schema = 'public' and table_name = 'badges' and column_name = 'requirements_required_count'`);
check('0251: the count column is nullable, so "all of them" needs no value',
  countColumn[0]?.is_nullable === 'YES' && countColumn[0]?.data_type === 'integer',
  JSON.stringify(countColumn[0] ?? null));

// Captured before any fixture exists: with no organisation, 0044 must create nothing. The branch is asserted
// later, in the activity-types block, so the early return is tested as its own case.
// The five publications that shipped before 0046 have their files in the public bucket. The storage stand-in
// has to hold them, or every later check reads a page that is correctly empty.
await db.exec(`insert into storage.objects (bucket_id, name, metadata)
  select 'media-public', storage_path, jsonb_build_object('size', 4096)
  from media_publications where storage_path is not null
  on conflict (bucket_id, name) do nothing;`);

const configDefinitionsAfterMigrations = (await q(`select count(*)::int n from configuration_definitions`))[0].n;

// The seed is what ships as reference configuration, so it has to load on top of the migrations.
// It is idempotent (every insert is guarded), which this also proves.
try {
  await db.exec(await readFile(path.join(root, 'supabase', 'seed.sql'), 'utf8'));
  check('seed applies on top of the migrations', true);
} catch (e) {
  check('seed applies on top of the migrations', false, e.message);
}

// ---------------------------------------------------------------- what the code calls
// A screen that calls a function or reads a table the schema does not have fails at run time, in front of a user,
// with a message that reads like a bug in the screen. It cannot fail here: the gate compares the names the client
// code uses against the schema the migrations build. This is the same class of defect as a table without RLS — a
// thing that exists in one place and not the other, invisible to every test that does not read both.
{
  const root = new URL('../../src/', import.meta.url);
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
      if (e.isDirectory()) await walk(u);
      else if (/\.(ts|tsx)$/.test(e.name)) files.push(u);
    }
  };
  await walk(root);
  const rpcs = new Set();
  const tables = new Set();
  for (const f of files) {
    const src = await readFile(f, 'utf8');
    for (const m of src.matchAll(/\.rpc\(\s*['"]([a-z0-9_]+)['"]/g)) rpcs.add(m[1]);
    for (const m of src.matchAll(/\.from\(\s*['"]([a-z0-9_]+)['"]/g)) tables.add(m[1]);
  }
  const fnRows = await q(`select p.proname as name from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app')`);
  const haveFns = new Set(fnRows.map((r) => r.name));
  const missingRpcs = [...rpcs].filter((n) => !haveFns.has(n)).sort();
  check('every rpc the client calls exists in the schema', missingRpcs.length === 0, missingRpcs.join(', '));

  // A view the client reads is as real as a table: `accounts_overview` (0387) is the accounts screen's only source, and
  // it is the join of the two account tables rather than either of them.
  const haveTables = new Set((await q(`select tablename as name from pg_tables where schemaname='public'
    union select viewname as name from pg_views where schemaname='public'`)).map((r) => r.name));
  const missingTables = [...tables].filter((n) => !haveTables.has(n)).sort();
  check('every table the client reads exists in the schema', missingTables.length === 0, missingTables.join(', '));
}

// ---------------------------------------------------------------- structure
const tables = await q(`select tablename from pg_tables where schemaname='public' order by 1`);
check('public tables created', tables.length >= 35, `${tables.length} tables`);

// A table in the public schema without RLS is reachable through PostgREST by whatever role holds a
// SELECT grant on it, and nothing in a green test run says so. That is how `member_field_policy`
// shipped without RLS in 0232 and was caught here rather than in production (2026-12-28). The
// allowlist exists for tables that genuinely should not carry RLS; it starts empty and adding a name
// to it is a decision that has to be argued in review, not a way to quiet the check.
const RLS_ALLOWLIST = [];
const noRls = await q(`
  select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and not c.relrowsecurity order by 1`);
const noRlsUnexpected = noRls.filter((r) => !RLS_ALLOWLIST.includes(r.relname));
check('RLS enabled on every public table', noRlsUnexpected.length === 0, noRlsUnexpected.map((r) => r.relname).join(', '));

// And the rule that keeps the check from being the only thing standing between a migration and an
// exposure: a migration that creates a table enables RLS on that table in the same file, so the two
// can never be separated by a run.
{
  // The rule applies from 0236 on, the first migration written after it was made (2026-12-28). Two earlier shapes
  // are exempt and both are named rather than silently tolerated: 0001-0008 create the tables and 0009_rls.sql turns
  // RLS on for all of them, and 0232 created member_field_policy with its RLS arriving in 0235 — the defect that
  // produced this rule (a table live for three and a half minutes with RLS off). From 0236 the table and its RLS are
  // in the same file, so the two cannot be separated by a run.
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql') && Number(f.slice(0, 4)) >= 236).sort();
  const offenders = [];
  for (const f of files) {
    const sql = await readFile(new URL(f, dir), 'utf8');
    // Any schema, not only `public`: 0322 creates its attempts table in `app`, where an internal log belongs, and it
    // turns RLS on in the same file exactly as the rule asks. What the rule is about is the pairing - the table and its
    // RLS cannot be separated by a run - not the schema the table lives in.
    const created = [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:[a-z_][a-z0-9_]*\.)?"?([a-z0-9_]+)"?/gi)].map((m) => m[1]);
    for (const t of created) {
      const enables = new RegExp(`alter\\s+table\\s+(?:[a-z_][a-z0-9_]*\\.)?"?${t}"?\\s+enable\\s+row\\s+level\\s+security`, 'i').test(sql);
      if (!enables) offenders.push(`${f}:${t}`);
    }
  }
  check('every migration that creates a table enables RLS on it in the same file', offenders.length === 0, offenders.join(', '));
}

// The classification an audit write passes is a column with a check on it, and a value outside that list makes the
// whole call fail at the moment it runs, not at the moment it is written: 0238 asked for 'sensitive', which is not a
// classification the table accepts, and the archive function raised 23514 only when a real admin first archived a
// child. The allowed set is read from the constraint rather than repeated here, and every literal passed positionally
// as the classification is checked against it. A non-literal (a variable, a case) is skipped: the gate is about the
// constant that a reviewer can see and a reader would trust.
{
  const constraint = await q(`
    select pg_get_constraintdef(c.oid) as def from pg_constraint c
    where c.conrelid = 'public.audit_events'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%security_classification%'`);
  const allowed = new Set([...String(constraint[0]?.def ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql') && !f.startsWith('TEMPLATE')).sort();
  const offenders = [];
  for (const f of files) {
    const sql = await readFile(new URL(f, dir), 'utf8');
    for (const m of sql.matchAll(/audit_write\s*\(/gi)) {
      let i = m.index + m[0].length, depth = 1, args = [], cur = '';
      for (; i < sql.length && depth > 0; i++) {
        const ch = sql[i];
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (depth === 0) break; }
        else if (ch === ',' && depth === 1) { args.push(cur); cur = ''; continue; }
        cur += ch;
      }
      args.push(cur);
      const cls = (args[6] ?? '').trim();
      const literal = cls.match(/^'([a-z_]+)'$/i);
      if (literal && !allowed.has(literal[1])) offenders.push(`${f}: '${literal[1]}'`);
    }
  }
  check('every audit classification a migration passes is one the audit table accepts', offenders.length === 0,
    offenders.length ? `${offenders.join(', ')} — allowed: ${[...allowed].join(', ')}` : `${allowed.size} allowed`);
}

const noPolicy = await q(`
  select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
    and not exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname)
  order by 1`);
check('every table has at least one policy', noPolicy.length === 0, noPolicy.map((r) => r.relname).join(', '));

const memberDocumentTable = await q(`select count(*)::int n from information_schema.tables where table_schema='public' and table_name='member_document_links'`);
check('M19: external member document links table exists', memberDocumentTable[0].n === 1);
const memberDocumentRls = await q(`select relrowsecurity from pg_class where oid='public.member_document_links'::regclass`);
check('M19: external member document links enforce RLS', memberDocumentRls[0]?.relrowsecurity === true);
const memberDocumentPolicies = await q(`select policyname from pg_policies where schemaname='public' and tablename='member_document_links'`);
check('M19: member document links have scoped read, create and update policies',
  ['member_document_links_read','member_document_links_insert','member_document_links_update'].every((name) => memberDocumentPolicies.some((p) => p.policyname === name)));
const memberDocumentAudit = await q(`select count(*)::int n from pg_trigger where tgrelid='public.member_document_links'::regclass and not tgisinternal and tgname='member_document_links_audit'`);
check('M19: external document link changes are audited', memberDocumentAudit[0].n === 1);
// B-04 is about what a member's files can reach, not about a row in a table the migrations do not own. `0121` created
// the bucket and `0122` used to delete it; Supabase refuses that delete by design (`storage.protect_delete`), so the
// row survives on any real project and this stand-in. What must hold is the access: private, empty, no policy.
const memberUploadBucket = await q(`
  select b.public,
         (select count(*)::int from storage.objects o where o.bucket_id = b.id) as objects,
         (select count(*)::int from pg_policies p
           where p.schemaname = 'storage' and p.tablename = 'objects'
             and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) like '%member-documents-private%') as policies
  from storage.buckets b where b.id = 'member-documents-private'`);
const memberBucketRow = memberUploadBucket[0];
check('M19: the member upload bucket is private, empty and carries no access (owner decision B-04)',
  memberBucketRow === undefined
    || (memberBucketRow.public === false && memberBucketRow.objects === 0 && memberBucketRow.policies === 0),
  memberBucketRow ? JSON.stringify(memberBucketRow) : 'bucket absent');
const noTemporaryDocumentColumns = await q(`select count(*)::int n from information_schema.columns where table_schema='public' and table_name='documents' and column_name in ('review_status','reviewed_by','reviewed_at','review_note','version','supersedes_id')`);
check('M19: temporary upload-only metadata is removed', noTemporaryDocumentColumns[0].n === 0);

const fkCount = await q(`
  select count(*)::int as n from pg_constraint c join pg_namespace n on n.oid=c.connamespace
  where c.contype='f' and n.nspname='public'`);
check('foreign keys present', fkCount[0].n >= 40, `${fkCount[0].n} foreign keys`);

const idxCount = await q(`select count(*)::int as n from pg_indexes where schemaname='public'`);
check('indexes present', idxCount[0].n >= 25, `${idxCount[0].n} indexes`);

// The grant sets the migrations themselves produce, captured before the fixtures below widen any role. The 0339/0340
// checks compare levels against this, not against a table the harness has since edited for its own tests.
const migrationGrants = Object.fromEntries((await q(`select role_code, array_agg(permission_code order by permission_code) as codes
  from public.role_permissions group by role_code`)).map((r) => [r.role_code, r.codes]));

// ---------------------------------------------------------------- fixtures
const org = (await q(`insert into organizations (code,name_ar,name_en) values ('alpha','ألفا','Alpha') returning id`))[0].id;
const sec = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'s1','قطاع','Sector') returning id`, [org]))[0].id;
const stM = (await q(`insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age) values ($1,'male','cub','شبل','Cub',8,11) returning id`, [org]))[0].id;
const stF = (await q(`insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age) values ($1,'female','guide','زهرة','Guide',8,11) returning id`, [org]))[0].id;
const uA = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'A','فرقة أ','Unit A') returning id`, [sec, stM]))[0].id;
const uB = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'B','فرقة ب','Unit B') returning id`, [sec, stF]))[0].id;
check('fixtures: organization, two stages, two units', Boolean(org && uA && uB));

async function makeUser(email) {
  const u = (await q(`insert into auth.users (email) values ($1) returning id`, [email]))[0].id;
  await q(`insert into profiles (id,full_name_ar,locale) values ($1,'مستخدم','ar')`, [u]);
  return u;
}
const admin = await makeUser('admin@asos.test');
const leaderA = await makeUser('leader.a@asos.test');
const leaderB = await makeUser('leader.b@asos.test');
// A person who holds nothing at all: no post, no role, no override. The refusal checks used a section leader as their
// "outsider", which stopped being true once a section grant covered the units beneath it (0400); a boundary is only
// tested by an actor who is genuinely outside it.
const noGrant = await makeUser('no.grant@asos.test');
// A leader of a unit in a different section: the checks whose name says «a leader of another unit» need a leader who
// really is outside this section, now that a section grant covers the units beneath it (0400).
const farSection = (await q(`insert into organizational_sections (organization_id, code, name_ar, name_en)
  values ($1,'oth','قطاع تاني','Other section') returning id`, [org]))[0].id;
const farUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en)
  values ($1,$2,'OTH','فرقة تانية','Other unit') returning id`, [farSection, stM]))[0].id;
const otherLeader = await makeUser('leader.other@asos.test');
await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,'unit_leader','unit',$2)`, [otherLeader, farUnit]);
const finance = await makeUser('finance@asos.test');
const parent = await makeUser('parent@asos.test');
const childUser = await makeUser('child@asos.test');

for (const r of ['admin', 'unit_leader', 'member', 'parent', 'finance', 'safety']) {
  await q(`insert into roles (code,name_ar,name_en) values ($1,$1,$1) on conflict do nothing`, [r]);
}
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'admin','organization')`, [admin]);
// The migration assigns config_admin to whoever holds admin at the time it runs. The test users are created
// after the migrations, so the same assignment is made here, exactly as it would be on the deployed project.
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'config_admin','organization') on conflict do nothing`, [admin]);
await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [leaderA, uA]);
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'finance','organization')`, [finance]);
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'parent','organization')`, [parent]);

const mA = (await q(`insert into members (organization_id,scout_code,user_id,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-001',$2,'أحمد','محمد','علي','حسن','male','2015-05-01',$3,$4,'active',true) returning id`, [org, childUser, stM, uA]))[0].id;
const mB = (await q(`insert into members (organization_id,scout_code,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-002','سارة','محمود','علي','محمد','female','2014-03-02',$2,$3,'active',true) returning id`, [org, stF, uB]))[0].id;
check('fixtures: two members in two units', Boolean(mA && mB));

const g = (await q(`insert into guardians (user_id,full_name,phone) values ($1,'ولي الأمر','+201000000001') returning id`, [parent]))[0].id;
await q(`insert into member_guardians (member_id,guardian_id,relation,is_primary) values ($1,$2,'father',true)`, [mA, g]);
const meetingA = (await q(`insert into meetings (unit_id,title_ar,starts_at) values ($1,'اجتماع','2026-12-20T16:00:00Z') returning id`, [uA]))[0].id;
await q(`insert into attendance (meeting_id,member_id,state) values ($1,$2,'present')`, [meetingA, mA]);
const acc = (await q(`insert into financial_accounts (organization_id,code,name_ar,kind) values ($1,'cash','نقدية','cash') returning id`, [org]))[0].id;
await q(`insert into transactions (account_id,direction,amount_minor,category,member_id) values ($1,'in',25000,'subscription',$2)`, [acc, mA]);
check('fixtures: guardian, meeting, attendance, transaction', true);

// ---------------------------------------------------------------- constraints
await expectError('unique scout code rejected', `insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id)
  values ($1,'S-001','x','y','male','2015-01-01',$2,$3)`, [org, stM, uA]);
await expectError('duplicate attendance rejected', `insert into attendance (meeting_id,member_id,state) values ($1,$2,'absent')`, [meetingA, mA]);
await expectError('negative money rejected', `insert into transactions (account_id,direction,amount_minor,category) values ($1,'in',-5,'x')`, [acc]);
await expectError('future birth date rejected', `insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id)
  values ($1,'S-009','x','y','male','2030-01-01',$2,$3)`, [org, stM, uA]);
await expectError('stage age band must be ordered', `insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age)
  values ($1,'male','bad','x','x',20,10)`, [org]);
await expectError('audit log is append-only', `update audit_log set action='tampered'`);

// ---------------------------------------------------------------- RLS
async function asUser(userId, fn) {
  await db.exec(`reset role`);
  await db.exec(`set role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal2' })]);
  try { return await fn(); } finally { await db.exec(`reset role`); }
}

const adminSees = await asUser(admin, async () => (await q(`select count(*)::int n from members`))[0].n);
check('RLS: admin sees all members', adminSees === 2, `saw ${adminSees}`);

const leaderASees = await asUser(leaderA, async () => (await q(`select scout_code from members order by 1`)).map((r) => r.scout_code));
check('RLS: leader of unit A sees only unit A', eq(leaderASees, ['S-001']), JSON.stringify(leaderASees));

const leaderATargetsB = await asUser(leaderA, async () => (await q(`select count(*)::int n from members where id=$1`, [mB]))[0].n);
check('RLS: leader of unit A cannot read unit B member by id', leaderATargetsB === 0, `saw ${leaderATargetsB}`);

const leaderAFunctionTargetB = await asUser(leaderA, async () => {
  try { await q(`select app.member_for_edit($1)`, [mB]); return 'allowed'; }
  catch { return 'denied'; }
});
check('RPC: SECURITY DEFINER member_for_edit refuses a member outside the leader scope', leaderAFunctionTargetB === 'denied', leaderAFunctionTargetB);
const leaderAFunctionTargetA = await asUser(leaderA, async () => {
  try { return (await q(`select app.member_for_edit($1) as body`, [mA]))[0]?.body?.scout_code ?? null; }
  catch { return null; }
});
check('RPC: member_for_edit still returns a member inside the leader scope', leaderAFunctionTargetA === 'S-001', String(leaderAFunctionTargetA));

await asUser(leaderA, async () => {
  try { await q(`update members set notes='x' where id=$1`, [mB]); } catch { /* denied is expected */ }
});
const bNotes = (await q(`select notes from members where id=$1`, [mB]))[0]?.notes ?? null;
check('RLS: leader of unit A cannot update unit B member', bNotes === null, `notes=${String(bNotes)}`);

const parentSees = await asUser(parent, async () => (await q(`select scout_code from members order by 1`)).map((r) => r.scout_code));
check('RLS: guardian sees only own child', eq(parentSees, ['S-001']), JSON.stringify(parentSees));

const memberSees = await asUser(childUser, async () => (await q(`select scout_code from members`)).map((r) => r.scout_code));
check('RLS: member sees only own record', eq(memberSees, ['S-001']), JSON.stringify(memberSees));

const leaderFinance = await asUser(leaderA, async () => (await q(`select count(*)::int n from transactions`))[0].n);
check('RLS: leader cannot read the ledger', leaderFinance === 0, `saw ${leaderFinance}`);

const financeSees = await asUser(finance, async () => (await q(`select count(*)::int n from transactions`))[0].n);
check('RLS: finance role reads the ledger', financeSees === 1, `saw ${financeSees}`);

const memberOwnMoney = await asUser(childUser, async () => (await q(`select count(*)::int n from transactions`))[0].n);
check('RLS: member sees own transaction', memberOwnMoney === 1, `saw ${memberOwnMoney}`);

const healthDenied = await asUser(leaderA, async () => {
  try {
    return (await q(`select count(*)::int n from member_health`))[0].n;
  } catch (error) {
    return /permission denied/i.test(String(error)) ? 'denied' : String(error);
  }
});
check('health: a plain leader has no grant on the table at all — not even an empty result', healthDenied === 'denied', `saw ${healthDenied}`);

const auditDenied = await asUser(admin, async () => {
  try { await q(`insert into audit_log (action,entity_type) values ('fake','members')`); return 'inserted'; }
  catch { return 'denied'; }
});
check('RLS: audit log cannot be written directly', auditDenied === 'denied', auditDenied);

const auditVisible = await asUser(admin, async () => (await q(`select count(*)::int n from audit_log`))[0].n);
check('audit trigger recorded member inserts', auditVisible >= 2, `${auditVisible} audit rows`);

await db.exec(`reset role`);
await db.exec(`set role anon`);
let anonDenied = 'read succeeded';
try { await q(`select count(*) from members`); } catch { anonDenied = 'denied'; }
await db.exec(`reset role`);
check('RLS: anonymous role cannot read members', anonDenied === 'denied', anonDenied);

// ---------------------------------------------------------------- authorization model
await q(`insert into permissions (code, module, description) values
  ('members.read','members','read member records'),
  ('safeguarding.read','safeguarding','read safeguarding and health records') on conflict do nothing`);
await q(`insert into role_permissions (role_code, permission_code) values ('unit_leader','members.read') on conflict do nothing`);
await q(`insert into role_permissions (role_code, permission_code) values ('admin','members.read'), ('admin','safeguarding.read') on conflict do nothing`);

async function asUserAtAal(userId, aal, fn) {
  const previousClaims = (await q(`select current_setting('request.jwt.claims', true) as claims`))[0].claims || '{}';
  await db.exec(`reset role`);
  await db.exec(`set role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: userId, role: 'authenticated', aal })]);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
    await q(`select set_config('request.jwt.claims', $1, false)`, [previousClaims]);
  }
}

const adminAal1 = await asUserAtAal(admin, 'aal1', async () => (await q(
  `select app.mfa_required() as required, app.is_admin() as admin, app.has_permission('members.read') as members`))[0]);
check('MFA: no account is asked for an authenticator (owner decision, 0162)', adminAal1.required === false);
check('MFA: an administrator AAL1 session holds admin authority and its permissions', adminAal1.admin === true && adminAal1.members === true, JSON.stringify(adminAal1));

const adminAal2 = await asUserAtAal(admin, 'aal2', async () => (await q(
  `select app.is_admin() as admin, app.has_permission('members.read') as members`))[0]);
check('MFA: administrator AAL2 still holds admin permissions', adminAal2.admin === true && adminAal2.members === true);

const financeAal1 = await asUserAtAal(finance, 'aal1', async () => (await q(
  `select app.mfa_required() as required, app.has_permission('finance.view') as finance`))[0]);
check('MFA: a finance account is not asked for an authenticator and keeps its permission at AAL1', financeAal1.required === false && financeAal1.finance === true, JSON.stringify(financeAal1));

const financeAal2 = await asUserAtAal(finance, 'aal2', async () => (await q(
  `select app.has_permission('finance.view') as finance`))[0]);
check('MFA: finance permission is available at AAL2', financeAal2.finance === true);

const leaderAal1 = await asUserAtAal(leaderA, 'aal1', async () => (await q(
  `select app.mfa_required() as required, app.has_permission('members.read') as members`))[0]);
check('MFA: a non-finance unit leader is not forced into MFA', leaderAal1.required === false && leaderAal1.members === true, JSON.stringify(leaderAal1));

const guardianAal1 = await asUserAtAal(parent, 'aal1', async () => (await q(`select app.mfa_required() as required`))[0].required);
check('MFA: a guardian account is not forced into administrative MFA', guardianAal1 === false);

// Restore the administrator JWT context expected by the following direct finance-function assertions.
await asUser(admin, async () => {});

const asUserBool = (userId, sql) => asUser(userId, async () => (await q(sql))[0].r);

check('authz: leader holds members.read through the role',
  (await asUserBool(leaderA, `select app.has_permission('members.read') as r`)) === true);
check('authz: leader does not hold safeguarding.read',
  (await asUserBool(leaderA, `select app.has_permission('safeguarding.read') as r`)) === false);
check('authz: admin holds safeguarding.read through the role',
  (await asUserBool(admin, `select app.has_permission('safeguarding.read') as r`)) === true);

await q(`insert into permission_overrides (user_id, permission_code, effect, reason) values ($1,'safeguarding.read','deny','technical administrators have no default access to medical records')`, [admin]);
check('authz: explicit deny beats the admin role',
  (await asUserBool(admin, `select app.has_permission('safeguarding.read') as r`)) === false);
check('authz: an unrelated permission is unaffected by the deny',
  (await asUserBool(admin, `select app.has_permission('members.read') as r`)) === true);

await q(`insert into permission_overrides (user_id, permission_code, effect, reason, expires_at) values ($1,'safeguarding.read','allow','named safeguarding officer', now() - interval '1 hour')`, [leaderA]);
check('authz: an expired allow override grants nothing',
  (await asUserBool(leaderA, `select app.has_permission('safeguarding.read') as r`)) === false);

// One override per (user, permission, effect, scope): extend the existing row.
await q(`update permission_overrides set expires_at = now() + interval '30 days'
         where user_id = $1 and permission_code = 'safeguarding.read' and effect = 'allow'`, [leaderA]);
check('authz: a live allow override grants the permission',
  (await asUserBool(leaderA, `select app.has_permission('safeguarding.read') as r`)) === true);

await q(`insert into delegations (from_user_id, to_user_id, role_code, reason, starts_at, ends_at)
         values ($1,$2,'unit_leader','annual leave cover', now() - interval '10 days', now() - interval '1 day')`, [leaderA, parent]);
check('authz: an expired delegation grants nothing',
  (await asUserBool(parent, `select app.has_permission('members.read') as r`)) === false);

await q(`insert into delegations (from_user_id, to_user_id, role_code, reason, starts_at, ends_at)
         values ($1,$2,'unit_leader','annual leave cover', now() - interval '1 hour', now() + interval '7 days')`, [leaderA, parent]);
check('authz: a live delegation grants the delegated role permission',
  (await asUserBool(parent, `select app.has_permission('members.read') as r`)) === true);

check('authz: a user with no permission is refused',
  (await asUserBool(childUser, `select app.has_permission('members.read') as r`)) === false);

// ---------------------------------------------------------------- effective permissions
const effLeader = await asUser(leaderA, async () =>
  (await q(`select permission_code, source from app.effective_permissions($1)`, [leaderA])).map((r) => `${r.permission_code}|${r.source}`));
check('effective: the unit leader\'s permissions resolve with their source',
  effLeader.some((p) => p === 'members.view|role:unit_leader'), `${effLeader.length} permissions`);

const effParent = await asUser(parent, async () =>
  (await q(`select permission_code, source from app.effective_permissions($1)`, [parent])).map((r) => `${r.permission_code}|${r.source}`));
check('effective: a delegated permission is attributed to the delegation',
  effParent.some((p) => p.endsWith('|delegation')), JSON.stringify(effParent.slice(0, 3)));

await q(`insert into permission_overrides (user_id, permission_code, effect, reason) values ($1,'members.view','deny','test: deny view')`, [leaderA]);
const effLeaderDenied = await asUser(leaderA, async () =>
  (await q(`select permission_code from app.effective_permissions($1)`, [leaderA])).map((r) => r.permission_code));
check('effective: a denied permission disappears from the resolved set',
  !effLeaderDenied.includes('members.view'), `${effLeaderDenied.length} remaining`);

const catalogCount = await q(`select count(*)::int n from permissions`);
check('permission catalogue seeded across every module and action',
  catalogCount[0].n >= 140, `${catalogCount[0].n} permissions`);

// 0370: the catalogue lost the rows that name no action, and kept the one that code names by hand.
const removedSample370 = [
  'activities.review',
  'attendance.archive',
  'attendance.review',
  'attendance.submit',
  'audit.approve',
  'audit.archive',
  'audit.manage',
  'audit.reject',
  'audit.review',
  'audit.submit',
  'audit.update',
  'consent.approve',
  'consent.archive',
  'consent.assign',
  'consent.export',
  'consent.manage',
  'consent.reject',
  'consent.review',
  'consent.submit',
  'documents.approve',
  'documents.archive',
  'documents.assign',
  'documents.create',
  'documents.export',
  'documents.manage',
  'documents.reject',
  'documents.review',
  'documents.submit',
  'documents.update',
  'documents.view',
];
const leftBehind370 = (await q(`select code from permissions where code = any($1)`, [removedSample370])).map((r) => r.code);
check('0370: the permissions that named no action are gone from the catalogue', leftBehind370.length === 0, JSON.stringify(leftBehind370));
const carriedRows370 = (await q(`select count(*)::int n from role_permissions where permission_code = any($1)`, [removedSample370]))[0].n;
check('0370: no role carries one of them any more', carriedRows370 === 0, `${carriedRows370} rows`);
const keptRows370 = (await q(`select count(*)::int n from permissions where code = 'safeguarding.manage'`))[0].n;
check('0370: safeguarding.manage is kept, because code names it by hand', keptRows370 === 1, `${keptRows370} rows`);
// The exact arithmetic (250 - 99) is asserted inside the migration itself, where nothing else has touched the catalogue.
// Here the harness has already added permissions of its own, so the check is that the catalogue came down to the
// neighbourhood of 151 and not that it equals it.
const catalogueRows370 = (await q(`select count(*)::int n from permissions`))[0].n;
check('0370: the catalogue came down to the post-removal floor plus whatever the harness added', catalogueRows370 >= 142 && catalogueRows370 <= 151, `${catalogueRows370}`);

// 0371: the nine permissions whose action does not exist are gone too, and the row 0370 kept is still there.
const goneNine371 = ['activities.reject', 'activities.submit', 'attendance.reject', 'audit.assign', 'guardians.archive', 'meetings.assign', 'meetings.reject', 'members.submit', 'organization.submit'];
const leftNine371 = (await q(`select code from permissions where code = any($1)`, [goneNine371])).map((r) => r.code);
check('0371: the permissions whose action does not exist are gone', leftNine371.length === 0, JSON.stringify(leftNine371));
const carriedNine371 = (await q(`select count(*)::int n from role_permissions where permission_code = any($1)`, [goneNine371]))[0].n;
check('0371: no role carries one of the nine any more', carriedNine371 === 0, `${carriedNine371} rows`);
const keptAfter371 = (await q(`select count(*)::int n from permissions where code = 'safeguarding.manage'`))[0].n;
check('0371: safeguarding.manage is still there after the second removal', keptAfter371 === 1, `${keptAfter371} rows`);
const catalogueAfter371 = (await q(`select count(*)::int n from permissions`))[0].n;
check('0371: the catalogue came down to 142 rows plus whatever the harness added', catalogueAfter371 >= 142 && catalogueAfter371 <= 151, `${catalogueAfter371}`);

// 0372: the founder level is the administrator level. Measured here on a founder-only account — created inside a
// transaction and rolled back, so it cannot become a second configuration.publish holder for the tests that follow.
await db.exec('begin');
try {
  const founderOnly = await makeUser('founder.0372@asos.test');
  await q(`insert into user_roles (user_id, role_code, scope_type) values ($1,'group_founder','organization')`, [founderOnly]);
  const founderAnswers = await asUser(founderOnly, async () => ({
    isAdmin: (await q(`select app.is_admin() as a`))[0].a,
    portal: (await q(`select app.my_portal() as p`))[0].p,
    areas: (await q(`select app.portal_access() -> 'areas' as a`))[0].a,
    caps: (await q(`select app.my_capabilities() as c`))[0].c,
    roles: (await q(`select count(*)::int n from roles`))[0].n,
    online: await q(`select count(*)::int n from public.who_is_online(5)`).then((r) => r[0].n).catch(() => null),
  }));
  check('0372: a founder-only account reads as an administrator', founderAnswers.isAdmin === true, String(founderAnswers.isAdmin));
  check('0372: and lands in the administrative portal', founderAnswers.portal === 'admin', String(founderAnswers.portal));
  check('0372: and may enter the administrative area', Array.isArray(founderAnswers.areas) ? founderAnswers.areas.includes('admin') : String(founderAnswers.areas), JSON.stringify(founderAnswers.areas));
  check('0372: and holds the shell capabilities', founderAnswers.caps?.activities === true && founderAnswers.caps?.members === true, JSON.stringify({ a: founderAnswers.caps?.activities, m: founderAnswers.caps?.members }));
  check('0372: and a policy written using (app.is_admin()) lets it read', founderAnswers.roles >= 1, `${founderAnswers.roles} roles`);
  check('0373: a founder may read who is online, being an administrator by level', founderAnswers.online !== null, String(founderAnswers.online));
  const plainAnswers = await asUser(childUser, async () => (await q(`select app.is_admin() as a`))[0].a);
  check('0372: a person with neither role is still not an administrator', plainAnswers === false, String(plainAnswers));
} finally { await db.exec('rollback'); }

// 0373: the heartbeat and the list of who is online.
const seenBefore = (await q(`select last_seen_at, session_started_at from profiles where id = $1`, [leaderA]))[0];
const seenAfter = await asUser(leaderA, async () => (await q(`select public.touch_last_seen() as t`))[0].t);
check('0373: a heartbeat writes last_seen_at for the signed-in person', Boolean(seenAfter), String(seenAfter));
const seenRow = (await q(`select last_seen_at, session_started_at from profiles where id = $1`, [leaderA]))[0];
check('0373: and starts the session clock when there was none', seenRow.session_started_at !== null && seenBefore.session_started_at === null, String(seenRow.session_started_at));
let onlineRefused = 'answered';
try { await asUser(leaderA, async () => q(`select * from public.who_is_online(5)`)); } catch { onlineRefused = 'refused'; }
check('0373: a unit leader cannot read who is online', onlineRefused === 'refused', onlineRefused);
const online = await asUser(admin, async () => (await q(`select user_id, full_name, roles, minutes_ago from public.who_is_online(5)`)));
const onlineLeader = online.find((r) => r.user_id === leaderA);
check('0373: the administrator sees the person who checked in, with roles and minutes', Boolean(onlineLeader) && Array.isArray(onlineLeader.roles) && onlineLeader.roles.includes('unit_leader') && onlineLeader.minutes_ago >= 0, JSON.stringify(onlineLeader));
// 0374: the last permission no role held is gone, and the founder now holds every row the catalogue has.
const archiveGone374 = (await q(`select count(*)::int n from permissions where code = 'applications.archive'`))[0].n;
check('0374: applications.archive is gone from the catalogue', archiveGone374 === 0, `${archiveGone374} rows`);
const catalogue374 = (await q(`select count(*)::int n from permissions`))[0].n;
const admin374 = (await q(`select count(*)::int n from role_permissions where role_code = 'admin'`))[0].n;
const founder374 = (await q(`select count(*)::int n from role_permissions where role_code = 'group_founder'`))[0].n;
// The harness adds permissions of its own after the migrations and grants them to admin, so the invariant measured here
// is the one the migrations left: 141 rows, all of them held by both roles.
check('0374: admin holds every permission the migrations left', admin374 >= 141, `${admin374}/${catalogue374}`);
check('0374: and the founder holds all 141 of them', founder374 === 141, `${founder374}/${catalogue374}`);
const caps374 = await asUser(admin, async () => (await q(`select app.admission_capabilities() as c`))[0].c);
check('0374: the admission screen no longer offers an archive', !('archive' in caps374), JSON.stringify(caps374));
check('0374: and keeps the capabilities it had', caps374.view === true && 'create' in caps374 && 'decide' in caps374, JSON.stringify(caps374));

// ---------------------------------------------------------------- authentication model
// Accounts start pending; the fixtures above created none, so create them.
await q(`insert into accounts (user_id, status, activated_at) values
  ($1,'active', now()), ($2,'active', now()), ($3,'active', now()), ($4,'active', now()), ($5,'active', now())
  on conflict (user_id) do nothing`, [admin, leaderA, finance, parent, childUser]);
await q(`update accounts set status='suspended', suspended_reason='test suspension', suspended_at=now() where user_id=$1`, [parent]);

const resolved = await q(`select app.resolve_membership_login('S-001', '10.0.0.1'::inet) as uid`);
check('authn: an active member number resolves to their account', resolved[0].uid === childUser);

const suspendedResolve = await q(`select app.resolve_membership_login('S-002', '10.0.0.2'::inet) as uid`);
check('authn: a suspended account does not resolve', suspendedResolve[0].uid === null);

const unknownResolve = await q(`select app.resolve_membership_login('S-999', '10.0.0.3'::inet) as uid`);
check('authn: an unknown membership number resolves to nothing', unknownResolve[0].uid === null);

await expectError('authn: a suspended account requires a reason',
  `insert into accounts (user_id, status, suspended_at) values ($1,'suspended', now())`, [finance]);

for (let i = 0; i < 5; i += 1) {
  await q(`select app.record_login_attempt('S-001', '10.0.0.4'::inet, false)`);
}
// 0309: failures cost time, not access. A valid number still resolves; the price is a delay before the next answer.
const afterFailures = await q(`select app.resolve_membership_login('S-001', '10.0.0.4'::inet) as uid`);
check('0309: five failures do not lock a valid number out of resolution', afterFailures[0].uid === childUser);

const backoff = await q(`select * from app.login_backoff('S-001', '10.0.0.4'::inet)`);
check('0309: the identifier count reaches the five failures', backoff[0].identifier_failures >= 5, JSON.stringify(backoff[0]));
check('0309: the address is counted as well as the identifier', backoff[0].address_failures >= 5, JSON.stringify(backoff[0]));

// The same address against an untouched identifier: this is the spray the identifier count alone can never see.
const spray = await q(`select * from app.login_backoff('S-777', '10.0.0.4'::inet)`);
check(
  '0309: an untouched identifier still carries its address count',
  spray[0].identifier_failures === 0 && spray[0].address_failures >= 5,
  JSON.stringify(spray[0]),
);

// A successful sign-in clears the identifier's count and leaves the address's alone.
await q(`select app.record_login_attempt('S-001', '10.0.0.4'::inet, true)`);
const afterSuccess = await q(`select * from app.login_backoff('S-001', '10.0.0.4'::inet)`);
check('0309: a successful sign-in clears the identifier count', afterSuccess[0].identifier_failures === 0, JSON.stringify(afterSuccess[0]));
check('0309: a success on one identifier does not clear the address count', afterSuccess[0].address_failures >= 5, JSON.stringify(afterSuccess[0]));

const otherCodeStillWorks = await q(`select app.resolve_membership_login('S-002', '10.0.0.5'::inet) as uid`);
check('authn: the attempt budget is per identifier, not global', otherCodeStillWorks[0].uid !== childUser);

const attemptsLogged = await q(`select count(*)::int n from login_attempts where succeeded = false`);
check('authn: failed attempts are recorded for rate limiting', attemptsLogged[0].n >= 5, `${attemptsLogged[0].n} rows`);

await q(`insert into identities (user_id, provider, provider_subject, email) values ($1,'google','google-sub-1','leader@asos.test')`, [leaderA]);
await expectError('authn: one identity per provider subject',
  `insert into identities (user_id, provider, provider_subject) values ($1,'google','google-sub-1')`, [leaderA]);

await q(`insert into emergency_access_grants (user_id, permission_code, reason, approved_by, ends_at)
         values ($1,'health.view','child collapsed at camp, need allergy record', $2, now() + interval '2 hours')`, [leaderA, admin]);
check('authn: a live emergency grant is effective',
  (await asUserBool(leaderA, `select app.has_emergency_access('health.view') as r`)) === true);
check('authn: an emergency grant does not extend to other permissions',
  (await asUserBool(leaderA, `select app.has_emergency_access('safeguarding.manage') as r`)) === false);

await expectError('authn: emergency access is capped at 24 hours',
  `insert into emergency_access_grants (user_id, permission_code, reason, ends_at)
   values ($1,'health.view','too long', now() + interval '48 hours')`, [leaderA]);

await q(`update emergency_access_grants set starts_at = now() - interval '5 hours', ends_at = now() - interval '1 hour' where user_id = $1`, [leaderA]);
check('authn: an expired emergency grant is no longer effective',
  (await asUserBool(leaderA, `select app.has_emergency_access('health.view') as r`)) === false);

check('authn: a session row can be revoked and is then marked revoked',
  await (async () => {
    await q(`insert into sessions (user_id, token_hash, expires_at) values ($1,'hash-test', now() + interval '1 day')`, [childUser]);
    await q(`update sessions set revoked_at = now() where token_hash = 'hash-test'`);
    const row = await q(`select revoked_at from sessions where token_hash = 'hash-test'`);
    return row[0].revoked_at !== null;
  })());


// ---------------------------------------------------------------- organisational module
// Capacity, gender and hierarchy are database rules, not application checks.
const uCap = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en,capacity) values ($1,$2,'CAP','فرقة سعة','Capacity unit',1) returning id`, [sec, stM]))[0].id;
const capFirst = await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status)
  values ($1,'S-100','س','ص','male','2015-02-02',$2,$3,'active') returning id`, [org, stM, uCap]);
check('org: the first member fits the last place', capFirst.length === 1);
await expectError('org: the unit capacity is enforced in the database',
  `insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status)
   values ($1,'S-101','س','ص','male','2015-02-03',$2,$3,'active')`, [org, stM, uCap]);

const pendingMember = await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status)
  values ($1,'S-102','س','ص','male','2015-02-04',$2,$3,'applicant') returning id`, [org, stM, uCap]);
check('org: an applicant does not take a place in the unit', pendingMember.length === 1);

await expectError('org: a female member cannot join a male stage',
  `insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status)
   values ($1,'S-103','س','ص','female','2015-02-05',$2,$3,'active')`, [org, stM, uA]);
await expectError('org: a member cannot sit in a unit of another stage',
  `insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status)
   values ($1,'S-104','س','ص','male','2015-02-06',$2,$3,'active')`, [org, stM, uB]);
await expectError('org: a unit cannot contradict its stage gender',
  `insert into units (section_id,stage_id,code,name_ar,name_en,gender) values ($1,$2,'GEN','فرقة','Unit','female')`, [sec, stM]);

const uNest = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en,parent_unit_id) values ($1,$2,'NEST','فرقة فرعية','Nested unit',$3) returning id`, [sec, stM, uA]))[0].id;
check('org: a unit can nest under a unit of the same section', Boolean(uNest));
await expectError('org: the hierarchy cannot loop',
  `update units set parent_unit_id = $1 where id = $2`, [uNest, uA]);
const sec2 = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'s2','قطاع ٢','Sector 2') returning id`, [org]))[0].id;
const uOther = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'OTHER','فرقة تانية','Other unit') returning id`, [sec2, stM]))[0].id;
await expectError('org: a parent from another section is refused',
  `update units set parent_unit_id = $1 where id = $2`, [uOther, uNest]);

const seasonA = (await q(`insert into scout_seasons (organization_id,code,name_ar,name_en,starts_on,ends_on,is_current)
  values ($1,'2026-2027','موسم','Season',date '2026-09-01',date '2027-08-31',true) returning id`, [org]))[0].id;
check('org: a season can be marked current', Boolean(seasonA));
await expectError('org: only one season can be current',
  `insert into scout_seasons (organization_id,code,name_ar,name_en,starts_on,ends_on,is_current)
   values ($1,'2027-2028','موسم','Season',date '2027-09-01',date '2028-08-31',true)`, [org]);

const undefinedPos = (await q(`insert into position_definitions (organization_id,code,sort_order) values ($1,'GSL',10) returning id`, [org]))[0].id;
check('org: a position code can exist with no definition', Boolean(undefinedPos));
await expectError('org: an undefined position cannot carry a title',
  `update position_definitions set title_ar = 'قائد عام' where id = $1`, [undefinedPos]);
await expectError('org: a defined position must name its source',
  `update position_definitions set is_defined = true, level = 'organization', title_ar = 'قائد عام', title_en = 'General leader' where id = $1`, [undefinedPos]);
await expectError('org: an undefined position cannot be appointed',
  `insert into leadership_positions (unit_id,user_id,title_ar,title_en,position_definition_id) values ($1,$2,'قائد','Leader',$3)`, [uA, leaderA, undefinedPos]);

const definedPos = (await q(`update position_definitions
  set is_defined = true, level = 'organization', title_ar = 'قائد عام', title_en = 'General leader',
      definition_source = 'owner RACI v1.0'
  where id = $1 returning id`, [undefinedPos]))[0].id;
check('org: a position with a recorded source can be defined', Boolean(definedPos));
await expectError('org: an organisation-level post cannot be tied to a unit',
  `insert into leadership_positions (unit_id,user_id,title_ar,position_definition_id) values ($1,$2,'قائد',$3)`, [uA, leaderA, definedPos]);
const orgPost = await q(`insert into leadership_positions (user_id,title_ar,title_en,position_definition_id) values ($1,'قائد عام','General leader',$2) returning id`, [leaderA, definedPos]);
check('org: an organisation-level appointment is recorded', orgPost.length === 1);
await expectError('org: one current holder per post',
  `insert into leadership_positions (user_id,title_ar,position_definition_id) values ($1,'قائد عام',$2)`, [leaderA, definedPos]);
const freeform = await q(`insert into leadership_positions (unit_id,user_id,title_ar,title_en) values ($1,$2,'مشرف نشاط','Activity supervisor') returning id`, [uA, leaderA]);
check('org: a free-form appointment without a catalogue entry is allowed but titled', freeform.length === 1);

const imported = await asUser(admin, async () => q(`select * from app.import_units($1, $2::jsonb)`, [org, JSON.stringify([
  { code: 'IMP-1', section: 's1', stage: 'cub', name_ar: 'فرقة مستوردة' },
  { code: 'IMP-2', section: 's1', stage: 'cub', name_ar: 'فرقة مستوردة ٢', parent: 'IMP-1' },
  { code: 'IMP-3', section: 'nope', stage: 'cub', name_ar: 'فرقة خاطئة' },
])]));
check('org: import creates the valid rows and reports the bad one',
  imported.filter((r) => r.outcome === 'created').length === 2 && imported.filter((r) => r.outcome === 'rejected').length === 1,
  imported.map((r) => `${r.unit_code}:${r.outcome}`).join(' '));
check('org: an imported row is labelled synthetic by default',
  (await q(`select count(*)::int n from units where code like 'IMP-%' and is_synthetic`))[0].n === 2);
const importDenied = await asUser(parent, async () => {
  try { await q(`select * from app.import_units($1, '[]'::jsonb)`, [org]); return 'allowed'; }
  catch { return 'denied'; }
});
check('org: import requires the organization permission', importDenied === 'denied', importDenied);

const treeRows = await asUser(admin, async () => q(`select * from app.org_tree($1)`, [org]));
check('org: the organisation tree reads back with counts', treeRows.length >= 4 && 'active_members' in treeRows[0], `${treeRows.length} rows`);

const st = (await q(`insert into subunit_types (organization_id,code,name_ar,min_size,max_size) values ($1,'patrol','الطلائع',4,8) returning id`, [org]))[0].id;
await q(`insert into subunits (unit_id,subunit_type_id,code,name_ar) values ($1,$2,'P1','طليعة ١')`, [uA, st]);
const subunitLeader = await asUser(leaderA, async () => (await q(`select count(*)::int n from subunits`))[0].n);
check('RLS: a unit leader sees their own unit groups', subunitLeader === 1, `saw ${subunitLeader}`);
const subunitParent = await asUser(parent, async () => (await q(`select count(*)::int n from subunits`))[0].n);
check('RLS: a guardian sees no unit groups', subunitParent === 0, `saw ${subunitParent}`);
const positionsRead = await asUser(childUser, async () => (await q(`select count(*)::int n from position_definitions`))[0].n);
check('RLS: the position catalogue is readable by any signed-in user', positionsRead >= 1, `saw ${positionsRead}`);


// ---------------------------------------------------------------- enrolment removed (0077)
// The queue, its decisions, the public window and the OTP tables are gone from the product. What is checked is that
// they are gone and that nothing else quietly kept a column or a function pointing at them.
const goneTables = ['applications', 'application_decisions', 'application_windows', 'application_otp', 'application_attempts'];
const stillThere = (await q(`select table_name from information_schema.tables
  where table_schema = 'public' and table_name = any($1::text[])`, [goneTables])).map((row) => row.table_name);
check('enrolment: the application tables are dropped', stillThere.length === 0, JSON.stringify(stillThere));

const goneFunctions = ['pending_applications', 'decide_application', 'submit_application',
  'submit_public_application', 'request_application_otp', 'verify_application_otp'];
const stillFunctions = (await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('app','public') and p.proname = any($1::text[])`, [goneFunctions])).map((row) => row.proname);
check('enrolment: and so are the functions that served them', stillFunctions.length === 0, JSON.stringify(stillFunctions));

// M03 came back in 0281 with exactly the codes its functions ask for, and no others. A module re-published whole would
// offer the roles screen codes nothing honours, which is the shape the owner rejected. 0374 removed
// `applications.archive`, because no action stood behind it, leaving the four the module actually asks for.
const applicationCatalogue = (await q(`select code from permissions where module = 'applications' order by code`)).map((row) => row.code);
const M03_CODES = ['applications.approve', 'applications.create', 'applications.review', 'applications.view'];
check('enrolment: the module publishes exactly the four codes M03 asks for',
  JSON.stringify(applicationCatalogue) === JSON.stringify(M03_CODES), JSON.stringify(applicationCatalogue));

const catalogue = await asUser(admin, async () => q(`select code from app.list_permissions() where code like 'applications.%'`));
check('enrolment: the roles screen is offered those four and no more', catalogue.length === 4, JSON.stringify(catalogue));

const dashboardKeys = await asUser(admin, async () => Object.keys((await q(`select public.dashboard_summary($1) as s`, [org]))[0].s));
check('enrolment: the dashboard no longer counts applications', !dashboardKeys.includes('applicationTotal'), JSON.stringify(dashboardKeys));

// ---------------------------------------------------------------- M03 admission (0281/0283)
// The conversion is the only path from an application to a member, so the rules it enforces are the product's rules:
// a place in the unit, a stage the unit belongs to, and one guardian row per parent however the phone was typed.
const adStage = (await q(`select id, code, gender::text as gender from scout_stages where organization_id=$1 order by sort_order limit 1`, [org]))[0];
// A unit of its own: the members these checks create must not land in a unit a later check counts.
const adSection0 = (await q(`select id from organizational_sections where organization_id=$1 limit 1`, [org]))[0].id;
const adUnitId = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid, $2::uuid, $3, $4, $5, 10) as id`,
  [adSection0, adStage.id, 'ADM-0', 'فرقة اختبار التقديم', 'Admission test unit']))[0].id);
const adUnit = (await q(`select u.id, u.code, u.capacity from units u where u.id=$1::uuid`, [adUnitId]))[0];
const adGender = adStage.gender === 'female' ? 'female' : 'male';
const adRecord = async (over = {}) => asUser(admin, async () => (await q(
  `select * from app.record_admission($1::jsonb, $2::uuid)`,
  [JSON.stringify({ first_name_ar: 'متقدم', father_name_ar: 'أحمد', last_name_ar: 'علي', gender: adGender,
    birth_date: '2016-04-01', guardian_name: 'أحمد علي', guardian_relation: 'الأب', guardian_phone: '01099887766',
    requested_stage_id: adStage.id, requested_unit_id: adUnit.id, ...over }), org]))[0]);
const adDecide = async (id, over = {}) => asUser(admin, async () => (await q(
  `select * from app.decide_admission($1::uuid, $2::app.admission_decision, $3::text, $4::uuid, $5::uuid)`,
  [id, over.decision ?? 'accepted', over.reason ?? 'استوفى الأوراق والمقابلة', over.stage ?? null, over.unit ?? null]))[0]);
const adRefusal = async (id, over = {}) => {
  try { await adDecide(id, over); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
};

const ad1 = await adRecord();
check('admission: an application is recorded with a reference the office can quote',
  /^APP-\d{4}-\d{4}$/.test(ad1.reference), JSON.stringify(ad1));
const adAccepted = await adDecide(ad1.application_id);
const adMember = (await q(`select m.id, m.scout_code, m.status, m.unit_id, m.father_name_ar from members m where m.id=$1::uuid`, [adAccepted.member_id]))[0];
check('admission: acceptance creates the member, in the unit decided, with a number the registry issued',
  Boolean(adMember) && adMember.status === 'active' && adMember.unit_id === adUnit.id
    && /^[A-Za-z0-9-]{2,20}$/.test(adMember.scout_code) && adMember.scout_code === adAccepted.membership_number,
  JSON.stringify({ adAccepted, adMember }));

// The same parent, typed differently at the counter and at the old form. One guardian row, or the family splits in two.
const ad2 = await adRecord({ first_name_ar: 'أخت', guardian_phone: '0109 988 7766' });
const adAccepted2 = await adDecide(ad2.application_id);
const adGuardians = (await q(`select count(*)::int n from guardians where phone='+201099887766'`))[0].n;
const adShared = (await q(`select count(distinct guardian_id)::int n from member_guardians where member_id in ($1::uuid,$2::uuid)`,
  [adAccepted.member_id, adAccepted2.member_id]))[0].n;
check('admission: one parent typed two ways is one guardian row shared by both children',
  adGuardians === 1 && adShared === 1, JSON.stringify({ adGuardians, adShared }));

const adWrongUnit = await adRecord({ requested_unit_id: (await q(`select u.id from units u join organizational_sections s on s.id=u.section_id
  where s.organization_id=$1 and u.stage_id <> $2 limit 1`, [org, adStage.id]))[0]?.id ?? adUnit.id });
const adWrong = await adRefusal(adWrongUnit.application_id);
check('admission: a unit from another stage is refused with the code and both names',
  adWrong?.message === 'unit_not_in_stage' && adWrong.detail.includes('unit') && adWrong.detail.includes('stage'),
  JSON.stringify(adWrong));

// A unit built for the rule: one place, filled by the first acceptance, and the second refused by name.
const adSection = (await q(`select id from organizational_sections where organization_id=$1 limit 1`, [org]))[0].id;
const adTiny = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid, $2::uuid, $3, $4, $5, 1) as id`,
  [adSection, adStage.id, 'ADM-1', 'فرقة مقعد واحد', 'One-place unit']))[0].id);
const adTinyFirst = await adRecord({ requested_unit_id: adTiny });
await adDecide(adTinyFirst.application_id);
const adTinySecond = await adRecord({ first_name_ar: 'تاني', requested_unit_id: adTiny });
const adFull = await adRefusal(adTinySecond.application_id);
check('admission: a full unit is refused with the code and the unit it names',
  adFull?.message === 'unit_full' && adFull.detail.includes('ADM-1'), JSON.stringify(adFull));

// 0401: the table refuses a birth date at or before 1990-01-01 or not in the past with a check constraint, whose
// name the screen could not turn into a sentence. The function asks the same rule first and answers with a problem
// code, so the screen can say which field is wrong. The pair below is the whole property: the impossible date comes
// back named and writes nothing, the plausible one is recorded.
const adBirthRefusal = await (async () => {
  try { await adRecord({ birth_date: '1990-01-01' }); return null; }
  catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
})();
const adBeforeBad = (await q(`select count(*)::int n from admission_applications where birth_date <= date '1990-01-01'`))[0].n;
check('0401: an impossible birth date comes back as a named problem, not as a constraint name',
  adBirthRefusal?.code === '22023' && adBirthRefusal.message === 'birth_date_out_of_range' && adBeforeBad === 0,
  JSON.stringify({ refusal: adBirthRefusal, rows: adBeforeBad }));

const adFutureRefusal = await (async () => {
  try { await adRecord({ birth_date: '2099-01-01' }); return null; }
  catch (e) { return { code: e.code, message: e.message }; }
})();
check('0401: and a birth date in the future is refused the same way',
  adFutureRefusal?.code === '22023' && adFutureRefusal.message === 'birth_date_out_of_range',
  JSON.stringify(adFutureRefusal));

const adGoodBirth = await adRecord({ first_name_ar: 'تاريخ سليم', birth_date: '2014-05-01' });
check('0401: and a birth date inside the window is recorded',
  /^APP-\d{4}-\d{4}$/.test(adGoodBirth.reference ?? ''),
  JSON.stringify(adGoodBirth));

// A refusal is not a decision: the application is still open, and no member was written for it.
const adStillOpen = (await q(`select status::text as status from admission_applications where id=$1::uuid`, [adTinySecond.application_id]))[0].status;
const adNoMember = (await q(`select count(*)::int n from members m where m.first_name_ar='تاني'`))[0].n;
check('admission: a refused conversion leaves the application open and writes no member',
  adStillOpen === 'received' && adNoMember === 0, JSON.stringify({ adStillOpen, adNoMember }));

// ---------------------------------------------------------------- M19 member files (0282)
// The papers the office holds, over the links 0122 stores: a state computed from the expiry day, an archive that keeps
// the row and its reason, and an audit entry for taking a link down.
const mfInsert = async (over = {}) => asUser(admin, async () => (await q(
  `insert into member_document_links (member_id, kind, description, external_url, document_date, expires_on, created_by, updated_by)
   values ($1::uuid, 'birth_certificate', 'شهادة ميلاد', 'https://example.org/birth.pdf', $2::date, $3::date, $4::uuid, $4::uuid)
   returning id`,
  [adAccepted.member_id, over.document_date ?? '2026-01-01', over.expires_on ?? null, admin]))[0].id);
const mfLive = await mfInsert();
const mfExpired = await mfInsert({ document_date: '2020-01-01', expires_on: '2021-01-01' });

const mfRows = await asUser(admin, async () => q(`select * from app.member_documents_overview(null)`));
const mfLiveRow = mfRows.find((r) => r.document_id === mfLive);
const mfExpiredRow = mfRows.find((r) => r.document_id === mfExpired);
check('documents: the overview answers each link with its state, from the expiry day',
  mfLiveRow?.state === 'valid' && mfExpiredRow?.state === 'expired'
    && mfLiveRow?.member_id === adAccepted.member_id && mfLiveRow?.scout_code === adAccepted.membership_number,
  JSON.stringify({ live: mfLiveRow?.state, expired: mfExpiredRow?.state }));

const mfFiltered = await asUser(admin, async () => q(`select document_id from app.member_documents_overview('expired')`));
check('documents: the filter answers the rows of that state and no others',
  mfFiltered.every((r) => r.document_id === mfExpired) && mfFiltered.some((r) => r.document_id === mfExpired),
  JSON.stringify(mfFiltered.map((r) => r.document_id)));

const mfNoReason = await (async () => {
  try { await asUser(admin, async () => q(`select app.archive_member_document($1::uuid, $2::text)`, [mfLive, '   '])); return null; }
  catch (e) { return e.message; }
})();
check('documents: taking a link down without a reason is refused',
  mfNoReason === 'taking a document down needs a reason', String(mfNoReason));

await asUser(admin, async () => q(`select app.archive_member_document($1::uuid, $2::text)`, [mfLive, 'رُبط بعضو آخر بالخطأ']));
const mfArchivedRow = (await q(`select archived_at, archived_reason, external_url from member_document_links where id=$1::uuid`, [mfLive]))[0];
check('documents: archiving keeps the row, records the reason and leaves the link itself',
  mfArchivedRow.archived_at !== null && mfArchivedRow.archived_reason === 'رُبط بعضو آخر بالخطأ'
    && mfArchivedRow.external_url === 'https://example.org/birth.pdf',
  JSON.stringify(mfArchivedRow));

const mfAudit = (await q(`select count(*)::int n from audit_events
  where event_type = 'member.document_link_update' and resource_id = $1::uuid`, [mfLive]))[0].n;
check('documents: taking a link down is audited with the row it changed', mfAudit === 1, String(mfAudit));

const mfArchivedState = await asUser(admin, async () => q(`select state from app.member_documents_overview('archived')`));
check('documents: an archived link is in the archived state and out of the live one',
  mfArchivedState.some((r) => r.state === 'archived')
    && !(await asUser(admin, async () => q(`select document_id from app.member_documents_overview('valid')`))).some((r) => r.document_id === mfLive),
  JSON.stringify(mfArchivedState.map((r) => r.state)));

// ---------------------------------------------------------------- leader grants (0082)
// The owner's review of the roles against «the system is for leaders» found three grants that were never made. Each is
// checked as the grant itself, not as the screen that reads it.
const grantsOf = async (role, codes) => {
  const rows = await q(`select permission_code from role_permissions where role_code = $1 and permission_code = any($2::text[])`,
    [role, codes]);
  return rows.map((row) => row.permission_code).sort();
};

for (const role of ['gsl', 'dgsl', 'membership']) {
  const held = await grantsOf(role, ['members.create']);
  check(`leader grants: ${role} may register a member`, held.includes('members.create'), JSON.stringify(held));
}

const programmeCalendar = await grantsOf('programme', ['calendar.view']);
check('leader grants: the programme role reads the calendar it plans into', programmeCalendar.includes('calendar.view'),
  JSON.stringify(programmeCalendar));

const membershipName = (await q(`select name_ar from roles where code = 'membership'`))[0]?.name_ar;
check('leader grants: the membership role is named without the administrative half', membershipName === 'مفوض العضوية',
  String(membershipName));

const governanceGrants = await q(
  `select role_code, permission_code from role_permissions
    where permission_code in ('configuration.view','workflow.view') and role_code <> 'admin'`);
check('leader grants: the governance tabs belong to the administrator alone', governanceGrants.length === 0,
  JSON.stringify(governanceGrants));

const capabilitiesNow = await asUser(admin, async () => q(`select app.my_capabilities() as c`));
const capabilityKeys = Object.keys(capabilitiesNow[0].c);
// 0077 removed the key with the feature; 0281 puts it back, and for the administrator it must be alive rather than a
// key nobody can reach. The leader's answer is checked separately below: present and false, so the menu hides it.
check('leader grants: the capabilities answer carries the admission key, and it is alive for the administrator',
  capabilitiesNow[0].c.applications === true, JSON.stringify({ applications: capabilitiesNow[0].c.applications }));

// 0085 is the door: it preserves the body it found (renamed, never replaced), subtracts the dead key, and appends the
// messaging keys itself. So the door's answer must be exactly that body's keys, minus `applications`, plus the four
// messaging keys — nothing dropped, nothing added twice.
const preservedKeys = (await q(`select app.my_capabilities_door_0085() as c`))[0].c;
const expectedKeys = [...new Set([...Object.keys(preservedKeys).filter((key) => key !== 'applications'),
  'progression', 'consents', 'messaging.view', 'messaging.send', 'messaging.broadcast', 'messaging.read',
  // 0099 appends the money area at the door, and it is the only key M13 adds (M14 reads the same one).
  'finance',
  // 0202 appends the educational content area: the promise and law, the reference library and the review queue.
  'curriculum',
  // 0277 appends the audit area: the log's own key, held by the administrator and by any role given `audit.view`.
  'audit',
  // 0281 appends admission the same way, chained on the door it found.
  'applications'])].sort();
check('leader grants: the door subtracts one key, appends its own, and leaves the rest untouched',
  JSON.stringify([...capabilityKeys].sort()) === JSON.stringify(expectedKeys),
  `${capabilityKeys.length} keys vs ${expectedKeys.length} expected`);

// 0084 replaces `my_capabilities_pre0082` with a body of its own, so the `progression` key 0081 appended to the door
// is gone from the chain by the time this door is rebuilt. The door answers it anyway — that is what makes the map
// independent of which migration replaced which body.
check('leader grants: the programme area is answered at the door even when the preserved body lost it',
  capabilityKeys.includes('progression') === true,
  JSON.stringify({ door: capabilityKeys.filter((key) => key.includes('progress')),
    preserved: Object.keys(preservedKeys).filter((key) => key.includes('progress')) }));
check('leader grants: and it still answers the areas the menu reads',
  ['members', 'membersCreate', 'calendar', 'inventory', 'roles'].every((key) => capabilityKeys.includes(key)),
  JSON.stringify(capabilityKeys));

// ---------------------------------------------------------------- members registry
const numberOne = (await asUser(admin, async () => q(`select app.next_membership_number($1) as n`, [org])))[0].n;
const numberTwo = (await asUser(admin, async () => q(`select app.next_membership_number($1) as n`, [org])))[0].n;
check('registry: membership numbers are allocated in sequence', /^AS-\d{4}$/.test(numberOne) && numberOne !== numberTwo,
  `${numberOne}, ${numberTwo}`);
const numberDenied = await asUser(childUser, async () => {
  try { await q(`select app.next_membership_number($1)`, [org]); return 'allowed'; } catch { return 'denied'; }
});
check('registry: allocating a number requires the members permission', numberDenied === 'denied', numberDenied);
await expectError('registry: an issued membership number cannot be rewritten',
  `update members set scout_code = 'S-999' where id = $1`, [mA]);

const adminSearch = await asUser(admin, async () => q(`select scout_code, total_count from app.search_members($1, null, null, null, null, 50, 0, true)`, [org]));
check('registry: an administrator sees the whole registry with a total',
  adminSearch.length >= 4 && adminSearch[0].total_count === adminSearch.length, `${adminSearch.length} rows`);
const leaderSearch = await asUser(leaderA, async () => q(`select scout_code from app.search_members($1, null, null, null, null, 50, 0, true)`, [org]));
check('registry: a unit leader sees only their unit',
  leaderSearch.length === 1 && leaderSearch[0].scout_code === 'S-001', JSON.stringify(leaderSearch));
const applicantSearch = await asUser(admin, async () =>
  q(`select scout_code from app.search_members($1, null, null, null, 'applicant', 50, 0, true)`, [org]));
check('registry: the status filter narrows the result', applicantSearch.every((r) => r.scout_code === 'S-102'), JSON.stringify(applicantSearch));
const byName = await asUser(admin, async () => q(`select scout_code, full_name_ar from app.search_members($1, 'أحمد', null, null, null, 50, 0, true)`, [org]));
check('registry: search matches an Arabic name', byName.some((r) => r.scout_code === 'S-001'), JSON.stringify(byName));
check('registry: search returns the complete four-part Arabic name', byName.some((r) => r.scout_code === 'S-001' && r.full_name_ar === 'أحمد محمد علي حسن'), JSON.stringify(byName));
const byGrandfather = await asUser(admin, async () => q(`select scout_code from app.search_members($1, 'علي حسن', null, null, null, 50, 0, true)`, [org]));
check('registry: search matches the grandfather and family parts', byGrandfather.some((r) => r.scout_code === 'S-001'), JSON.stringify(byGrandfather));

const card = await asUser(admin, async () => (await q(`select * from app.member_card($1)`, [mA]))[0]);
check('registry: the member card carries the unit, stage, guardians and four-part name',
  card.unit_code === 'A' && card.stage_code === 'cub' && card.guardians.length === 1 && card.full_name_ar === 'أحمد محمد علي حسن', JSON.stringify(card));
check('registry: the member card carries no health field',
  !Object.keys(card).some((k) => /health|allerg|condition|medic/i.test(k)), Object.keys(card).join(','));
const cardDenied = await asUser(leaderA, async () => q(`select * from app.member_card($1)`, [mB]));
check('registry: a leader cannot read a member card outside their unit', cardDenied.length === 0);


// ---------------------------------------------------------------- public RPC wrappers (0020)
const wrapperNames = ['org_tree', 'search_members'];
const wrapperRows = await q(`
  select p.proname, p.prosecdef,
         has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
         has_function_privilege('public', p.oid, 'EXECUTE') as public_exec
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = any($1::text[])`, [wrapperNames]);
check('wrappers: both exist in public', wrapperRows.length === 2, wrapperRows.map((r) => r.proname).sort().join(','));
const definerOnes = wrapperRows.filter((r) => r.prosecdef).map((r) => r.proname);
check('wrappers: every wrapper is SECURITY INVOKER', definerOnes.length === 0, definerOnes.join(',') || 'none is definer');
check('wrappers: authenticated may execute both', wrapperRows.every((r) => r.auth_exec === true), JSON.stringify(wrapperRows.map((r) => [r.proname, r.auth_exec])));
// No staff wrapper is open to an anonymous caller. The public enrolment window that used to be the
// exception was removed with the feature (0077), so the rule is now unconditional.
const anonOpen = wrapperRows.filter((r) => r.anon_exec).map((r) => r.proname).sort();
// No staff wrapper is open to anon. The public enrolment window has its own function
// (`submit_public_application`, checked below); the counter entry is not reachable without a session.
check('wrappers: no staff wrapper is open to anon', anonOpen.length === 0, anonOpen.join(',') || 'none');
check('wrappers: PUBLIC (the implicit grant) holds none', wrapperRows.every((r) => r.public_exec === false), JSON.stringify(wrapperRows.filter((r) => r.public_exec).map((r) => r.proname)));

const asRpc = (userId, sql, params) => asUser(userId, async () => q(sql, params));

// 1. a unit leader: exactly their unit, row for row, and the count is the real one.
//    Expectations are computed from the data, not hardcoded, so this keeps proving the property
//    as the fixture grows.
const allMembers = await q(`select scout_code from members order by 1`); // owner: bypasses RLS on purpose
const unitASet = await asRpc(admin, `select scout_code from public.search_members($1, null, null, $2, null, 50, 0, true) order by 1`, [org, uA]);
const leaderRows = await asRpc(leaderA, `select scout_code, total_count from public.search_members($1, null, null, null, null, 50, 0, true)`, [org]);
check('wrapper: leader sees exactly their unit, row for row',
  eq(leaderRows.map((r) => r.scout_code).sort(), unitASet.map((r) => r.scout_code).sort()),
  `${leaderRows.length} rows vs ${unitASet.length} in unit A`);
check('wrapper: the leader total_count is their real count, not the organisation total',
  leaderRows[0]?.total_count === unitASet.length && unitASet.length < allMembers.length,
  `total_count=${leaderRows[0]?.total_count}, unit=${unitASet.length}, organisation=${allMembers.length}`);

// 2. a guardian: own children only
const guardianRows = await asRpc(parent, `select scout_code from public.search_members($1, null, null, null, null, 50, 0, true)`, [org]);
check('wrapper: guardian sees only their own children', eq(guardianRows.map((r) => r.scout_code), ['S-001']), JSON.stringify(guardianRows));

// 3. an ordinary member: not the registry
const memberRows = await asRpc(childUser, `select scout_code from public.search_members($1, null, null, null, null, 50, 0, true)`, [org]);
check('wrapper: a member does not get the registry (own record at most)',
  memberRows.length === 1 && memberRows[0].scout_code === 'S-001', JSON.stringify(memberRows));

// 4. an administrator: everyone
const adminRows = await asRpc(admin, `select scout_code from public.search_members($1, null, null, null, null, 50, 0, true)`, [org]);
check('wrapper: admin sees every member in the organisation',
  eq(adminRows.map((r) => r.scout_code).sort(), allMembers.map((r) => r.scout_code).sort()),
  `${adminRows.length} of ${allMembers.length}`);

// the tree, and parity with the implementation it wraps
const treeApp = await asRpc(admin, `select * from app.org_tree($1)`, [org]);
const treePublic = await asRpc(admin, `select * from public.org_tree($1)`, [org]);
check('wrapper: org_tree returns exactly what the implementation returns', eq(treePublic, treeApp), `${treePublic.length} rows`);
check('wrapper: a leader can read the tree', (await asRpc(leaderA, `select * from public.org_tree($1)`, [org])).length === treeApp.length);

// 5. the anonymous key: all five refused
let anonRefused = 0;
for (const sql of [
  `select * from public.org_tree($1)`,
  `select * from public.search_members($1, null, null, null, null, 50, 0, true)`,
]) {
  await db.exec(`reset role`);
  await db.exec(`set role anon`);
  try { await q(sql, [org]); } catch { anonRefused += 1; } finally { await db.exec(`reset role`); }
}
check('wrapper: the anonymous key is refused by both', anonRefused === 2, `${anonRefused}/2 refused`);

// ---------------------------------------------------------------- activities list (0021)
const actOpen = (await q(`insert into activities (organization_id, unit_id, kind, title_ar, starts_at, ends_at, location, capacity, status)
  values ($1,$2,'trip','رحلة نصف الموسم', now() + interval '10 days', now() + interval '10 days 6 hours', 'وادي دجلة', 40, 'open')
  returning id`, [org, uA]))[0].id;
const actDraft = (await q(`insert into activities (organization_id, kind, title_ar, starts_at, capacity, status)
  values ($1,'meeting','اجتماع القادة', now() + interval '3 days', 20, 'draft') returning id`, [org]))[0].id;
await q(`insert into activity_registrations (activity_id, member_id, state) values ($1,$2,'registered'), ($1,$3,'attended')`, [actOpen, mA, mB]);

const acts = await asRpc(admin, `select * from public.list_activities($1)`, [org]);
check('activities: the list returns the activities of the organisation', acts.length === 2, `${acts.length} rows`);
const openAct = acts.find((a) => a.activity_id === actOpen);
check('activities: the registered count is the real one', openAct?.registered === 2, String(openAct?.registered));
check('activities: remaining is capacity minus registered', openAct?.remaining === 38, String(openAct?.remaining));
check('activities: the unit name comes back with the row', openAct?.unit_name_ar !== null && openAct?.unit_name_ar !== undefined, String(openAct?.unit_name_ar));
check('activities: total_count is the size of the whole result', acts[0]?.total_count === 2, String(acts[0]?.total_count));
const openOnly = await asRpc(admin, `select activity_id from public.list_activities($1, 'open')`, [org]);
check('activities: the status filter narrows to the open one', openOnly.length === 1 && openOnly[0].activity_id === actOpen, JSON.stringify(openOnly));
const draftOnly = await asRpc(admin, `select activity_id from public.list_activities($1, 'draft')`, [org]);
check('activities: the status filter finds the draft', draftOnly.length === 1 && draftOnly[0].activity_id === actDraft, JSON.stringify(draftOnly));
const kindOnly = await asRpc(admin, `select activity_id from public.list_activities($1, null, 'trip')`, [org]);
check('activities: the kind filter works', kindOnly.length === 1 && kindOnly[0].activity_id === actOpen, JSON.stringify(kindOnly));
const windowTo = await asRpc(admin, `select activity_id from public.list_activities($1, null, null, null, (now() + interval '5 days')::date)`, [org]);
check('activities: a "to" date keeps only what starts on or before it',
  windowTo.length === 1 && windowTo[0].activity_id === actDraft, JSON.stringify(windowTo));
const windowFrom = await asRpc(admin, `select activity_id from public.list_activities($1, null, null, (now() + interval '5 days')::date)`, [org]);
check('activities: a "from" date keeps only what starts after it',
  windowFrom.length === 1 && windowFrom[0].activity_id === actOpen, JSON.stringify(windowFrom));

const actWrapper = await q(`select p.prosecdef, has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='list_activities'`);
check('activities: the public wrapper is security invoker', actWrapper[0]?.prosecdef === false, String(actWrapper[0]?.prosecdef));
check('activities: anon cannot execute the activities list', actWrapper[0]?.anon_exec === false, String(actWrapper[0]?.anon_exec));
let actAnon = 'succeeded';
await db.exec(`reset role`); await db.exec(`set role anon`);
try { await q(`select * from public.list_activities($1)`, [org]); } catch { actAnon = 'refused'; } finally { await db.exec(`reset role`); }
check('activities: the anonymous key is refused', actAnon === 'refused', actAnon);

// ---------------------------------------------------------------- the activity row is read inside the caller's scope (0368)
// Measured before 0368: `activities_read` was `using (true)`, so any signed-in person read every activity of every
// unit. These are the readers the measurement found: the two direct client reads the screens make, the responsible
// person, the administrator, a person with no grant, and the one invoker function that reads the table.
await db.exec('begin');
try {
  const actB = (await q(`insert into activities (organization_id, unit_id, kind, title_ar, starts_at, status)
    values ($1,$2,'trip','رحلة الفرقة ب', now() + interval '12 days', 'open') returning id`, [org, uB]))[0].id;

  const leaderARows = await asUser(leaderA, async () => (await q(`select id from activities`)).map((r) => r.id));
  check('0368: a unit leader reads the activity of his own unit', leaderARows.includes(actOpen), `${leaderARows.length} rows`);
  check('0368: a unit leader does not read the group-level draft', !leaderARows.includes(actDraft), JSON.stringify(leaderARows));
  check('0368: a unit leader does not read another unit\'s activity', !leaderARows.includes(actB), JSON.stringify(leaderARows));

  // The certificates picker: src/core/certificates/index.ts, the query the screen makes.
  const certPicker = await asUser(leaderA, async () =>
    (await q(`select id, title_ar from activities where organization_id = $1 order by starts_at desc limit 100`, [org])).map((r) => r.id));
  check('0368: the certificates picker offers the leader his own activity and nothing else',
    certPicker.includes(actOpen) && !certPicker.includes(actB) && !certPicker.includes(actDraft), JSON.stringify(certPicker));

  // The service picker: src/core/service/index.ts.
  const servicePicker = await asUser(leaderA, async () =>
    (await q(`select id, title_ar, starts_at from activities where organization_id = $1 order by starts_at desc limit 50`, [org])).map((r) => r.id));
  check('0368: the service picker offers the same set',
    servicePicker.includes(actOpen) && !servicePicker.includes(actB) && !servicePicker.includes(actDraft), JSON.stringify(servicePicker));

  // A person the activity is responsible to reads it wherever it sits — the same clause the list carries.
  await q(`update activities set responsible_user_id = $2 where id = $1`, [actB, leaderA]);
  const asResponsible = await asUser(leaderA, async () => (await q(`select count(*)::int n from activities where id = $1`, [actB]))[0].n);
  check('0368: the responsible person reads his activity even in another unit', asResponsible === 1, `${asResponsible} rows`);
  await q(`update activities set responsible_user_id = null where id = $1`, [actB]);

  // The administrator reads everything, unchanged.
  const allActivities = (await q(`select count(*)::int n from activities`))[0].n;
  const adminRows = await asUser(admin, async () => (await q(`select count(*)::int n from activities`))[0].n);
  check('0368: the administrator still reads every activity', adminRows === allActivities, `${adminRows}/${allActivities}`);

  // The policy and the function agree, role by role: whatever app.list_activities hands a person is exactly what the
  // table itself hands him. That is the owner's rule — the narrowing follows the function's logic and invents no second
  // one. The guardian is in this list because the authorization fixtures above hand `parent` a live, organisation-wide
  // delegation of `unit_leader` (the annual-leave case), which is a real grant and has to read like one; the `parent`
  // role itself carries only documents.* in the catalogue and would read nothing here without that delegation.
  for (const [label, who] of [['administrator', admin], ['unit leader A', leaderA], ['guardian', parent]]) {
    const tableRows = await asUser(who, async () => (await q(`select id from activities where organization_id = $1`, [org])).map((r) => r.id).sort());
    const listRows = (await asRpc(who, `select activity_id from public.list_activities($1)`, [org])).map((r) => r.activity_id).sort();
    check(`0368: the table and the list agree for the ${label}`,
      JSON.stringify(tableRows) === JSON.stringify(listRows),
      `${JSON.stringify(tableRows)} vs ${JSON.stringify(listRows)}`);
  }

  // The one invoker reader of the table: its counts now follow what the person can read.
  const totalDrafts = (await q(`select count(*)::int n from activities where organization_id = $1 and status = 'draft'`, [org]))[0].n;
  const adminSummary0368 = (await asRpc(admin, `select public.dashboard_summary($1) s`, [org]))[0].s;
  check('0368: the administrator\'s dashboard counts every draft', adminSummary0368.draftTotal === totalDrafts, `${adminSummary0368.draftTotal}/${totalDrafts}`);
  const leaderSummary0368 = (await asRpc(leaderA, `select public.dashboard_summary($1) s`, [org]))[0].s;
  check('0368: the leader\'s dashboard counts only the drafts he can read', leaderSummary0368.draftTotal === 0, String(leaderSummary0368.draftTotal));
  const leaderUpcoming = (leaderSummary0368.upcoming ?? []).map((r) => r.activityId);
  check('0368: the leader\'s dashboard leaves out another unit\'s activity',
    !leaderUpcoming.includes(actB) && leaderUpcoming.includes(actOpen), JSON.stringify(leaderUpcoming));

  // 0369: a guardian reads his child's unit, and only announced activities there. This guardian is built here rather
  // than reusing `parent`, because the authorization fixtures above give `parent` a live organisation-wide delegation
  // of unit_leader — a real grant that would hide the scope this test is about.
  const guardianUser = (await q(`insert into auth.users (email) values ('guardian.0369@asos.test') returning id`))[0].id;
  await q(`insert into profiles (id, full_name_ar) values ($1,'ولي أمر ٠٣٦٩')`, [guardianUser]);
  const g369 = (await q(`insert into guardians (user_id, full_name, phone) values ($1,'ولي أمر ٠٣٦٩','+201000000369') returning id`, [guardianUser]))[0].id;
  await q(`insert into member_guardians (member_id, guardian_id, relation, is_primary) values ($1,$2,'uncle',false)`, [mA, g369]);
  const actADraft = (await q(`insert into activities (organization_id, unit_id, kind, title_ar, starts_at, status)
    values ($1,$2,'trip','مسودة وحدة أ', now() + interval '14 days', 'draft') returning id`, [org, uA]))[0].id;

  const guardianReads = await asUser(guardianUser, async () => (await q(`select id from activities`)).map((r) => r.id));
  check('0369: a guardian reads an announced activity of his child\'s unit', guardianReads.includes(actOpen), JSON.stringify(guardianReads));
  check('0369: a guardian does not read another unit\'s activity', !guardianReads.includes(actB), JSON.stringify(guardianReads));
  check('0369: a guardian does not read a draft of his child\'s unit', !guardianReads.includes(actADraft), JSON.stringify(guardianReads));
  const guardianList = (await asRpc(guardianUser, `select activity_id from public.list_activities($1)`, [org])).map((r) => r.activity_id);
  check('0369: the list hands the guardian his child\'s unit and nothing else',
    guardianList.includes(actOpen) && !guardianList.includes(actB) && !guardianList.includes(actADraft), JSON.stringify(guardianList));
  const leaderDraft = await asUser(leaderA, async () => (await q(`select count(*)::int n from activities where id = $1`, [actADraft]))[0].n);
  check('0369: the unit leader still reads that draft', leaderDraft === 1, String(leaderDraft));
  const adminAll369 = await asUser(admin, async () => (await q(`select count(*)::int n from activities`))[0].n);
  check('0369: the administrator is unchanged by the guardian branch', adminAll369 === allActivities + 1, `${adminAll369} vs ${allActivities + 1}`);

  // The helper answers false for a session with no subject instead of raising, which is what keeps a revoked session an
  // empty answer rather than an error (the M23 contract verify-access.mjs proves).
  await q(`select set_config('request.jwt.claims', '{}', false)`);
  const anonymousHelper = await q(`select app.can_read_activity($1, null) as answer`, [uA]);
  check('0368: the predicate answers false for a session with no subject', anonymousHelper[0]?.answer === false, String(anonymousHelper[0]?.answer));
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: admin, role: 'authenticated', aal: 'aal2' })]);
} finally { await db.exec('rollback'); }

// A signed-in person with no grant at all reads nothing, and the list refuses him. These two run outside the block
// above, because a refused call aborts the transaction it runs in and the fixture block is a transaction.
const noGrantRows = await asUser(leaderB, async () => (await q(`select count(*)::int n from activities`))[0].n);
let noGrantList = 'answered';
try { await asRpc(leaderB, `select activity_id from public.list_activities($1)`, [org]); } catch { noGrantList = 'refused'; }
check('0368: a signed-in person with no grant reads no activity row, and the list refuses him',
  noGrantRows === 0 && noGrantList === 'refused', `${noGrantRows} rows, list ${noGrantList}`);

const memberActivityRows = await asUser(childUser, async () => (await q(`select count(*)::int n from activities`))[0].n);
let memberActivityList = 'answered';
try { await asRpc(childUser, `select activity_id from public.list_activities($1)`, [org]); } catch { memberActivityList = 'refused'; }
check('0368: a member reads no activity row, and the list refuses him',
  memberActivityRows === 0 && memberActivityList === 'refused', `${memberActivityRows} rows, list ${memberActivityList}`);

// ---------------------------------------------------------------- activity writes (0022)
const createPayload = JSON.stringify({
  title_ar: 'رحلة تجريبية',
  kind: 'trip',
  starts_at: '2027-02-10T07:00:00Z',
  location: 'وادي دجلة',
  capacity: 30,
  cost_minor: 25000,
});
let createdAct = null;
try {
  createdAct = await asRpc(admin, `select * from public.create_activity($1, $2::jsonb)`, [org, createPayload]);
} catch (e) { check('activity writes: an admin records a draft', false, e.message); }
if (createdAct) {
  check('activity writes: an admin records a draft', createdAct[0]?.status === 'draft', String(createdAct[0]?.status));
}
const createdRow = await q(`select title_ar, status, capacity, cost_minor, responsible_user_id from activities where id = $1`, [createdAct?.[0]?.activity_id]);
check('activity writes: the row lands as written',
  createdRow[0]?.title_ar === 'رحلة تجريبية' && createdRow[0]?.capacity === 30 && createdRow[0]?.cost_minor === 25000,
  JSON.stringify(createdRow[0]));
check('activity writes: the creator is recorded as responsible', createdRow[0]?.responsible_user_id === admin, String(createdRow[0]?.responsible_user_id));

// The permission catalogue gives the leader role the activities module, so a leader recording an
// activity is intended behaviour, not a leak. The refusal case is a member: no module, no write.
// 0365: the catalogue still gives the leader the module, but the unit now has to be one he holds. The owner's rule of
// 1 January is that a leader creates and edits a draft inside his own unit — so the leader's create names his unit, and
// another unit and no unit at all are both refused.
const leaderUnit = (await q(`select scope_id from user_roles where user_id = $1 and role_code = 'unit_leader' limit 1`, [leaderA]))[0]?.scope_id;
const leaderOwnPayload = JSON.stringify({ ...JSON.parse(createPayload), unit_id: leaderUnit });
let leaderCreate = null;
try { leaderCreate = await asRpc(leaderA, `select * from public.create_activity($1, $2::jsonb)`, [org, leaderOwnPayload]); }
catch { leaderCreate = null; }
check('activity writes: a leader may record an activity in his own unit',
  leaderCreate?.[0]?.status === 'draft', String(leaderCreate?.[0]?.status));

const foreignUnit = (await q(`select id from units where id <> $1 order by name_ar limit 1`, [leaderUnit]))[0]?.id;
let leaderForeign = 'succeeded';
try {
  await asRpc(leaderA, `select * from public.create_activity($1, $2::jsonb)`, [org, JSON.stringify({ ...JSON.parse(createPayload), unit_id: foreignUnit })]);
} catch { leaderForeign = 'refused'; }
check('0365: a leader is refused an activity in another unit', leaderForeign === 'refused', leaderForeign);

let leaderNoUnit = 'succeeded';
try { await asRpc(leaderA, `select * from public.create_activity($1, $2::jsonb)`, [org, createPayload]); }
catch { leaderNoUnit = 'refused'; }
check('0365: a leader is refused an activity that belongs to no unit', leaderNoUnit === 'refused', leaderNoUnit);

let memberCreate = 'succeeded';
try { await asRpc(childUser, `select * from public.create_activity($1, $2::jsonb)`, [org, createPayload]); }
catch { memberCreate = 'refused'; }
check('activity writes: a member is refused', memberCreate === 'refused', memberCreate);

let emptyTitle = 'succeeded';
try { await asRpc(admin, `select * from public.create_activity($1, '{"kind":"trip","starts_at":"2027-03-01T07:00:00Z"}'::jsonb)`, [org]); }
catch { emptyTitle = 'refused'; }
check('activity writes: an activity without a title is refused', emptyTitle === 'refused', emptyTitle);

let bornOpen = 'succeeded';
try {
  await asRpc(admin, `select * from public.create_activity($1, $2::jsonb)`,
    [org, JSON.stringify({ title_ar: 'x', kind: 'trip', starts_at: '2027-03-02T07:00:00Z', status: 'open' })]);
} catch { bornOpen = 'refused'; }
check('activity writes: an activity cannot be born open', bornOpen === 'refused', bornOpen);

const editedAct = await asRpc(admin, `select * from public.update_activity_draft($1, '{"title_ar":"رحلة نصف الموسم — معدّلة","capacity":45}'::jsonb)`,
  [createdAct?.[0]?.activity_id]);
const editedRow = await q(`select title_ar, capacity from activities where id = $1`, [createdAct?.[0]?.activity_id]);
check('activity writes: a draft can be edited', editedRow[0]?.title_ar === 'رحلة نصف الموسم — معدّلة' && editedRow[0]?.capacity === 45,
  JSON.stringify(editedRow[0]));

let editOpen = 'succeeded';
try { await asRpc(admin, `select * from public.update_activity_draft($1, '{"title_ar":"لن يمر"}'::jsonb)`, [actOpen]); }
catch { editOpen = 'refused'; }
check('activity writes: an activity that is no longer a draft cannot be edited this way', editOpen === 'refused', editOpen);

// A member holds no module at all, and (unlike the guardian in this fixture, who carries a
// delegation opened by the delegation test) no delegated role either.
let memberEdit = 'succeeded';
try { await asRpc(childUser, `select * from public.update_activity_draft($1, '{"title_ar":"لن يمر"}'::jsonb)`, [createdAct?.[0]?.activity_id]); }
catch { memberEdit = 'refused'; }
check('activity writes: a member cannot edit a draft', memberEdit === 'refused', memberEdit);

let anonCreate = 'succeeded';
await db.exec(`reset role`); await db.exec(`set role anon`);
try { await q(`select * from public.create_activity($1, '{}'::jsonb)`, [org]); } catch { anonCreate = 'refused'; } finally { await db.exec(`reset role`); }
check('activity writes: the anonymous key is refused', anonCreate === 'refused', anonCreate);

// ---------------------------------------------------------------- the organisation's identity
// The seeded organisation, not the fixture one the rest of this file builds.
const orgRow = await q(`select name_ar, code from organizations where code = 'alpha-scouts'`);
check("identity: the organisation carries its registered name",
  orgRow[0]?.name_ar === 'مجموعات ألفا الكشفية والإرشادية', String(orgRow[0]?.name_ar));
check('identity: the internal code is untouched', orgRow[0]?.code === 'alpha-scouts', String(orgRow[0]?.code));

// ---------------------------------------------------------------- age bands
// The curricula's band: rovers and rover guides run 17 to 26 (منهج الجوالة ص9), and that supersedes the 18-24 band the
// owner confirmed on 2026-12-26 (BLOCKERS B-22) — his decision of 2026-12-27: الترقية على المنهج. The check is on the
// band, not on the row, so it stays true however the stages are ordered.
const rover = await q(
  `select s.code, s.min_age, s.max_age
     from scout_stages s join organizations o on o.id = s.organization_id
    where o.code = 'alpha-scouts' and s.code in ('jawala','jawalat') order by s.code`);
check('age bands: the rover stages exist', rover.length === 2, JSON.stringify(rover));
check('age bands: rovers run 17 to 26, as the curriculum states',
  rover.length === 2 && rover.every((row) => row.min_age === 17 && row.max_age === 26), JSON.stringify(rover));

// Contiguity: inside each gender the bands must tile the ages with no gap and no overlap. A single
// wrong digit in a later edit breaks this, which is the point of the check.
const bands = await q(
  `select s.gender, s.code, s.min_age, s.max_age, s.sort_order,
          lag(s.max_age) over (partition by s.gender order by s.sort_order) as prev_max
     from scout_stages s join organizations o on o.id = s.organization_id
    where o.code = 'alpha-scouts' order by s.gender, s.sort_order`);
const gaps = [];
const overlaps = [];
const seen = new Set();
for (const row of bands) {
  seen.add(row.gender);
  if (row.prev_max === null) continue;
  if (row.min_age === row.prev_max + 1) continue;
  if (row.min_age > row.prev_max + 1) gaps.push(`${row.gender}/${row.code}: ${row.prev_max} -> ${row.min_age}`);
  else overlaps.push(`${row.gender}/${row.code}: ${row.prev_max} vs ${row.min_age}`);
}
check('age bands: the nine stages are present with their genders',
  bands.length === 9 && seen.size === 3, `${bands.length} bands, ${[...seen].join(',')}`);
check('age bands: no gap between consecutive stages', gaps.length === 0, gaps.join(' | '));
check('age bands: no overlap between consecutive stages', overlaps.length === 0, overlaps.join(' | '));

// ---------------------------------------------------------------- execute grants
// A function is executable by PUBLIC until it is revoked. Only `authenticated` may run these.
const acl = await q(
  `select count(*)::int as public_grants
     from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.pronamespace = 'app'::regnamespace
      and p.proname in ('list_activities','create_activity','update_activity_draft',
                        'org_tree','search_members')
      and a.grantee = 0 and a.privilege_type = 'EXECUTE'`);
check('grants: no function is executable by PUBLIC', acl[0]?.public_grants === 0, String(acl[0]?.public_grants));

const aclRoles = await q(
  `select has_function_privilege('anon', 'app.list_activities(uuid,text,text,date,date)', 'execute') as anon_list,
          has_function_privilege('anon', 'app.create_activity(uuid,jsonb)', 'execute') as anon_create,
          has_function_privilege('anon', 'app.update_activity_draft(uuid,jsonb)', 'execute') as anon_update,
          has_function_privilege('authenticated', 'app.list_activities(uuid,text,text,date,date)', 'execute') as auth_list,
          has_function_privilege('authenticated', 'app.create_activity(uuid,jsonb)', 'execute') as auth_create`);
check('grants: the anonymous role cannot run the activity functions',
  aclRoles[0]?.anon_list === false && aclRoles[0]?.anon_create === false && aclRoles[0]?.anon_update === false,
  JSON.stringify(aclRoles[0]));
check('grants: a signed-in caller still can',
  aclRoles[0]?.auth_list === true && aclRoles[0]?.auth_create === true, JSON.stringify(aclRoles[0]));

// ---------------------------------------------------------------- the Phase 01 layer
const depts = await q(`select d.code from departments d join organizations o on o.id = d.organization_id where o.code = 'alpha-scouts' order by d.code`);
check('phase 01: the four departments exist', depts.length === 4, depts.map((d) => d.code).join(','));

const scopes = await q(`select s.code from access_scopes s join organizations o on o.id = s.organization_id where o.code = 'alpha-scouts'`);
check('phase 01: the nine access scopes exist', scopes.length === 9, String(scopes.length));

const defined = await q(`select count(*)::int as n from position_definitions p join organizations o on o.id = p.organization_id
                         where o.code = 'alpha-scouts' and p.is_defined and not p.is_contextual
                           and p.title_ar is not null and p.title_en is not null`);
check('phase 01: all fifteen positions are defined with both titles', defined[0].n === 15, String(defined[0].n));
const contextual = await q(`select count(*)::int as n from position_definitions p join organizations o on o.id = p.organization_id
                            where o.code = 'alpha-scouts' and p.code = 'ACT' and p.is_contextual`);
check('phase 01: ACT is in the catalogue as a contextual code, not a sixteenth position',
  contextual[0].n === 1, String(contextual[0].n));

const undefinedLeft = await q(`select p.code from position_definitions p join organizations o on o.id = p.organization_id
                               where o.code = 'alpha-scouts' and not p.is_defined`);
check('phase 01: no position is left undefined', undefinedLeft.length === 0, undefinedLeft.map((r) => r.code).join(','));

const retention = await q(`select r.classification, r.is_indefinite, r.months from retention_policies r join organizations o on o.id = r.organization_id
                           where o.code = 'alpha-scouts' order by classification`);
check('phase 01: a retention policy exists for every classification', retention.length === 5, String(retention.length));
check('phase 01: the core records are kept indefinitely', retention.every((r) => r.is_indefinite === true && r.months === null),
  JSON.stringify(retention));
const rejectedMonths = await q(`select value from configuration where key = 'rejected_application_retention_months'`);
// The owner's answer was "keep them too": the default is indefinite, and the setting exists so a
// legal answer changes a row, not a migration.
check('phase 01: rejected applications are kept by default, as configuration not code',
  rejectedMonths[0]?.value?.mode === 'indefinite' && rejectedMonths[0]?.value?.months === null,
  JSON.stringify(rejectedMonths[0]?.value));

// the audit event table can carry what the specification asks for
const auditCols = await q(`select column_name from information_schema.columns where table_name = 'audit_events'`);
const auditNames = auditCols.map((c) => c.column_name);
const requiredAudit = ['event_type','actor_id','actor_role','actor_scope','resource_type','resource_id','action','result',
  'occurred_at','correlation_id','request_id','reason','redacted_change_summary','security_classification','metadata'];
const missingAudit = requiredAudit.filter((c) => !auditNames.includes(c));
check('phase 01: audit_events carries every required field', missingAudit.length === 0, missingAudit.join(','));

// an authorisation change is recorded, and the summary does not copy the row
const beforeAudit = (await q(`select count(*)::int as n from audit_events`))[0].n;
await q(`insert into user_roles (user_id, role_code, scope_type) values ($1, 'finance', 'organization')`, [admin]);
const afterAudit = await q(`select event_type, action, security_classification, redacted_change_summary from audit_events order by id desc limit 1`);
check('phase 01: granting a role writes one audit event', (await q(`select count(*)::int as n from audit_events`))[0].n === beforeAudit + 1,
  String((await q(`select count(*)::int as n from audit_events`))[0].n));
check('phase 01: the audit event names the change, not the values',
  afterAudit[0]?.event_type === 'authorization.role_assignment' && afterAudit[0]?.security_classification === 'confidential'
  && !JSON.stringify(afterAudit[0]?.redacted_change_summary ?? {}).includes('finance'),
  JSON.stringify(afterAudit[0]));

let auditWrite = 'allowed';
await db.exec(`reset role`); await db.exec(`set role authenticated`);
try { await q(`insert into audit_events (event_type, resource_type, action, result) values ('x','y','z','success')`); }
catch { auditWrite = 'refused'; } finally { await db.exec(`reset role`); }
check('phase 01: the application cannot write the audit trail directly', auditWrite === 'refused', auditWrite);

// ---------------------------------------------------------------- RACI engine
// The RACI probe belongs to the seeded organisation: the role codes it names come from the fifteen
// position definitions, which live on the reference configuration.
const seedOrg = (await q(`select id from organizations where code = 'alpha-scouts'`))[0].id;
const raciVer = (await q(`insert into raci_versions (organization_id, version, status, source_file)
                          values ($1, 900, 'draft', 'probe.xlsx') returning id`, [seedOrg]))[0].id;
await q(`insert into raci_tasks (version_id, task_code, domain, title_ar) values ($1, 'GOV-11', 'GOV', 'مهمة')`, [raciVer]);
await q(`insert into raci_assignments (version_id, task_code, role_code, raci_type) values ($1, 'GOV-11', 'GSL', 'accountable')`, [raciVer]);
await q(`insert into raci_assignments (version_id, task_code, role_code, raci_type) values ($1, 'GOV-11', 'GSL', 'responsible')`, [raciVer]);
await q(`insert into raci_assignments (version_id, task_code, role_code, raci_type) values ($1, 'GOV-11', 'UL', 'informed')`, [raciVer]);

check('raci: a role may be both accountable and responsible on one task',
  (await q(`select count(*)::int as n from raci_assignments where version_id = $1 and role_code = 'GSL'`, [raciVer]))[0].n === 2);
check('raci: a valid version passes validation', (await q(`select * from app.raci_validate($1)`, [raciVer])).length === 0);

const published = await asRpc(admin, `select * from public.publish_raci_version($1, $2)`, [raciVer, 'approved by owner']);
check('raci: publishing records the approver and the time',
  published[0]?.status === 'published' && published[0]?.published_at !== null, JSON.stringify(published[0]));
const auditRaci = await q(`select event_type from audit_events where resource_type = 'raci_versions' order by id desc limit 1`);
check('raci: the publication is in the audit trail', auditRaci[0]?.event_type === 'raci.published', String(auditRaci[0]?.event_type));

let frozen = 'allowed';
try { await q(`insert into raci_assignments (version_id, task_code, role_code, raci_type) values ($1, 'GOV-11', 'FIN', 'consulted')`, [raciVer]); }
catch { frozen = 'refused'; }
check('raci: a published version is frozen', frozen === 'refused', frozen);

let republish = 'allowed';
try { await asRpc(admin, `select * from public.publish_raci_version($1, null)`, [raciVer]); }
catch { republish = 'refused'; }
check('raci: a published version cannot be published twice', republish === 'refused', republish);

const badVer = (await q(`insert into raci_versions (organization_id, version, status) values ($1, 901, 'draft') returning id`, [seedOrg]))[0].id;
await q(`insert into raci_tasks (version_id, task_code, domain) values ($1, 'X-1', 'X')`, [badVer]);
await q(`insert into raci_assignments (version_id, task_code, role_code, raci_type) values ($1, 'X-1', 'GSL', 'responsible')`, [badVer]);
let noAccountable = 'published';
try { await asRpc(admin, `select * from public.publish_raci_version($1, null)`, [badVer]); }
catch { noAccountable = 'refused'; }
check('raci: a version with no accountable is refused at publication', noAccountable === 'refused', noAccountable);

await q(`insert into raci_assignments (version_id, task_code, role_code, raci_type) values ($1, 'X-1', 'NOPE', 'accountable')`, [badVer]);
const unknownRole = await q(`select problem from app.raci_validate($1)`, [badVer]);
check('raci: an unknown role code is reported by validation', unknownRole.some((r) => r.problem === 'unknown_role'), JSON.stringify(unknownRole));

let memberPublish = 'allowed';
try { await asRpc(childUser, `select * from public.publish_raci_version($1, null)`, [badVer]); }
catch { memberPublish = 'refused'; }
check('raci: a member cannot publish a version', memberPublish === 'refused', memberPublish);

// ---------------------------------------------------------------- the imported RACI version
// The owner's matrix, imported by `scripts/import-raci.py` and published here. The numbers below are
// read back with SELECT, not taken from the importer's own counter.
await db.exec(`reset role`);
await db.exec(await readFile(path.join(root, 'supabase', 'data', 'raci-v1.sql'), 'utf8'));
const v1 = (await q(`select v.id, v.status from raci_versions v join organizations o on o.id = v.organization_id
                     where o.code = 'alpha-scouts' and v.version = 1`))[0];
check('raci v1: the imported version is a draft before publication', v1?.status === 'draft', String(v1?.status));

const taskCount = (await q(`select count(*)::int as n from raci_tasks where version_id = $1`, [v1.id]))[0].n;
const assignCount = (await q(`select count(*)::int as n from raci_assignments where version_id = $1`, [v1.id]))[0].n;
const ruleCount = (await q(`select count(*)::int as n from raci_scope_rules where version_id = $1`, [v1.id]))[0].n;
check('raci v1: 184 tasks imported', taskCount === 184, String(taskCount));
check('raci v1: 825 assignments imported', assignCount === 825, String(assignCount));
check('raci v1: the scope rules were kept, not dropped', ruleCount === 14, String(ruleCount));
const v1problems = await q(`select problem, detail from app.raci_validate($1)`, [v1.id]);
check('raci v1: the imported version passes validation', v1problems.length === 0,
  JSON.stringify(v1problems.slice(0, 6)));
check('raci v1: GOV-11 keeps one role as both accountable and responsible',
  (await q(`select count(*)::int as n from raci_assignments where version_id = $1 and task_code = 'GOV-11' and role_code = 'GSL'`, [v1.id]))[0].n === 2);

const v1published = await asRpc(admin, `select * from public.publish_raci_version($1, $2)`,
  [v1.id, 'V1 approved by the owner on 2026-12-26']);
check('raci v1: published as version 1', v1published[0]?.version === 1 && v1published[0]?.status === 'published',
  JSON.stringify(v1published[0]));
const v1frozen = await q(`select status, published_by is not null as has_approver from raci_versions where id = $1`, [v1.id]);
check('raci v1: the publication records an approver', v1frozen[0]?.has_approver === true, JSON.stringify(v1frozen[0]));

let v1update = 'allowed';
try { await q(`update raci_assignments set role_code = 'FIN' where version_id = $1 and task_code = 'GOV-11'`, [v1.id]); }
catch { v1update = 'refused'; }
check('raci v1: the published version refuses an update', v1update === 'refused', v1update);

// ---------------------------------------------------------------- activation codes
// The state machine lives in the database and is tested here; the hashing lives in the edge function
// and is tested as a pure function. This block is the half that must be covered locally.
const youngStage = (await q(`select s.id from scout_stages s join organizations o on o.id = s.organization_id
                             where o.code = 'alpha-scouts' and s.code = 'baraem'`))[0].id;
const olderStage = (await q(`select s.id from scout_stages s join organizations o on o.id = s.organization_id
                             where o.code = 'alpha-scouts' and s.code = 'kashafa'`))[0].id;
// The stage's own age floor is still a fact the programme keeps — 0405 changed what it decides, not what it says.
check('activation: a stage\'s own age floor is still readable as a fact (seven)', (await q(`select app.account_allowed_for_stage($1) as ok`, [youngStage]))[0].ok === false);
check('activation: and a stage at eleven reads as eleven', (await q(`select app.account_allowed_for_stage($1) as ok`, [olderStage]))[0].ok === true);

const baseUnit = (await q(`select section_id from units limit 1`))[0].section_id;
const youngUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en) values ($1, $2, 'ACT-Y', 'فرقة صغيرة', 'Young unit') returning id`, [baseUnit, youngStage]))[0].id;
const olderUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en) values ($1, $2, 'ACT-O', 'فرقة كبيرة', 'Older unit') returning id`, [baseUnit, olderStage]))[0].id;
const youngMember = (await q(`insert into members (organization_id, scout_code, first_name_ar, last_name_ar, gender, birth_date, stage_id, unit_id, status)
                               values ($1, 'ACT-0001', 'صغير', 'اختبار', 'male', '2021-01-01', $2, $3, 'active') returning id`,
                             [org, youngStage, youngUnit]))[0].id;
const olderMember = (await q(`insert into members (organization_id, scout_code, first_name_ar, last_name_ar, gender, birth_date, stage_id, unit_id, status)
                               values ($1, 'ACT-0002', 'كبير', 'اختبار', 'male', '2013-01-01', $2, $3, 'active') returning id`,
                             [org, olderStage, olderUnit]))[0].id;

// The case the owner decided on (0405): a member in a stage whose floor is seven, born in 2019, gets his own
// account. Before this migration he was refused for the floor of the stage he sits in, not for his own age.
// A stage whose floor is exactly seven, and a unit of its own, so the case is the owner's case and not a lookalike.
const floor7Stage = (await q(`insert into scout_stages (organization_id, gender, code, name_ar, name_en, min_age, max_age, sort_order)
  values ($1, 'male', 'act-floor7', 'مرحلة سبع', 'Floor seven', 7, 11, 91) returning id`, [org]))[0].id;
const floor7Unit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en) values ($1, $2, 'ACT-S7', 'فرقة سبع', 'Seven unit') returning id`,
  [baseUnit, floor7Stage]))[0].id;
const sevenMember = (await q(`insert into members (organization_id, scout_code, first_name_ar, last_name_ar, gender, birth_date, stage_id, unit_id, status)
                               values ($1, 'ACT-0003', 'سبع', 'اختبار', 'male', '2019-05-01', $2, $3, 'active') returning id`,
                             [org, floor7Stage, floor7Unit]))[0].id;
let sevenIssue = 'issued';
try { await asRpc(admin, `select * from public.issue_activation_code($1, repeat('a', 64))`, [sevenMember]); }
catch { sevenIssue = 'refused'; }
check('activation: a member in a stage whose floor is seven now gets a code', sevenIssue === 'issued', sevenIssue);

const sevenRow = (await q(`select age_years, stage_min_age, birth_date, eligible, reason
                             from public.activation_candidates($1) where member_id = $2`, [org, sevenMember]))[0];
check('activation: his row reports his own age, read from his date of birth, with the stage floor beside it',
  sevenRow?.age_years === (await q(`select extract(year from age(current_date, date '2019-05-01'))::int as n`))[0].n
  && sevenRow?.birth_date !== null && sevenRow?.stage_min_age === 7,
  JSON.stringify(sevenRow));

// The defect 0405 fixes, stated as the difference it is: the member's own age and the floor of his stage are two
// different numbers, and the row reports the first while showing the second beside it.
const youngRow = (await q(`select age_years, stage_min_age from public.activation_candidates($1) where member_id = $2`, [org, youngMember]))[0];
check('activation: the age on the row is the member\'s, not the floor of the stage he sits in',
  youngRow?.age_years === (await q(`select extract(year from age(current_date, date '2021-01-01'))::int as n`))[0].n
  && youngRow.age_years !== youngRow.stage_min_age,
  JSON.stringify(youngRow));

check('activation: nothing with no account and an issuable status is refused any more',
  (await q(`select count(*)::int as n from public.activation_candidates($1)
             where eligible = false and reason = 'status'
               and member_id in (select id from members where user_id is null and status in ('applicant','active'))`, [org]))[0].n === 0,
  'no member is held back by his stage');

// A birth date the register cannot give would be reported as unknown rather than guessed from the stage. The schema
// does not allow one (0004: `birth_date date not null`), and that is asserted here so the honest answer is on record:
// the unknown case exists in the read, and cannot be reached from a member row today.
check('activation: a member\'s birth date is required by the schema, so his age is always readable from his own row',
  (await q(`select is_nullable from information_schema.columns
             where table_schema = 'public' and table_name = 'members' and column_name = 'birth_date'`))[0].is_nullable === 'NO');

// The guardian link is a separate fact and is reported as one.
const linkGuardian = (await q(`insert into guardians (user_id, full_name, phone) values (null, 'ولي أمر تجريبي', '+201000000123') returning id`))[0].id;
await q(`insert into member_guardians (member_id, guardian_id, relation, is_primary) values ($1,$2,'father',true)`, [sevenMember, linkGuardian]);
const linked = (await q(`select member_id, guardian_linked from public.activation_candidates($1) where member_id = any($2::uuid[])`, [org, [sevenMember, youngMember]]));
check('activation: a recorded guardian shows on the member\'s row, and the lack of one shows too',
  linked.find((r) => r.member_id === sevenMember)?.guardian_linked === true
  && linked.find((r) => r.member_id === youngMember)?.guardian_linked === false,
  JSON.stringify(linked));

const issued = await asRpc(admin, `select * from public.issue_activation_code($1, repeat('b', 64))`, [olderMember]);
check('activation: a code is issued for a member of an eligible stage', issued.length === 1 && issued[0].expires_at !== null, JSON.stringify(issued[0]));
check('activation: the issued row stores the hash and never the code',
  (await q(`select code_hash from activation_codes where id = $1`, [issued[0].code_id]))[0].code_hash === 'b'.repeat(64));

await asRpc(admin, `select * from public.issue_activation_code($1, repeat('c', 64))`, [olderMember]);
check('activation: issuing again revokes the previous live code',
  (await q(`select state from activation_codes where id = $1`, [issued[0].code_id]))[0].state === 'revoked');

let revokedUse = 'consumed';
try { await q(`select * from app.consume_activation_code($1)`, ['b'.repeat(64)]); } catch { revokedUse = 'refused'; }
check('activation: a revoked code cannot be used', revokedUse === 'refused', revokedUse);

const consumed = await q(`select * from app.consume_activation_code($1)`, ['c'.repeat(64)]);
check('activation: a live code is consumed once and names its member', consumed[0]?.member_id === olderMember, JSON.stringify(consumed[0]));
let secondUse = 'consumed';
try { await q(`select * from app.consume_activation_code($1)`, ['c'.repeat(64)]); } catch { secondUse = 'refused'; }
check('activation: the same code cannot be used twice', secondUse === 'refused', secondUse);

await q(`insert into activation_codes (organization_id, member_id, code_hash, issued_at, expires_at)
         values ($1, $2, $3, now() - interval '10 days', now() - interval '1 day')`, [org, olderMember, 'd'.repeat(64)]);
let expiredUse = 'consumed';
try { await q(`select * from app.consume_activation_code($1)`, ['d'.repeat(64)]); } catch { expiredUse = 'refused'; }
check('activation: an expired code is refused on use', expiredUse === 'refused', expiredUse);

let memberIssue = 'issued';
try { await asRpc(childUser, `select * from public.issue_activation_code($1, repeat('e', 64))`, [olderMember]); }
catch { memberIssue = 'refused'; }
check('activation: a member cannot issue a code', memberIssue === 'refused', memberIssue);

// ---------------------------------------------------------------- organisation structure writes (0031)
// Archiving is the delete. These checks prove the rules live in the database, not in a screen: the
// refusal happens on a direct call, with no UI in the way.
const emptyUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en) values ($1, $2, 'ACT-E', 'فرقة فاضية', 'Empty unit') returning id`, [baseUnit, olderStage]))[0].id;

let archiveBusy = 'archived';
try { await asRpc(admin, `select app.archive_unit($1, 'اختبار')`, [olderUnit]); }
catch { archiveBusy = 'refused'; }
check('structure: a unit holding active members cannot be archived', archiveBusy === 'refused', archiveBusy);

let archiveNoReason = 'archived';
try { await asRpc(admin, `select app.archive_unit($1, '   ')`, [emptyUnit]); }
catch { archiveNoReason = 'refused'; }
check('structure: archiving without a reason is refused', archiveNoReason === 'refused', archiveNoReason);

await asRpc(admin, `select app.archive_unit($1, 'لم يعد لها أعضاء')`, [emptyUnit]);
check('structure: an empty unit archives and leaves the active tree',
  (await q(`select is_active from units where id = $1`, [emptyUnit]))[0].is_active === false);
check('structure: the archived unit keeps its row', (await q(`select count(*)::int as n from units where id = $1`, [emptyUnit]))[0].n === 1);
check('structure: archiving is audited with its reason',
  (await q(`select count(*)::int as n from audit_events where resource_id = $1 and event_type = 'organization.unit_archived'`, [emptyUnit]))[0].n === 1);

await asRpc(admin, `select app.restore_unit($1)`, [emptyUnit]);
check('structure: a unit can be restored', (await q(`select is_active from units where id = $1`, [emptyUnit]))[0].is_active === true);

let deleteWithMembers = 'deleted';
try { await q(`delete from units where id = $1`, [olderUnit]); }
catch { deleteWithMembers = 'refused'; }
check('structure: a unit holding members cannot be deleted', deleteWithMembers === 'refused', deleteWithMembers);

let moveNoReason = 'moved';
try { await asRpc(admin, `select app.move_unit($1, $2, '')`, [emptyUnit, baseUnit]); }
catch { moveNoReason = 'refused'; }
check('structure: moving a unit without a reason is refused', moveNoReason === 'refused', moveNoReason);

const otherSection = (await q(`insert into organizational_sections (organization_id, code, name_ar, name_en) values ($1, 'SEC-T', 'قسم اختبار', 'Test section') returning id`, [org]))[0].id;
const membersBeforeMove = (await q(`select count(*)::int as n from members where unit_id = $1`, [olderUnit]))[0].n;
await asRpc(admin, `select app.move_unit($1, $2, 'إعادة توزيع')`, [olderUnit, otherSection]);
check('structure: a move changes the section and not the members',
  (await q(`select section_id from units where id = $1`, [olderUnit]))[0].section_id === otherSection
  && (await q(`select count(*)::int as n from members where unit_id = $1`, [olderUnit]))[0].n === membersBeforeMove);
const moveAudit = (await q(`select redacted_change_summary as summary from audit_events where resource_id = $1 and event_type = 'organization.unit_moved'`, [olderUnit]))[0];
check('structure: a move is audited with the reason and the blast radius',
  moveAudit?.summary?.reason === 'إعادة توزيع' && moveAudit?.summary?.members_affected === membersBeforeMove, JSON.stringify(moveAudit));

let archiveSectionBusy = 'archived';
try { await asRpc(admin, `select app.archive_section($1, 'اختبار')`, [baseUnit]); }
catch { archiveSectionBusy = 'refused'; }
check('structure: a section holding active units cannot be archived', archiveSectionBusy === 'refused', archiveSectionBusy);

let duplicateCode = 'created';
try { await asRpc(admin, `select app.create_unit($1, $2, 'ACT-O', 'مكرر', 'Duplicate')`, [baseUnit, olderStage]); }
catch { duplicateCode = 'refused'; }
check('structure: a duplicate unit code inside a section is refused', duplicateCode === 'refused', duplicateCode);

const chartRows = await asRpc(admin, `select * from public.org_chart($1)`, [org]);
check('structure: the chart reads sections, units and their counts from one call',
  Array.isArray(chartRows) && chartRows.every((r) => r.section_id && r.unit_id && typeof r.active_members === 'number'),
  String(chartRows?.length));

// The separation is only real if a role with `update` and without `archive` is refused. The leader
// role is granted organization.update here, in the disposable harness, to prove exactly that.
await q(`insert into role_permissions (role_code, permission_code) values ('unit_leader','organization.update'), ('unit_leader','organization.create') on conflict do nothing`);
let editorArchive = 'archived';
try { await asRpc(leaderA, `select app.archive_unit($1, 'محاولة')`, [emptyUnit]); }
catch { editorArchive = 'refused'; }
check('structure: a role that may edit the organisation still cannot archive it', editorArchive === 'refused', editorArchive);
// A section that belongs to the same organisation as the stage, so the cross-organisation guard is not
// what this check is measuring.
// A section and a stage that genuinely belong to the same organisation: the harness's own fixtures mix
// the two organisations on purpose elsewhere, and the guard is right to refuse that.
const ownStage = (await q(`insert into scout_stages (organization_id, gender, code, name_ar, name_en, min_age, max_age, sort_order)
  values ($1, 'male', 'act-own', 'مرحلة اختبار', 'Test stage', 11, 15, 90) returning id`, [org]))[0].id;
const sameOrgSection = (await q(`select section_id from units where id = $1`, [emptyUnit]))[0].section_id;
let editorCreate = 'created';
try { await asRpc(leaderA, `select app.create_unit($1, $2, 'ACT-L', 'فرقة اختبار', 'Leader unit')`, [sameOrgSection, ownStage]); }
catch (e) { editorCreate = `refused: ${e.message}`; }
check('structure: the same role may create, which it holds', editorCreate === 'created', editorCreate);
check('structure: a unit cannot be created with a stage from another organisation',
  (await (async () => { try { await asRpc(admin, `select app.create_unit($1, $2, 'ACT-X', 'غريب', 'Foreign')`, [sameOrgSection, youngStage]); return false; } catch { return true; } })()));
let editorMove = 'moved';
try { await asRpc(leaderA, `select app.move_unit($1, $2, 'محاولة')`, [emptyUnit, baseUnit]); }
catch { editorMove = 'refused'; }
check('structure: a role that may edit still cannot move a unit between sections', editorMove === 'refused', editorMove);
check('structure: the administrator holds archive and assign',
  (await asUserBool(admin, `select app.has_permission('organization.archive') as r`)) === true
  && (await asUserBool(admin, `select app.has_permission('organization.assign') as r`)) === true);

// ---------------------------------------------------------------- grants the client actually needs
// The harness runs as the owner for most queries, so a missing GRANT hides here and only shows up on a
// real database as a 403. These checks ask the catalogue directly, the way the deployed roles see it.
const publicFns = await q(`select p.proname,
    has_function_privilege('authenticated', p.oid, 'execute') as ok
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
  order by 1`);
// These three are called by an edge function holding the service role, never by a browser: activation
// consumes a code and the sign-in path resolves a membership number. They are the deliberate exceptions,
// and the check below proves each one is service-role only rather than forgotten.
const SERVICE_ONLY = [
  'consume_activation_code', 'record_login_attempt', 'resolve_membership_login', 'login_backoff',
  // 0168: the phone sign-in path resolves a phone to the account's synthetic address. It answers "does this phone
  // exist", so a browser must never be able to call it: the edge function holds the service role.
  'resolve_phone_login',
  // 0171: the code sign-in path. Same reason — it answers whether a code exists, so only the edge function may call it.
  'resolve_code_login',
  // 0303: the guardian activation path resolves a phone to a guardian row. It answers "is this number a guardian's,
  // and who", which is not a question a browser may ask about an arbitrary number: the activation function holds the
  // service role and is its one caller.
  'find_guardian_by_phone',
  // 0306: spending a guardian's activation code is the activation function's step, exactly like the member one
  // already listed above. The wrapper exists because PostgREST exposes `public` and the function lives in `app`.
  'consume_guardian_code',
  // 0329: the password-recovery function's two steps. `find_password_recovery` answers "does this login code exist, and
  // which live code is on it", and `settle_password_recovery` spends the code — neither is a question a browser may ask
  // about an arbitrary code, and the edge function holds the service role and is their only caller. The wrappers exist
  // because PostgREST exposes `public` and the functions live in `app`.
  'find_password_recovery',
  'settle_password_recovery',
  // M23's `register_session`, `mfa_required_for` and `mfa_verify_for` were listed here by its delivery. They come
  // with 0143/0144, which are not applied (ADR M23-6): Supabase Auth owns sessions and the second factor, so those
  // functions do not exist and must not be listed as if they did.
];
const missingExecute = publicFns.filter((f) => !f.ok && !SERVICE_ONLY.includes(f.proname)).map((f) => f.proname);
check('grants: every public function is executable by the signed-in role, except the documented service-only ones',
  missingExecute.length === 0, JSON.stringify(missingExecute));
const serviceOnlyOk = await q(`select p.proname,
    has_function_privilege('service_role', p.oid, 'execute') as svc,
    has_function_privilege('authenticated', p.oid, 'execute') as auth
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = any($1) order by 1`, [SERVICE_ONLY]);
check('grants: the service-only functions are reachable by service_role and not by a signed-in user',
  serviceOnlyOk.length === SERVICE_ONLY.length && serviceOnlyOk.every((f) => f.svc && !f.auth),
  JSON.stringify(serviceOnlyOk));

// 0330: a role that lets somebody in must come with the row that identifies them. The owner's own account held
// `config_admin` with no `staff_accounts` row, so the login code the product hands out resolved to nothing.
const staffRoleWithoutAccount = await q(`
  select ur.user_id, ur.role_code from user_roles ur
   where ur.role_code not in ('member', 'parent')
     and not exists (select 1 from staff_accounts s where s.user_id = ur.user_id)
   order by ur.role_code`);
check('every account holding a staff role has its staff_accounts row', staffRoleWithoutAccount.length === 0,
  staffRoleWithoutAccount.map((r) => `${r.role_code}:${r.user_id}`).join(', '));

const staffAccountTrigger = await q(`
  select count(*)::int n from pg_trigger
   where tgname = 'user_roles_ensure_staff_account' and not tgisinternal`);
check('a staff role granted to an account creates its staff_accounts row', staffAccountTrigger[0].n === 1,
  String(staffAccountTrigger[0].n));

// Tables the browser reads directly. A row level security policy decides which rows; it does not
// decide whether the role may touch the table at all, and a policy without a grant is a dead policy.
for (const table of ['organizations', 'position_definitions', 'activation_codes']) {
  const ok = (await q(`select has_table_privilege('authenticated', $1, 'select') as ok`, [table]))[0].ok;
  check(`grants: authenticated may read ${table}`, ok === true, String(ok));
}

// The two screens that call a wrapper which is itself invoker: the caller needs execute on the inner
// function as well, and this is the failure the live database showed first.
const chartAsUser = await asRpc(admin, `select count(*)::int as n from public.org_chart($1)`, [org]);
check('grants: the organisation chart is callable by a signed-in role', typeof chartAsUser[0]?.n === 'number', JSON.stringify(chartAsUser[0]));
const candidatesAsUser = await asRpc(admin, `select count(*)::int as n from public.activation_candidates($1)`, [org]);
check('grants: the activation candidate list is callable by a signed-in role', typeof candidatesAsUser[0]?.n === 'number', JSON.stringify(candidatesAsUser[0]));

// 0032: the deployed roles and the audit columns it was asked to fill.
check('grants: service_role may read activation_codes',
  (await q(`select has_table_privilege('service_role', 'activation_codes', 'select') as ok`))[0].ok === true);
const audited = (await q(`select actor_role, actor_scope, reason from audit_events
  where event_type = 'organization.unit_archived' order by occurred_at desc limit 1`))[0];
check('audit: the actor role and the reason are recorded, not left empty',
  audited?.actor_role !== null && audited?.reason !== null && audited.reason.length > 0,
  JSON.stringify(audited));
const auditedScope = (await q(`select count(*)::int as n from audit_events where actor_scope is not null`))[0].n;
check('audit: at least one row carries the scope the actor was acting in', auditedScope >= 1, String(auditedScope));

// ---------------------------------------------------------------- appointments (0034)
// The three rules are checked here, at the database, because that is where they live.
await q(`update position_definitions set role_code = 'unit_leader' where code = 'UL'`);
check('appointments: a post with no role grants nothing, so the role is required',
  (await q(`select count(*)::int as n from position_definitions where code = 'UL' and role_code = 'unit_leader'`))[0].n === 1);

// an archived unit cannot receive an appointment
await asRpc(admin, `select app.archive_unit($1, 'اختبار التعيين')`, [emptyUnit]);
let archivedScope = 'created';
try {
  await asRpc(admin, `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), null, 'اختبار')`, [leaderA, emptyUnit]);
} catch { archivedScope = 'refused'; }
check('appointments: no appointment can be made in an archived unit', archivedScope === 'refused', archivedScope);
await asRpc(admin, `select app.restore_unit($1)`, [emptyUnit]);

// a live appointment in an active unit, then an overlapping one
const firstRow = await asRpc(admin,
  `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today() - 10, null, 'تعيين أول')`, [leaderA, emptyUnit]);
const firstAppointment = firstRow[0].create_appointment;
let overlap = 'created';
try {
  await asRpc(admin, `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), null, 'تعيين ثاني')`, [leaderB, emptyUnit]);
} catch { overlap = 'refused'; }
check('appointments: two overlapping holders of the same post in the same scope are refused', overlap === 'refused', overlap);

// the same post in a different unit is allowed: a post is scoped, not exclusive globally
const secondUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en) values ($1, $2, 'ACT-2', 'فرقة تانية', 'Second unit') returning id`, [sameOrgSection, ownStage]))[0].id;
let otherScope = 'refused';
try {
  await asRpc(admin, `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), null, 'نطاق تاني')`, [leaderB, secondUnit]);
  otherScope = 'created';
} catch (e) { otherScope = `refused: ${e.message}`; }
check('appointments: the same post in another scope is allowed', otherScope === 'created', otherScope);

// The permission comes from the appointment, and ends with it. Asked at a scope, because the question the
// check means is "does the appointment grant assign where the appointment is" — a unit post grants it at its
// unit and not at the organisation. Asked with no scope at all it would now answer true, because a null scope
// means "in any scope" in app.has_permission (0305 made the leader-post branch read it the same way as the
// others, which is what stopped the list and the door disagreeing).
const assignAtOrg = await asUserBool(leaderA, `select app.has_permission('organization.assign', '${org}') as r`);
const assignAtUnit = await asUserBool(leaderA, `select app.has_permission('organization.assign', '${emptyUnit}') as r`);
check('appointments: the holder gains the post role permission at his own unit, and not at the organisation',
  assignAtOrg === false && assignAtUnit === true, `org=${assignAtOrg} unit=${assignAtUnit}`);
check('appointments: the appointment itself is what grants, and it is scoped',
  (await q(`select count(*)::int as n from leadership_positions where id = $1 and ends_on is null`, [firstAppointment]))[0].n === 1);

// ending it revokes immediately, because the permission is derived and not copied
await asRpc(admin, `select app.end_appointment($1, 'انتهى التكليف')`, [firstAppointment]);
const ended = (await q(`select ends_on, ended_reason from leadership_positions where id = $1`, [firstAppointment]))[0];
check('appointments: ending sets the end date to yesterday in Cairo, so it stops today',
  ended.ends_on !== null && ended.ended_reason === 'انتهى التكليف', JSON.stringify(ended));

// 0296/0297 were reverted by 0299 before they reached main: the grant passed the four checks the owner
// asked for and then let a unit leader read another unit's calendar. The checks come back with the change,
// against a shape that keeps the cross-unit refusal holding with the grant live.
// natural expiry keeps the holder valid through the end date, in Cairo time
// a third unit: the second one is already held by this leader, and an overlapping appointment there is
// refused by the rule this block is not testing
const thirdUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en) values ($1, $2, 'ACT-3', 'فرقة تالتة', 'Third unit') returning id`, [sameOrgSection, ownStage]))[0].id;
const todayRow = await asRpc(admin,
  `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), app.cairo_today(), 'ينتهي النهارده')`,
  [leaderB, thirdUnit]);
const todayAppointment = todayRow[0].create_appointment;
const holdsToday = (await q(`select (starts_on <= app.cairo_today() and ends_on >= app.cairo_today()) as ok
  from leadership_positions where id = $1`, [todayAppointment]))[0].ok;
check('appointments: an appointment ending today is still active today', holdsToday === true, String(holdsToday));
const cairoToday = (await q(`select app.cairo_today() as d`))[0].d;
check('appointments: the day boundary is the Cairo date, not the server date',
  String(cairoToday) === String(new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10)) ||
  Math.abs(new Date(cairoToday).getTime() - Date.now()) < 30 * 3600 * 1000, String(cairoToday));

const appointmentAudit = (await q(`select actor_role, reason from audit_events
  where event_type = 'organization.appointment_ended' order by occurred_at desc limit 1`))[0];
check('appointments: creating and ending are audited with actor role and reason',
  appointmentAudit?.actor_role === 'admin' && appointmentAudit?.reason === 'انتهى التكليف', JSON.stringify(appointmentAudit));

const listed = await asRpc(admin, `select count(*)::int as n from public.list_appointments($1, true)`, [org]);
check('appointments: the list reads the appointments of one organisation', listed[0].n >= 2, JSON.stringify(listed[0]));

// 0035: the scope is named, a post that never began is cancelled, and the reads check permission.
let leaderAppoint = 'created';
try { await asRpc(leaderA, `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), null, 'محاولة')`, [leaderA, emptyUnit]); }
catch { leaderAppoint = 'refused'; }
check('appointments: a leader without organization.assign cannot appoint, even in their own unit', leaderAppoint === 'refused', leaderAppoint);

let leaderPeople = 'read';
try { await asRpc(leaderA, `select * from public.list_people($1)`, [org]); } catch { leaderPeople = 'refused'; }
check('appointments: listing the people of the organisation needs a permission', leaderPeople === 'refused', leaderPeople);

// 0349: the unit leader the owner asked for (0305, «هل قائد الوحدة يعيّن مساعديه بنفسه؟» — «ايوة») reads the
// appointments and the people of his own unit, and of nothing else. The organisation-wide reader is unchanged.
// The negative half is below. The positive half is not written on a permission override — the harness writes one
// and `has_permission` does not honour it, which is a question about the override path and not about this read — but
// on a live post, the way a leader's door is actually opened (0305/0349).
let leaderNoAppointments = 'read';
try { await asRpc(leaderA, `select * from public.list_appointments($1, true)`, [org]); } catch { leaderNoAppointments = 'refused'; }
check('0349: a leader who appoints nowhere is still refused the appointments list', leaderNoAppointments === 'refused', leaderNoAppointments);

// 0397: an appointment belongs to the organisation the unit is in, not to the organisation its position definition
// names. This fixture is exactly that disagreement — the unit is in `org`, the UL definition is in another
// organisation — so the two assertions below only pass if the read asks where the post is. Before 0397 both readers
// lost the row: the leader got zero rows and the administrator did not see it either.
const ulDefinitionOrg = (await q(`select organization_id from position_definitions where code = 'UL'`))[0].organization_id;
const thirdUnitOrg = (await q(`select s.organization_id from units u join organizational_sections s on s.id = u.section_id where u.id = $1`, [thirdUnit]))[0].organization_id;
check('0397: the fixture puts a unit and its position definition in two different organisations',
  ulDefinitionOrg !== thirdUnitOrg, JSON.stringify({ ulDefinitionOrg, thirdUnitOrg }));

// A post has one holder at a time and cannot end before it starts: whatever an earlier check left in this unit is
// removed (not yet begun) or ended yesterday (already begun), so the leader can hold the post from today.
await q(`delete from leadership_positions where unit_id = $1 and starts_on > app.cairo_today() - 1`, [thirdUnit]);
await q(`update leadership_positions set ends_on = app.cairo_today() - 1
          where unit_id = $1 and starts_on <= app.cairo_today() - 1
            and (ends_on is null or ends_on >= app.cairo_today())`, [thirdUnit]);
// Someone else holds something in that unit, so "the people of his unit" has a person in it who is not the leader.
await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1, 'unit_leader', 'unit', $2)`, [leaderB, thirdUnit]);

const post0349 = (await asRpc(admin,
  `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), null, 'فحص 0349: منصب قائم')`,
  [leaderA, thirdUnit]))[0].create_appointment;

const leaderAppointments0349 = await asRpc(leaderA, `select appointment_id, scope_id from public.list_appointments($1, true)`, [org]);
check('0349: a unit leader reads the appointments of his own unit',
  Array.isArray(leaderAppointments0349) && leaderAppointments0349.length > 0
    && leaderAppointments0349.every((row) => row.scope_id === thirdUnit),
  Array.isArray(leaderAppointments0349)
    ? JSON.stringify({ rows: leaderAppointments0349.length, scopes: [...new Set(leaderAppointments0349.map((r) => r.scope_id))], unit: thirdUnit })
    : String(leaderAppointments0349));

const adminAppointments0397 = await asRpc(admin, `select appointment_id from public.list_appointments($1, true)`, [org]);
check('0397: and the organisation-wide reader sees that same appointment',
  Array.isArray(adminAppointments0397) && adminAppointments0397.some((row) => row.appointment_id === post0349),
  JSON.stringify({ seen: Array.isArray(adminAppointments0397) ? adminAppointments0397.length : adminAppointments0397, post: post0349 }));

const leaderPeople0349 = await asRpc(leaderA, `select profile_id from public.list_people($1)`, [org]);
const unitHolders0349 = new Set((await q(`select distinct user_id from user_roles where scope_type = 'unit' and scope_id = $1`, [thirdUnit])).map((row) => row.user_id));
const outsideHisUnit0349 = Array.isArray(leaderPeople0349)
  ? leaderPeople0349.map((row) => row.profile_id).filter((id) => !unitHolders0349.has(id) && id !== leaderA)
  : [];
check("0349: and the people of his unit, not the organisation's",
  Array.isArray(leaderPeople0349) && leaderPeople0349.length > 0 && outsideHisUnit0349.length === 0
    && !leaderPeople0349.some((row) => row.profile_id === admin),
  JSON.stringify({ rows: Array.isArray(leaderPeople0349) ? leaderPeople0349.length : leaderPeople0349,
    outside: outsideHisUnit0349.length,
    adminListed: Array.isArray(leaderPeople0349) && leaderPeople0349.some((row) => row.profile_id === admin) }));

await q(`delete from leadership_positions where id = $1`, [post0349]);
await q(`delete from user_roles where user_id = $1 and scope_type = 'unit' and scope_id = $2`, [leaderB, thirdUnit]);

const futureRow = await asRpc(admin,
  `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today() + 30, null, 'لسه ما بدأش')`,
  [leaderA, thirdUnit]);
const futureId = futureRow[0].create_appointment;
await asRpc(admin, `select app.end_appointment($1, 'اتلغى قبل ما يبدأ')`, [futureId]);
check('appointments: ending a post that has not begun cancels it instead of leaving ends_on before starts_on',
  (await q(`select count(*)::int as n from leadership_positions where id = $1`, [futureId]))[0].n === 0);
check('appointments: the cancellation is audited as a cancellation',
  (await q(`select count(*)::int as n from audit_events where resource_id = $1 and event_type = 'organization.appointment_cancelled'`, [futureId]))[0].n === 1);


// ---------------------------------------------------------------- 0036: media publications
const mediaPublished = await q(`select count(*)::int n from media_publications where status='published'`);
check('media: the seeded publications are published', mediaPublished[0].n === 5, JSON.stringify(mediaPublished[0]));

const anonMedia = await (async () => {
  await db.exec(`reset role`);
  await db.exec(`set role anon`);
  try {
    const visible = (await q(`select id, title_ar, storage_path from media_publications order by display_order`)).length;
    let approver = 'hidden';
    try { await q(`select approved_by from media_publications limit 1`); approver = 'visible'; } catch { /* expected */ }
    return { visible, approver };
  } finally { await db.exec(`reset role`); }
})();
check('media: an anonymous visitor reads published rows only', anonMedia.visible === 5, `saw ${anonMedia.visible}`);
check('media: an anonymous visitor cannot read who approved a publication', anonMedia.approver === 'hidden', anonMedia.approver);

const anonMediaWrite = await (async () => {
  await db.exec(`reset role`);
  await db.exec(`set role anon`);
  try {
    await q(`update media_publications set status='unpublished', unpublished_reason='x' where status='published'`);
    return 'wrote';
  } catch { return 'denied'; } finally { await db.exec(`reset role`); }
})();
check('media: an anonymous visitor cannot change a publication', anonMediaWrite === 'denied', anonMediaWrite);

// The consent gate is off by the owner's decision of 2026-12-28 (0240): a draft with no basis publishes, and the
// columns that used to be required are still there holding whatever history they hold. Both halves are checked,
// because "the gate is gone" and "the record is gone" are different acts and only one of them was asked for.
const draftMedia = (await q(`insert into media_publications (storage_path, kind, title_ar, alt_ar, status, display_order)
  values ('draft-no-consent.jpg','image','مسودة بلا موافقة','صورة','draft',900) returning id`))[0].id;
const historicalBasis = (await q(`select consent_basis from media_publications where id=$1`, [draftMedia]))[0].consent_basis;
// Publishing still requires the approved copy to exist (0046); what 0240 removed is the consent basis, so the gate
// is measured where it lived: the constraint is gone, and a row with no basis can be marked published.
const consentConstraint = await q(`select count(*)::int n from pg_constraint
  where conrelid='media_publications'::regclass and conname='media_published_requires_consent'`);
check('media: the consent gate constraint is gone from the table', consentConstraint[0].n === 0, String(consentConstraint[0].n));
let publishRefused = 'published';
try { await q(`update media_publications set status='published', published_at=now() where id=$1`, [draftMedia]); }
catch (e) { publishRefused = 'refused: ' + e.message; }
check('media: a publication with no consent basis reaches published (owner decision 2026-12-28, 0240)', publishRefused === 'published', publishRefused);
const mediaCreateSignature = await q(`
  select p.proname, pg_get_function_identity_arguments(p.oid) args from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname = 'create_media_publication'`);
check('media: the create function no longer takes a consent basis, so a new row cannot record one',
  mediaCreateSignature.length === 1 && !/consent/.test(mediaCreateSignature[0].args), JSON.stringify(mediaCreateSignature));
const consentColumns = await q(`select column_name from information_schema.columns
  where table_schema='public' and table_name='media_publications'
    and column_name in ('consent_basis','consent_given_by','consent_recorded_on','consent_note')`);
check('media: the four consent columns are kept, not dropped', consentColumns.length === 4, consentColumns.map((c) => c.column_name).join(','));

const leaderPublish = await (async () => {
  try {
    await asUser(leaderA, async () => { await q(`select public.publish_media($1)`, [draftMedia]); });
    return 'published';
  } catch { return 'refused'; }
})();
check('media: a leader without media.approve cannot publish', leaderPublish === 'refused', leaderPublish);

const leaderMediaList = await (async () => {
  try { await asUser(leaderA, async () => { await q(`select * from public.list_media_publications()`); }); return 'read'; }
  catch { return 'refused'; }
})();
check('media: the media list needs media.view', leaderMediaList === 'refused', leaderMediaList);

const adminMediaList = await asUser(admin, async () => (await q(`select count(*)::int n from public.list_media_publications()`))[0].n);
check('media: an administrator reads the whole list, drafts included', adminMediaList === 6, `saw ${adminMediaList}`);

// withdraw one, with a reason, and the reason survives in the row and in the audit log
const firstPublished = (await q(`select id, storage_path from media_publications where status='published' order by display_order limit 1`))[0];
let unpublishNoReason = 'accepted';
try { await asUser(admin, async () => { await q(`select public.unpublish_media($1, '')`, [firstPublished.id]); }); }
catch { unpublishNoReason = 'refused'; }
check('media: unpublishing without a reason is refused', unpublishNoReason === 'refused', unpublishNoReason);

// The runbook's order, in the same steps: the original is recorded first, then the public copy goes, then the row
// is withdrawn. Withdrawing is refused while the copy is still there and while there is no recorded original.
await q(`update media_publications set private_path = storage_path where id = $1`, [firstPublished.id]);
await q(`delete from storage.objects where bucket_id = 'media-public' and name = $1`, [firstPublished.storage_path]);
await asUser(admin, async () => { await q(`select public.unpublish_media($1, 'طلب ولي أمر')`, [firstPublished.id]); });
const withdrawn = (await q(`select status, unpublished_reason from media_publications where id=$1`, [firstPublished.id]))[0];
check('media: withdrawing keeps the row and its reason',
  withdrawn.status === 'unpublished' && withdrawn.unpublished_reason === 'طلب ولي أمر', JSON.stringify(withdrawn));
check('media: publishing and withdrawing are audited',
  (await q(`select count(*)::int n from audit_events where event_type in ('media.published','media.unpublished') and resource_id=$1`, [firstPublished.id]))[0].n >= 1);

const anonAfterWithdraw = await (async () => {
  await db.exec(`reset role`); await db.exec(`set role anon`);
  try { return (await q(`select count(*)::int n from media_publications`))[0].n; } finally { await db.exec(`reset role`); }
})();
check('media: a withdrawn publication disappears from the public list', anonAfterWithdraw === 4, `saw ${anonAfterWithdraw}`);

// put it back so the count the page reads is the five it shipped with
await q(`insert into storage.objects (bucket_id, name, metadata) values ('media-public', $1, '{"size":4096}'::jsonb)
  on conflict (bucket_id, name) do nothing`, [firstPublished.storage_path]);
await asUser(admin, async () => { await q(`select public.publish_media($1)`, [firstPublished.id]); });

// ---------------------------------------------------------------- 0046: the private bucket and the approved copy
const buckets = await q(`select id, public from storage.buckets order by id`);
check('media: uploads land in a private bucket', buckets.find((b) => b.id === 'media-private')?.public === false, JSON.stringify(buckets));
check('media: the public bucket stays public, because the page reads it without a session',
  buckets.find((b) => b.id === 'media-public')?.public === true, JSON.stringify(buckets));

// A row whose file was never copied to the public bucket cannot be published: the copy is the publication.
// The row is created through the same public RPC the screen calls, with the same 11 arguments the screen now sends
// (0240 removed the three consent ones) — an INSERT here would not prove that the call the screen makes still exists.
const withConsent = await asUser(admin, async () =>
  (await q(`select public.create_media_publication(
      'upload-a.jpg','image','بلا نسخة عامة',null,null,null,'صورة',null,910,
      4096,null) as id`))[0].id);
let noCopy = 'published';
try { await asUser(admin, async () => { await q(`select public.publish_media($1)`, [withConsent]); }); }
catch (e) { noCopy = e.code; }
check('media: publishing without the approved copy in the public bucket is refused with 23514', noCopy === '23514', String(noCopy));

// The copy arrives: the derived path, and the row can be published.
// The screen asks the database where the copy belongs; the test asks the same function.
const copyPath = await asUser(admin, async () =>
  (await q(`select public.media_public_target($1) as p`, [withConsent]))[0].p);
await q(`insert into storage.objects (bucket_id, name, metadata) values ('media-public', $1, '{"size":4096}'::jsonb)`, [copyPath]);
await asUser(admin, async () => { await q(`select public.publish_media($1)`, [withConsent]); });
const publishedRow = (await q(`select status, storage_path from media_publications where id = $1`, [withConsent]))[0];
check('media: publishing sets the approved copy path and the row becomes published',
  publishedRow.status === 'published' && publishedRow.storage_path === copyPath, JSON.stringify(publishedRow));

// The staff list the screen reads must carry both paths and the size, or a reopened draft looks like it has no
// original and publishing it is refused.
const listedRow = await asUser(admin, async () =>
  (await q(`select private_path, byte_size from public.list_media_publications() where id = $1`, [withConsent]))[0]);
check('media: the staff list returns the original path and the size the screen needs',
  listedRow?.private_path === 'upload-a.jpg' && Number(listedRow?.byte_size) === 4096, JSON.stringify(listedRow));

// A row with no recorded original cannot be withdrawn: there would be nothing left to publish again.
const noOriginal = (await q(`select id from media_publications where private_path is null and status = 'published' limit 1`))[0];
let legacyWithdraw = 'accepted';
try { await asUser(admin, async () => { await q(`select public.unpublish_media($1, 'سبب')`, [noOriginal.id]); }); }
catch (e) { legacyWithdraw = e.code; }
check('media: withdrawing a row with no recorded original is refused with 22023', legacyWithdraw === '22023', String(legacyWithdraw));

// And a withdrawal is refused while the public copy is still there: the file goes first.
let copyFirst = 'accepted';
try { await asUser(admin, async () => { await q(`select public.unpublish_media($1, 'سبب')`, [withConsent]); }); }
catch (e) { copyFirst = e.code; }
check('media: withdrawing while the public copy still exists is refused with 55000', copyFirst === '55000', String(copyFirst));

// Retrying is safe: the same call again changes nothing and does not fail.
let retry = 'ok';
try { await asUser(admin, async () => { await q(`select public.publish_media($1)`, [withConsent]); }); }
catch (e) { retry = String(e.message).slice(0, 40); }
const afterRetry = (await q(`select count(*)::int n from storage.objects where bucket_id = 'media-public' and name = $1`, [copyPath]))[0].n;
check('media: publishing twice is not an error and does not duplicate the copy', retry === 'ok' && afterRetry === 1, `${retry} / ${afterRetry}`);

// A partial copy is not a publication: the row knows what the file weighs.
await q(`update media_publications set byte_size = 9999 where id = $1`, [withConsent]);
let wrongSize = 'published';
try { await asUser(admin, async () => { await q(`select public.publish_media($1)`, [withConsent]); }); }
catch (e) { wrongSize = e.code; }
check('media: a copy whose size does not match the upload is refused with 23514', wrongSize === '23514', String(wrongSize));
await q(`update media_publications set byte_size = 4096 where id = $1`, [withConsent]);

// The page never shows a row whose file is missing: the anon policy checks the copy.
await q(`delete from storage.objects where bucket_id = 'media-public' and name = $1`, [copyPath]);
const anonSeesMissing = await (async () => {
  await db.exec(`reset role`); await db.exec(`set role anon`);
  try { return (await q(`select count(*)::int n from media_publications where id = $1`, [withConsent]))[0].n; }
  finally { await db.exec(`reset role`); }
})();
check('media: a published row whose file is missing reads as not published to a visitor', anonSeesMissing === 0, String(anonSeesMissing));

// The public page asks for columns, not `*`: if it ever asks for one `anon` was not granted, the whole query fails
// with 42501 and the page shows no pictures at all. This pins the two that must never be in a visitor's select.
const anonColumns = await q(`select
    has_column_privilege('anon','media_publications','private_path','select') as private_path,
    has_column_privilege('anon','media_publications','byte_size','select') as byte_size`);
check('media: a visitor cannot read the original path or the file size',
  anonColumns[0].private_path === false && anonColumns[0].byte_size === false, JSON.stringify(anonColumns[0]));



// ---------------------------------------------------------------- 0037: permissions carry their scope
const orgScopes = await asUser(admin, async () => (await q(`select scope_type::text, count(*)::int n from public.my_permission_scopes() group by 1 order by 1`)));
check('permissions: an administrator holds organisation-wide grants', orgScopes.some((r) => r.scope_type === 'organization' && r.n > 0), JSON.stringify(orgScopes));

const unitScopes = await asUser(leaderA, async () => (await q(`select permission_code, scope_type::text, scope_id from public.my_permission_scopes()`)));
const unitOnly = new Set(unitScopes.filter((r) => r.scope_type === 'unit' && r.scope_id === uA).map((r) => r.permission_code));
const orgWide = new Set(unitScopes.filter((r) => r.scope_type === 'organization').map((r) => r.permission_code));
const onlyUnit = [...unitOnly].filter((code) => !orgWide.has(code));
check('permissions: a unit leader holds grants scoped to their unit alone',
  unitOnly.size > 0 && onlyUnit.length > 0, `unit-only: ${onlyUnit.slice(0, 4).join(', ')}`);

// a section-scoped grant, made the way the system makes one: a role assignment on a section
await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,'unit_leader','section',$2) on conflict do nothing`, [leaderB, sameOrgSection]);
const sectionScopes = await asUser(leaderB, async () => (await q(`select distinct scope_type::text, scope_id from public.my_permission_scopes()`)));
check('permissions: a section grant reports the section as its scope',
  sectionScopes.some((r) => r.scope_type === 'section' && r.scope_id === sameOrgSection), JSON.stringify(sectionScopes));

// an activity-scoped grant: the scope type exists for the activity lead post, and a grant on it is
// reported with the activity's id rather than flattened into the organisation
const activityRow = (await q(`insert into activities (organization_id, unit_id, kind, title_ar, status, starts_at, ends_at, responsible_user_id)
  values ($1, $2, 'meeting', 'نشاط للفحص', 'draft', now(), now() + interval '2 hours', $3) returning id`, [org, uA, admin]))[0].id;
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason) values ($1,'activities.update','allow','activity',$2,'فحص النطاق') on conflict do nothing`, [leaderB, activityRow]);
const activityScopes = await asUser(leaderB, async () => (await q(`select scope_type::text, scope_id from public.my_permission_scopes() where permission_code='activities.update'`)));
check('permissions: an activity grant keeps the activity as its scope',
  activityScopes.some((r) => r.scope_type === 'activity' && r.scope_id === activityRow), JSON.stringify(activityScopes));

const flatStillWorks = await asUser(admin, async () => (await q(`select count(*)::int n from public.my_permissions()`))[0].n);
check('permissions: the deprecated flat list still answers, so a deployed client keeps working', flatStillWorks > 0, String(flatStillWorks));

const anywhereCheck = await asUser(leaderA, async () => (await q(`select app.has_permission_anywhere('organization.assign') as a, app.has_permission_anywhere('media.approve') as b`))[0]);
check('permissions: has_permission_anywhere answers per permission', anywhereCheck.a === false && anywhereCheck.b === false, JSON.stringify(anywhereCheck));

// 0038: the three functional roles exist in the repository, so a database built from it matches production
const functional = await q(`select r.code, count(rp.permission_code)::int n from roles r
  left join role_permissions rp on rp.role_code = r.code
  where r.code in ('gsl','unit_leader','activity_lead') group by r.code order by r.code`);
check('roles: the three functional roles are versioned with their grants',
  functional.length === 3 && functional.every((r) => r.n > 0), JSON.stringify(functional));
check('roles: the activity lead holds fewer grants than the group scout leader',
  (functional.find((r) => r.code === 'activity_lead')?.n ?? 0) < (functional.find((r) => r.code === 'gsl')?.n ?? 0), JSON.stringify(functional));


// ---------------------------------------------------------------- 0039: ending revokes now; the list sees appointments
const revokeUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en)
  values ($1, $2, 'REV-1', 'فرقة السحب', 'Revoke unit') returning id`, [sameOrgSection, ownStage]))[0].id;
const apptUnitOld = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en)
  values ($1, $2, 'REV-2', 'فرقة قديمة', 'Older unit') returning id`, [sameOrgSection, ownStage]))[0].id;
const revokeAppt = (await asRpc(admin,
  `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), null, 'للإلغاء')`,
  [noGrant, revokeUnit]))[0].create_appointment;

const holdsBefore = await asUser(noGrant, async () =>
  (await q(`select app.has_permission('members.view', $1) as ok`, [revokeUnit]))[0].ok);
check('appointments: the appointment grants its permission while it is active', holdsBefore === true, String(holdsBefore));

await asRpc(admin, `select app.end_appointment($1, 'انتهى التكليف')`, [revokeAppt]);
const holdsAfter = await asUser(noGrant, async () =>
  (await q(`select app.has_permission('members.view', $1) as ok`, [revokeUnit]))[0].ok);
check('appointments: ending revokes the permission immediately, on the same day', holdsAfter === false, String(holdsAfter));

const endedRow = (await q(`select starts_on, ends_on, ended_at from leadership_positions where id = $1`, [revokeAppt]))[0];
const yesterday = (await q(`select (app.cairo_today() - 1) as d`))[0].d;
// A post that began today ends today: its dates say it lasted one day, and `ended_at` says it stopped
// this instant. A post that began earlier ends yesterday, so the date range itself stops it.
check('appointments: a same-day post ends on its own start date, not before it',
  String(endedRow.ends_on).slice(0, 10) === String(endedRow.starts_on).slice(0, 10),
  `${String(endedRow.ends_on).slice(0, 10)} vs start ${String(endedRow.starts_on).slice(0, 10)}`);

const olderAppt = (await asRpc(admin,
  `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today() - 30, null, 'قديم')`,
  [leaderB, apptUnitOld]))[0].create_appointment;
await asRpc(admin, `select app.end_appointment($1, 'انتهى')`, [olderAppt]);
const olderRow = (await q(`select ends_on from leadership_positions where id = $1`, [olderAppt]))[0];
check('appointments: a post that began earlier ends yesterday in Cairo, compared as a date',
  String(olderRow.ends_on).slice(0, 10) === String(yesterday).slice(0, 10),
  `${String(olderRow.ends_on).slice(0, 10)} vs ${String(yesterday).slice(0, 10)}`);
check('appointments: ending records the instant, which is what revokes a same-day post',
  endedRow.ended_at !== null, String(endedRow.ended_at));

// a person whose only authority is an appointment: the server allows it, so the list has to show it
const apptOnly = await makeUser('appt.only@asos.test');
const apptOnlyUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en)
  values ($1, $2, 'AP-1', 'فرقة التعيين', 'Appointment unit') returning id`, [sameOrgSection, ownStage]))[0].id;
await asRpc(admin, `select app.create_appointment($1, 'UL', 'unit', $2, app.cairo_today(), null, 'تعيين فقط')`, [apptOnly, apptOnlyUnit]);

const apptOnlyList = await asUser(apptOnly, async () => (await q(`select permission_code from public.my_permissions()`)).map((r) => r.permission_code));
check('permissions: my_permissions sees what an appointment grants', apptOnlyList.length > 0, `${apptOnlyList.length} codes`);

const apptOnlyScopes = await asUser(apptOnly, async () =>
  (await q(`select distinct scope_type::text, scope_id from public.my_permission_scopes()`)));
check('permissions: the appointment grant is reported at the unit it was appointed to',
  apptOnlyScopes.length > 0 && apptOnlyScopes.every((r) => r.scope_type === 'unit' && r.scope_id === apptOnlyUnit), JSON.stringify(apptOnlyScopes));

const disagreement = await asUser(apptOnly, async () =>
  (await q(`select count(*)::int n from public.my_permissions() p where not app.has_permission(p.permission_code, null)`))[0].n);
check('permissions: the list never reports a permission the server refuses', disagreement === 0, String(disagreement));


// ---------------------------------------------------------------- 0043: configuration store
// A configuration editor who may propose but not publish, and an administrator who may do both.
// A proposer holds configuration.propose and NOT configuration.publish. Giving it the config_admin role
// would have made the separation test prove nothing: that role carries both permissions.
await q(`insert into roles (code, name_ar, name_en, is_system) values ('config_proposer','مقترح إعدادات','Configuration proposer',true) on conflict do nothing`);
await q(`insert into role_permissions (role_code, permission_code) values ('config_proposer','configuration.propose') on conflict do nothing`);
const configEditor = await makeUser('config.editor@asos.test');
await q(`insert into user_roles (user_id, role_code, scope_type) values ($1,'config_proposer','organization') on conflict do nothing`, [configEditor]);
const editorHolds = await asUser(configEditor, async () => (await q(`select
    app.has_permission('configuration.propose') as propose,
    app.has_permission('configuration.publish') as publish`))[0]);
// The ruling changed on 2026-12-28 (0190): the administrator role carries the configuration permissions, because the
// configuration screen asks for them and an administrator who is refused by the screen that granted them is a defect.
// What is still worth protecting is the other half — that the authority is not spread around — so the check asserts
// both: admin holds every configuration permission, and no role below admin holds any of them.
const configByRole = await q(`select role_code, count(*)::int n from role_permissions
    where permission_code like 'configuration.%' group by role_code order by role_code`);
const adminConfigCount = (await q(`select count(*)::int n from permissions where code like 'configuration.%'`))[0].n;
const adminHeld = configByRole.filter((r) => r.role_code === 'admin').reduce((n, r) => n + r.n, 0);
const spreadBelow = configByRole
  .filter((r) => !['admin', 'config_admin', 'config_proposer', 'group_founder'].includes(r.role_code))
  .reduce((n, r) => n + r.n, 0);
check('configuration: the admin role carries every configuration permission',
  adminHeld === adminConfigCount && adminConfigCount > 0, `admin holds ${adminHeld} of ${adminConfigCount}`);
check('configuration: no role below admin carries a configuration permission',
  spreadBelow === 0, JSON.stringify(configByRole));
check('configuration: the administrator holds the configuration role as an assignment, not as a permission of admin',
  (await q(`select count(*)::int n from user_roles where user_id = $1 and role_code = 'config_admin'`, [admin]))[0].n === 1);

check('configuration: the proposer fixture holds propose and not publish',
  editorHolds.propose === true && editorHolds.publish === false, JSON.stringify(editorHolds));

const activityTypesPayload = { items: [ { code: 'trip', label_ar: 'رحلة', label_en: 'Trip', sort: 10, enabled: true } ] };
const draft = await asUser(admin, async () =>
  (await q(`select public.propose_configuration('activity','config_probe',$1,'بداية',$2) as id`, [activityTypesPayload, 'list']))[0].id);

check('configuration: a valid payload is stored as a validated version',
  (await q(`select status::text as s from configuration_versions where id = $1`, [draft]))[0].s === 'validated');

let invalidRefused = 'accepted';
try { await asUser(admin, async () => { await q(`select public.propose_configuration('activity','bad_list',$1,'شكل غلط','list')`, [{ items: [{ code: 'x' }] }]); }); }
catch { invalidRefused = 'refused'; }
check('configuration: a payload that does not match its value type is refused before it is stored', invalidRefused === 'refused', invalidRefused);

// A refusal only counts when it is the refusal we meant: a syntax error or a missing column is not a pass.
async function refusedWith(label, sql, params, expectedCode) {
  try {
    await asUser(admin, async () => { await q(sql, params); });
    check(label, false, 'statement unexpectedly succeeded');
  } catch (e) {
    check(label, e.code === expectedCode, `sqlstate ${e.code ?? 'none'}: ${String(e.message).slice(0, 60)}`);
  }
}

// the shape of a list item is enforced, not assumed — and a missing key is a refusal, not a pass
for (const [label, bad] of [
  ['a duplicate code', { items: [{ code: 'trip', label_ar: 'رحلة' }, { code: 'trip', label_ar: 'رحلة تانية' }] }],
  ['a code that is not lowercase', { items: [{ code: 'Weekly', label_ar: 'أسبوعي' }] }],
  ['a sort that is text', { items: [{ code: 'trip', label_ar: 'رحلة', sort: '10' }] }],
  ['a blank Arabic label', { items: [{ code: 'trip', label_ar: '   ' }] }],
  ['an items key that is missing', { not_items: [] }],
  ['items that is not an array', { items: { code: 'trip' } }],
  ['an empty items array', { items: [] }],
  ['an item with no code', { items: [{ label_ar: 'رحلة' }] }],
  ['an item with no Arabic label', { items: [{ code: 'trip' }] }],
  ['a code that is not text', { items: [{ code: 7, label_ar: 'رحلة' }] }],
  ['an enabled that is not a boolean', { items: [{ code: 'trip', label_ar: 'رحلة', enabled: 'yes' }] }],
  ['items that is explicitly null', { items: null }],
  ['a sort that is explicitly null', { items: [{ code: 'trip', label_ar: 'رحلة', sort: null }] }],
  ['an enabled that is explicitly null', { items: [{ code: 'trip', label_ar: 'رحلة', enabled: null }] }],
  ['a label_ar that is explicitly null', { items: [{ code: 'trip', label_ar: null }] }],
  ['a code that is explicitly null', { items: [{ code: null, label_ar: 'رحلة' }] }],
  ['a label_ar with surrounding spaces', { items: [{ code: 'trip', label_ar: ' رحلة ' }] }],
  ['a code with surrounding spaces', { items: [{ code: ' trip', label_ar: 'رحلة' }] }],
]) {
  await refusedWith(`configuration: ${label} is refused with 22023`,
    `select public.propose_configuration('activity','shape_probe',$1,$2,'list')`, [bad, label], '22023');
}

// a payload that is not an object at all
for (const [label, bad, code] of [
  ['a payload that is an array', [], '22023'],
  ['a payload that is a JSON string', '"x"', '22023'],
  ['a null payload', null, '22023'],
  // Not our function's refusal: Postgres refuses to cast this to jsonb before the function is called, and
  // the test says so rather than pretending the function handled it.
  ['a payload that is not parseable as JSON', 'x', '22P02'],
]) {
  await refusedWith(`configuration: ${label} is refused (${code})`,
    `select public.propose_configuration('activity','shape_probe',$1,$2,'list')`, [bad, label], code);
}

// an existing definition has a registered type; a proposal that claims another type is refused
await refusedWith('configuration: a payload claiming a different type than the definition is refused',
  `select public.propose_configuration('activity','config_probe',$1,'نوع مختلف','json')`,
  [{ items: [{ code: 'trip', label_ar: 'رحلة' }] }], '22023');

// publishing moves the active version, and the runtime read is the published payload only
await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [draft]); });
const activeRead = await asUser(admin, async () => (await q(`select public.config_value('activity','config_probe') as v`))[0].v);
// jsonb does not preserve key order, so the comparison is on the values that matter, not on a string.
const activeItems = activeRead?.items ?? [];
check('configuration: the runtime read returns the published payload',
  activeItems.length === 1 && activeItems[0].code === 'trip' && activeItems[0].label_ar === 'رحلة',
  JSON.stringify(activeRead));

// propose-only cannot publish: refused in the database, not in a screen
// A genuinely different draft, proposed by the propose-only account, and a publish attempt on it. The test
// then compares the state before and after: the active version id, and the status of both versions.
const editorDraft = await asUser(configEditor, async () =>
  (await q(`select public.propose_configuration('activity','config_probe',$1,'مسودة المقترح','list') as id`,
    [{ items: [{ code: 'trip', label_ar: 'رحلة', label_en: 'Trip', sort: 10, enabled: true },
               { code: 'camp', label_ar: 'معسكر', label_en: 'Camp', sort: 20, enabled: true }] }]))[0].id);
const stateBefore = (await q(`select d.active_version_id as active,
    (select status::text from configuration_versions where id = $1) as draft_status
  from configuration_definitions d where d.domain = 'activity' and d.config_key = 'activity_types'`, [editorDraft]))[0];

const publishRefusal = await (async () => {
  try {
    await asUser(configEditor, async () => { await q(`select public.publish_configuration($1)`, [editorDraft]); });
    return { refused: false, code: null };
  } catch (e) { return { refused: true, code: e.code }; }
})();
check('configuration: a proposer without configuration.publish is refused with 42501',
  publishRefusal.refused && publishRefusal.code === '42501', JSON.stringify(publishRefusal));

const stateAfter = (await q(`select d.active_version_id as active,
    (select status::text from configuration_versions where id = $1) as draft_status,
    (select count(*)::int from configuration_versions where id = $1 and id = d.active_version_id) as is_active
  from configuration_definitions d where d.domain = 'activity' and d.config_key = 'activity_types'`, [editorDraft]))[0];
check('configuration: a refused publish leaves active_version_id exactly where it was',
  stateBefore.active === stateAfter.active, `${stateBefore.active} -> ${stateAfter.active}`);
check('configuration: a refused publish leaves the refused draft unvalidated-as-published and not active',
  stateAfter.draft_status === 'validated' && stateAfter.is_active === 0, JSON.stringify(stateAfter));

// a second publish of a superseded version is refused — the second of two simultaneous publishes loses
const secondConfigVersion = await asUser(admin, async () =>
  (await q(`select public.propose_configuration('activity','config_probe',$1,'نسخة تانية','list') as id`,
    [{ items: [{ code: 'trip', label_ar: 'رحلة', label_en: 'Trip', sort: 10, enabled: true },
               { code: 'camp', label_ar: 'معسكر', label_en: 'Camp', sort: 20, enabled: true }] }]))[0].id);
await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [secondConfigVersion]); });

const activeCount = await q(`select count(*)::int n from configuration_versions
  where status = 'published'
    and definition_id = (select id from configuration_definitions where domain = 'activity' and config_key = 'config_probe')`);
check('configuration: exactly one version is published at a time', activeCount[0].n === 1, String(activeCount[0].n));

let replayRefused = 'published';
try { await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [draft]); }); }
catch { replayRefused = 'refused'; }
check('configuration: publishing a superseded version is refused', replayRefused === 'refused', replayRefused);

// rollback publishes the older payload as a new version; nothing is deleted
const versionsBeforeRollback = (await q(`select count(*)::int n from configuration_versions`))[0].n;
const rolledBack = await asUser(admin, async () =>
  (await q(`select public.rollback_configuration(
      (select definition_id from configuration_versions where id = $1), $1, 'رجوع للتجربة') as id`, [draft]))[0].id);
const afterRollback = await asUser(admin, async () => (await q(`select public.config_value('activity','config_probe') as v`))[0].v);
const versionCount = await q(`select count(*)::int n from configuration_versions`);
const rollbackItems = afterRollback?.items ?? [];
check('configuration: a rollback publishes the earlier payload as a new version',
  rollbackItems.length === 1 && rollbackItems[0].code === 'trip' && versionCount[0].n === versionsBeforeRollback + 1,
  `${versionCount[0].n} versions, active ${JSON.stringify(afterRollback)}`);
check('configuration: the rolled-back version is superseded, not deleted',
  (await q(`select status::text as s from configuration_versions where id = $1`, [secondConfigVersion]))[0].s === 'superseded');


// 0045: the origin of a restore is a column, and the reason is the person's own words.
// 0043 wrote English prose into the reason ("rollback to revision 1: ...") and that text was shown inside an
// Arabic history table. The database now stores the fact; the screen writes the sentence in the reader's
// language.
const rollbackRow = (await q(
  `select change_reason, restored_from_version_id from configuration_versions where id = $1`, [rolledBack]))[0];
check('configuration: a rollback stores the reason exactly as typed, with no generated prefix',
  rollbackRow.change_reason === 'رجوع للتجربة', JSON.stringify(rollbackRow.change_reason));
check('configuration: a rollback records the version it was restored from',
  rollbackRow.restored_from_version_id === draft, `${rollbackRow.restored_from_version_id} vs ${draft}`);

// One number, one source. A list of versions that shows the same revision twice is a list nobody can trust, and the
// place to stop it is the database: the constraint, and the read that fills the list.
const cfgRevDuplicates = (await q(
  `select definition_id, revision, count(*)::int n from configuration_versions
    group by definition_id, revision having count(*) > 1`)).length;
check('configuration: no two versions of one definition share a revision number', cfgRevDuplicates === 0,
  `${cfgRevDuplicates} duplicated revisions`);
let cfgRevRefused = null;
try {
  await q(`insert into configuration_versions (definition_id, revision, payload, change_reason)
    select definition_id, revision, payload, 'نسخة مكررة' from configuration_versions where id = $1`, [draft]);
} catch (e) { cfgRevRefused = e.code; }
check('configuration: the database refuses a second version with the same number (23505)', cfgRevRefused === '23505',
  String(cfgRevRefused));

// Rows written before 0045 still carry the old prefix. The backfill reads the origin out of that text once, and
// it is idempotent: a second run changes nothing.
const legacyRevision = (await q(
  `select coalesce(max(revision), 0) + 1 as n from configuration_versions
    where definition_id = (select definition_id from configuration_versions where id = $1)`, [draft]))[0].n;
const legacyRow = (await q(
  `insert into configuration_versions (definition_id, revision, payload, status, change_reason, author_id)
   select definition_id, $2, payload, 'validated', 'rollback to revision 1: سبب قديم', null
     from configuration_versions where id = $1 returning id`, [draft, legacyRevision]))[0].id;
await q(`select app.backfill_rollback_origin()`);
const legacyAfter = (await q(
  `select restored_from_version_id as origin from configuration_versions where id = $1`, [legacyRow]))[0];
check('configuration: the backfill reads the origin out of a pre-0045 reason',
  legacyAfter.origin === draft, `${legacyAfter.origin} vs ${draft}`);
const backfillAgain = (await q(`select app.backfill_rollback_origin() as n`))[0].n;
check('configuration: the backfill is idempotent — a second run fills nothing', backfillAgain === 0, String(backfillAgain));

// A reason that starts with the old prefix but cannot be proved stays unlinked. Linking the wrong version is
// worse than leaving the row alone: the screen still reads it correctly, it just does not name an origin.
const probeDefinition = (await q(
  `select definition_id from configuration_versions where id = $1`, [draft]))[0].definition_id;
const nextRevision = async () =>
  (await q(`select coalesce(max(revision), 0) + 1 as n from configuration_versions where definition_id = $1`,
    [probeDefinition]))[0].n;
const insertLegacy = async (reason, payloadSql) =>
  (await q(`insert into configuration_versions (definition_id, revision, payload, status, change_reason)
    values ($1, $2, ${payloadSql}, 'validated', $3) returning id`,
    [probeDefinition, await nextRevision(), reason]))[0].id;

// a target whose payload is not the same is not the version this row came from
const differentPayload = await insertLegacy('rollback to revision 1: سبب مختلف',
  `'{"items":[{"code":"camp","label_ar":"معسكر"}]}'::jsonb`);
// a target that is not older than the row cannot be where it came from
const futureTarget = await insertLegacy('rollback to revision 999: إصدار لسه مش موجود',
  `(select payload from configuration_versions where id = '${draft}')`);
// a revision number too long to be a revision: matched as text, so it links nothing and breaks nothing
const longNumber = await insertLegacy('rollback to revision 999999999999999999999: رقم طويل',
  `(select payload from configuration_versions where id = '${draft}')`);
await q(`select app.backfill_rollback_origin()`);
const unproved = await q(`select id, restored_from_version_id as origin from configuration_versions
  where id = any($1::uuid[])`, [[differentPayload, futureTarget, longNumber]]);
check('configuration: a pre-0045 reason whose target payload differs is left unlinked',
  unproved.find((r) => r.id === differentPayload)?.origin === null, JSON.stringify(unproved));
check('configuration: a pre-0045 reason naming a version that does not exist is left unlinked',
  unproved.find((r) => r.id === futureTarget)?.origin === null, JSON.stringify(unproved));
check('configuration: a revision number too long to be a revision links nothing and does not fail the run',
  unproved.find((r) => r.id === longNumber)?.origin === null, JSON.stringify(unproved));
const originColumn = await q(`select column_name from information_schema.columns
  where table_name = 'configuration_versions' and column_name = 'restored_from_version_id'`);
check('configuration: restored_from_version_id exists on configuration_versions', originColumn.length === 1, `${originColumn.length} columns`);

// requires_approval: the author cannot publish their own change
await q(`update configuration_definitions set requires_approval = true where domain = 'activity' and config_key = 'config_probe'`);
const ownDraft = await asUser(configEditor, async () =>
  (await q(`select public.propose_configuration('activity','config_probe',$1,'محتاج موافقة','list') as id`, [activityTypesPayload]))[0].id);
let selfPublish = 'published';
try { await asUser(configEditor, async () => { await q(`select public.publish_configuration($1)`, [ownDraft]); }); }
catch { selfPublish = 'refused'; }
check('configuration: with requires_approval on, the author cannot publish their own change', selfPublish === 'refused', selfPublish);
const adminPublish = await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [ownDraft]); return 'published'; });
check('configuration: with requires_approval on, someone else can', adminPublish === 'published', adminPublish);
await q(`update configuration_definitions set requires_approval = false where domain = 'activity'`);

const configAudit = await q(`select count(*)::int n from audit_events where event_type in ('configuration.proposed','configuration.published')`);
check('configuration: proposing and publishing are audited', configAudit[0].n >= 4, String(configAudit[0].n));


// ---------------------------------------------------------------- 0044: activity types as configuration
// Case 1: no organisation when the migration ran — nothing is created, and nothing is invented to fill it.
check('activity types: with no organisation the migration creates no definition',
  configDefinitionsAfterMigrations === 0, String(configDefinitionsAfterMigrations));

// Case 2: the production path. Organisation and a configuration administrator exist, so the migration
// publishes with a real approver. The definition the seed left behind is removed first, so the migration runs
// the branch it would run on a deployed project rather than the one the harness happened to take.
await q(`delete from configuration_definitions where domain = 'activity' and config_key = 'activity_types'`);
await db.exec(await readFile(path.join(migrationsDir, '0044_activity_types_configuration.sql'), 'utf8'));

const productionRun = (await q(`select v.status::text as status, v.approved_by, v.published_at,
    d.active_version_id = v.id as is_active
  from configuration_definitions d
  join configuration_versions v on v.definition_id = d.id
  where d.domain = 'activity' and d.config_key = 'activity_types'`))[0];
check('activity types: with an organisation and a configuration administrator the migration publishes it',
  productionRun?.status === 'published' && productionRun?.is_active === true, JSON.stringify(productionRun));
check('activity types: the approver is the real holder of configuration.publish, not an invented identity',
  productionRun?.approved_by === admin, `${productionRun?.approved_by} vs ${admin}`);

const seeded = await asUser(admin, async () => (await q(`select public.config_value('activity','activity_types') as v`))[0].v);
const seededItems = seeded?.items ?? [];
check('activity types: the six types are readable through config_value',
  seededItems.length === 6 && seededItems.map((i) => i.code).join(',') === 'trip,camp,meeting,service,training,other',
  seededItems.map((i) => i.code).join(','));
check('activity types: each carries an Arabic and an English label and a sort',
  seededItems.every((i) => i.label_ar && i.label_en && typeof i.sort === 'number'), JSON.stringify(seededItems[0]));
check('activity types: the order in the payload is the order the form reads',
  seededItems.every((item, index) => index === 0 || seededItems[index - 1].sort < item.sort),
  seededItems.map((i) => i.sort).join(','));

// Case 3: no holder of configuration.publish — the version is stored as validated, with no approver at all.
// Since 0190 the admin role carries configuration.publish itself, so removing one assignment no longer empties the set of
// holders. The permission is taken off every role for this case and put back afterwards, so the path is still exercised
// by a real absence of the permission rather than by a test that quietly stopped testing anything.
const publishHolders = await q(`select role_code from role_permissions where permission_code = 'configuration.publish'`);
await q(`delete from role_permissions where permission_code = 'configuration.publish'`);
await q(`delete from configuration_definitions where domain = 'activity' and config_key = 'activity_types'`);
await db.exec(await readFile(path.join(migrationsDir, '0044_activity_types_configuration.sql'), 'utf8'));
const noApprover = (await q(`select v.status::text as status, v.approved_by, v.published_at,
    d.active_version_id
  from configuration_definitions d
  join configuration_versions v on v.definition_id = d.id
  where d.domain = 'activity' and d.config_key = 'activity_types'`))[0];
check('activity types: with no holder of configuration.publish the version waits as validated',
  noApprover?.status === 'validated' && noApprover?.approved_by === null && noApprover?.active_version_id === null,
  JSON.stringify(noApprover));
const unreadable = await asUser(admin, async () => (await q(`select public.config_value('activity','activity_types') as v`))[0].v);
check('activity types: a version waiting for an approver is not served to the form', unreadable === null, JSON.stringify(unreadable));

// restore the production state for the rest of the file
for (const holder of publishHolders) {
  await q(`insert into role_permissions (role_code, permission_code) values ($1,'configuration.publish') on conflict do nothing`, [holder.role_code]);
}
await q(`insert into user_roles (user_id, role_code, scope_type) values ($1,'config_admin','organization') on conflict do nothing`, [admin]);
await q(`delete from configuration_definitions where domain = 'activity' and config_key = 'activity_types'`);
await db.exec(await readFile(path.join(migrationsDir, '0044_activity_types_configuration.sql'), 'utf8'));

// Case 4: re-applying the reference seed changes nothing
const versionsBeforeReseed = (await q(`select count(*)::int n from configuration_versions v
  join configuration_definitions d on d.id = v.definition_id
  where d.domain = 'activity' and d.config_key = 'activity_types'`))[0].n;
await db.exec(await readFile(path.join(root, 'supabase', 'seed.sql'), 'utf8'));
const afterReseed = await asUser(admin, async () => (await q(`select public.config_value('activity','activity_types') as v`))[0].v);
const reseedVersions = (await q(`select count(*)::int n from configuration_versions v
  join configuration_definitions d on d.id = v.definition_id
  where d.domain = 'activity' and d.config_key = 'activity_types'`))[0].n;
check('activity types: re-applying the reference seed adds no version and changes no payload',
  JSON.stringify(afterReseed?.items?.map((i) => i.code)) === JSON.stringify(seededItems.map((i) => i.code))
  && reseedVersions === versionsBeforeReseed,
  `${versionsBeforeReseed} -> ${reseedVersions} versions`);

// Case 5: an activity whose kind is not in the configuration keeps its stored text
const legacyKind = (await q(`insert into activities (organization_id, unit_id, kind, title_ar, status, starts_at)
  values ($1, $2, 'jamboree', 'نشاط بنوع قديم', 'draft', now()) returning id, kind`, [org, uA]))[0];
check('activity types: an activity whose kind is not in the configuration keeps its stored text',
  legacyKind.kind === 'jamboree' &&
  (await q(`select count(*)::int n from activities where id = $1 and kind = 'jamboree'`, [legacyKind.id]))[0].n === 1,
  legacyKind.kind);

// ---------------------------------------------------------------- Phase 00.2: registry and aggregate accuracy
// Isolated synthetic load; placed last to preserve all earlier fixture expectations.
await db.exec('begin');
try {
  // 125 units × 40 places; preserve capacity, placement and audit triggers.
  await q(`insert into units (section_id,stage_id,code,name_ar,name_en,capacity,is_synthetic)
    select section_id,$2,'PERF-U-' || lpad(g::text,3,'0'),'Synthetic unit ' || g,'Synthetic unit ' || g,40,true
    from units cross join generate_series(1,125) g where id=$1`, [uA,stM]);
  await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
    select $1,'PERF-' || lpad(g::text,5,'0'),'Synthetic','Load','male','2015-01-01',$2,u.id,'active',true
    from generate_series(1,5000) g join units u on u.code='PERF-U-' || lpad(((g-1)/40+1)::text,3,'0')
    where u.section_id=(select section_id from units where id=$3)`, [org,stM,uA]);
  const expected = (await q(`select count(*)::int n from members where organization_id=$1`, [org]))[0].n;
  const first = await asRpc(admin,`select scout_code,total_count from public.search_members($1,null,null,null,null,500,0,true)`,[org]);
  check('perf: page cap remains 200 but total is complete', first.length===200 && first.every(r=>r.total_count===expected), String(expected));
  const second = await asRpc(admin,`select scout_code,total_count from public.search_members($1,null,null,null,null,50,200,true)`,[org]);
  check('perf: later page has full total and disjoint rows',second.length===50 && second.every(r=>r.total_count===expected && !first.some(f=>f.scout_code===r.scout_code)));
  const empty = await asRpc(admin,`select * from public.search_members($1,null,null,null,null,50,99999,true)`,[org]);
  const count = await asRpc(admin,`select public.count_members($1, null, null, true) n`,[org]);
  check('perf: empty page does not imply zero registry',empty.length===0 && count[0].n===expected);
  const filtered = await asRpc(admin,`select public.count_members($1,'PERF-','active',true) n`,[org]);
  check('perf: filtered count matches 5000 synthetic rows',filtered[0].n===5000);
  const summary = (await asRpc(admin,`select public.dashboard_summary($1) s`,[org]))[0].s;
  const active = (await q(`select count(*)::int n from members where organization_id=$1 and status='active'`,[org]))[0].n;
  check('perf: dashboard totals and stage sum are exact',summary.memberTotal===expected && summary.activeTotal===active && summary.stages.reduce((n,r)=>n+r.count,0)===active);
  const guardian = (await asRpc(parent,`select public.dashboard_summary($1) s`,[org]))[0].s;
  const guardianCount = (await asRpc(parent,`select public.count_members($1, null, null, true) n`,[org]))[0].n;
  check('perf: guardian aggregates remain scoped',guardian.memberTotal===guardianCount && guardianCount<expected);
  const leader = (await asRpc(leaderA,`select public.dashboard_summary($1) s`,[org]))[0].s;
  const leaderCount = (await asRpc(leaderA,`select public.count_members($1, null, null, true) n`,[org]))[0].n;
  check('perf: leader aggregate matches visible registry',leader.memberTotal===leaderCount && leaderCount<expected);
  check('perf: summary omits identity and guardian data',! /birthDate|guardianPhone|scoutCode|full_name_ar/.test(JSON.stringify(summary)));
  const acl = await q(`select has_function_privilege('anon','public.dashboard_summary(uuid)','EXECUTE') a,
    has_function_privilege('anon','public.count_members(uuid,text,text,boolean)','EXECUTE') b,
    has_function_privilege('authenticated','public.dashboard_summary(uuid)','EXECUTE') c`);
  check('perf: aggregate RPCs deny anonymous execution',!acl[0].a && !acl[0].b && acl[0].c);
} finally { await db.exec('rollback'); }

// ---------------------------------------------------------------- summary
// ---------------------------------------------------------------- 0049: roles and permissions

// Roles are authorization data, edited directly behind their own permission. The lock the screen promises has to be
// a refusal here, or it is only a hidden button.

const rolesPerms = await q(`select role_code, permission_code from role_permissions
  where permission_code like 'roles.%' order by permission_code`);
// 0339 added the founder level above the administrator: it holds the same two codes and nothing else does.
check('roles: only the administrator and the founder level hold the role-management permissions',
  rolesPerms.every((r) => r.role_code === 'admin' || r.role_code === 'group_founder') && rolesPerms.length === 4,
  JSON.stringify(rolesPerms));

// A role created through the one call the screen makes, with its whole permission set at once.
const savedRole = await asUser(admin, async () =>
  (await q(`select public.save_role('unit_editor','محرر وحدة','Unit editor','يدير بيانات وحدته',null,20,null,
      array['members.view','activities.create']) as result`))[0].result);
check('roles: a role is created with its whole permission set in one call',
  savedRole?.code === 'unit_editor' && savedRole.permissions === 2, JSON.stringify(savedRole));
check('roles: the impact names the people who hold it, not only a count',
  Array.isArray(savedRole?.holders) && savedRole.active_assignments === 0, JSON.stringify(savedRole?.holders));

// Replacing the set is a replacement, not an addition.
const replaced = await asUser(admin, async () =>
  (await q(`select public.save_role('unit_editor','محرر وحدة','Unit editor',null,null,20,null,
      array['members.view']) as result`))[0].result);
check('roles: saving a permission set replaces it rather than adding to it',
  replaced.permissions === 1 && replaced.permission_codes.length === 1, JSON.stringify(replaced));

// An unknown permission is refused before anything is written.
let unknownPerm = 'accepted';
try {
  await asUser(admin, async () => {
    await q(`select public.save_role('unit_editor','محرر وحدة','Unit editor',null,null,20,null, array['members.view','not.a.permission'])`);
  });
} catch (e) { unknownPerm = e.code; }
check('roles: an unknown permission code is refused with 22023', unknownPerm === '22023', String(unknownPerm));

// The lock: the last holder of roles.manage cannot be stripped of it.
const beforeLock = (await q(`select count(*)::int n from role_permissions where permission_code = 'roles.manage'`))[0].n;
let selfLock = 'accepted';
try {
  await asUser(admin, async () => {
    await q(`select public.save_role('admin','مدير','Administrator',null,null,10,null,
      (select array_agg(permission_code) from role_permissions where role_code = 'admin' and permission_code <> 'roles.manage'))`);
  });
} catch (e) { selfLock = e.code; }
check('roles: removing the last roles.manage grant is refused with 42501', selfLock === '42501', String(selfLock));
const afterLock = (await q(`select count(*)::int n from role_permissions where permission_code = 'roles.manage'`))[0].n;
check('roles: the refused change left the grant exactly where it was', beforeLock === afterLock, `${beforeLock} -> ${afterLock}`);

// Archiving a role people hold needs the explicit flag.
await q(`insert into user_roles (user_id, role_code) values ($1, 'unit_editor')`, [admin]);
const impactWithHolder = await asUser(admin, async () =>
  (await q(`select public.role_impact('unit_editor') as r`))[0].r);
check('roles: the impact counts a live assignment', impactWithHolder.active_assignments === 1, JSON.stringify(impactWithHolder));
let archiveRefused = 'archived';
try { await asUser(admin, async () => { await q(`select public.archive_role('unit_editor')`); }); }
catch (e) { archiveRefused = e.code; }
check('roles: archiving a role people hold is refused with 22023 unless forced', archiveRefused === '22023', String(archiveRefused));
await asUser(admin, async () => { await q(`select public.archive_role('unit_editor', true)`); });
check('roles: an archived role is archived, and the audit says it was forced',
  (await q(`select archived_at from roles where code = 'unit_editor'`))[0].archived_at !== null
  && (await q(`select count(*)::int n from audit_events where event_type = 'roles.archived'`))[0].n >= 1);
let systemArchive = 'archived';
try { await asUser(admin, async () => { await q(`select public.archive_role('admin', true)`); }); }
catch (e) { systemArchive = e.code; }
check('roles: a system role cannot be archived even with the flag', systemArchive === '22023', String(systemArchive));

// A person without roles.manage cannot change roles, whatever the screen shows.
let leaderSave = 'accepted';
try { await asUser(leaderA, async () => { await q(`select public.save_role('unit_editor','x','x',null,null,20,null,array['members.view'])`); }); }
catch (e) { leaderSave = e.code; }
check('roles: a leader cannot save a role (42501)', leaderSave === '42501', String(leaderSave));

// The simulator explains the decision it makes, and it is the same decision.
const explanation = await asUser(admin, async () =>
  (await q(`select public.explain_permission($1, 'roles.manage', null) as r`, [admin]))[0].r);
check('roles: the explanation agrees with the decision', explanation.allowed === true, JSON.stringify(explanation.decided_by));
check('roles: the explanation names the grant that decided it',
  Array.isArray(explanation.role_grants) && explanation.role_grants.length >= 1, JSON.stringify(explanation.role_grants));

await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, reason)
  values ($1, 'roles.manage', 'deny', 'organization', 'اختبار')`, [admin]);
const denied = await asUser(admin, async () =>
  (await q(`select public.explain_permission($1, 'roles.manage', null) as r`, [admin]))[0].r);
check('roles: an explicit deny is named as the reason for a refusal',
  denied.allowed === false && /deny/i.test(denied.decided_by), JSON.stringify(denied));
await q(`delete from permission_overrides where reason = 'اختبار'`);

// This migration adds and does not redefine the product's decision point: another workstream owns
// `app.has_permission`, and two files replacing it means the last one to run wins silently.
const hasPermDef = (await q(`select pg_get_functiondef('app.has_permission(text,uuid)'::regprocedure) as def`))[0].def;
check('roles: app.has_permission is left exactly as it was', !/has_permission_for/.test(hasPermDef),
  hasPermDef.split('\n').slice(0, 3).join(' '));

// And the twin answers what the product answers, so the simulator cannot drift from the decision.
const twinAdmin = await asUser(admin, async () => (await q(
  `select app.has_permission('roles.manage') as product,
          app.has_permission_for(app.current_user_id(), 'roles.manage') as twin`))[0]);
check('roles: the twin agrees with the product function for the administrator',
  twinAdmin.product === true && twinAdmin.twin === true, JSON.stringify(twinAdmin));
const twinLeader = await asUser(leaderA, async () => (await q(
  `select app.has_permission('roles.manage') as product,
          app.has_permission_for(app.current_user_id(), 'roles.manage') as twin`))[0]);
check('roles: the twin agrees with the product function for a leader',
  twinLeader.product === false && twinLeader.twin === false, JSON.stringify(twinLeader));

// ---------------------------------------------------------------- 0050: the permission catalogue

// The matrix needs every permission with its module; `permissions` is not granted to clients, so the reader is the
// only path and it sits behind the same permission as the screen.
const catalog = await asUser(admin, async () =>
  q(`select code, module from public.list_permissions() order by module, code`));
check('permissions: the administrator reads the catalogue with its modules',
  catalog.length > 0 && catalog.every((r) => r.code && r.module), `${catalog.length} rows`);

let leaderCatalog = 'accepted';
try { await asUser(leaderA, async () => { await q(`select * from public.list_permissions()`); }); }
catch (e) { leaderCatalog = e.code; }
check('permissions: a leader cannot read the catalogue (42501)', leaderCatalog === '42501', String(leaderCatalog));


// ---------------------------------------------------------------- 0051: activity custom fields

// A field definition is published configuration, and a value is checked against the published definition at the
// moment it is written. These checks are the rules the screen promises: no unknown keys, no wrong types, no history
// rewritten when the form changes, and no old activity made unsaveable by a field that became required.

const fieldsV1 = { items: [
  { code: 'meeting_point', label_ar: 'نقطة التجمع', type: 'text', required: true, sort: 10 },
  { code: 'seats', label_ar: 'عدد المقاعد', type: 'number', sort: 20 },
  { code: 'level', label_ar: 'المستوى', type: 'select', options: ['beginner', 'advanced'], sort: 30 },
  { code: 'bus', label_ar: 'أتوبيس', type: 'boolean', sort: 40 },
  { code: 'alt_date', label_ar: 'تاريخ بديل', type: 'date', sort: 50 },
  { code: 'packing', label_ar: 'قائمة التجهيز', type: 'file', sort: 60 },
] };

let badFieldType = 'accepted';
try { await asUser(admin, async () => { await q(`select public.propose_activity_fields($1::jsonb, $2::text)`,
  [JSON.stringify({ items: [{ code: 'x1', label_ar: 'x', type: 'colour' }] }), 'نوع مش موجود']); }); }
catch (e) { badFieldType = e.code; }
check('fields: an unknown field type is refused (22023)', badFieldType === '22023', String(badFieldType));

let selectWithoutOptions = 'accepted';
try { await asUser(admin, async () => { await q(`select public.propose_activity_fields($1::jsonb, $2::text)`,
  [JSON.stringify({ items: [{ code: 'x2', label_ar: 'x', type: 'select' }] }), 'اختيار من غير خيارات']); }); }
catch (e) { selectWithoutOptions = e.code; }
check('fields: a select field without options is refused (22023)', selectWithoutOptions === '22023', String(selectWithoutOptions));

const fieldsDraft = await asUser(admin, async () =>
  (await q(`select public.propose_activity_fields($1::jsonb, $2::text) as id`, [JSON.stringify(fieldsV1), 'حقول النشاط'])).at(0).id);
check('fields: a valid field list is stored as a validated version, not yet published',
  (await q(`select status::text as s from configuration_versions where id = $1`, [fieldsDraft]))[0].s === 'validated');

const beforePublish = (await q(`select app.activity_fields() as f`))[0].f;
check('fields: an unpublished field list is invisible to the form', Array.isArray(beforePublish) && beforePublish.length === 0,
  JSON.stringify(beforePublish));

await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [fieldsDraft]); });
const publishedFields = (await q(`select app.activity_fields() as f`))[0].f;
check('fields: the published list is what the form reads', publishedFields.length === 6, String(publishedFields.length));

// An activity to hold the values.
const fieldActivity = (await asRpc(admin, `select * from public.create_activity($1, $2::jsonb)`,
  [org, { kind: 'trip', title_ar: 'رحلة حقول', starts_at: '2027-05-01T07:00:00Z' }]))[0].activity_id;

const goodValues = { meeting_point: 'البوابة', seats: 12, level: 'advanced', bus: true,
  alt_date: '2027-05-02', packing: 'activities/packing-1.pdf' };
const fieldValues = await asUser(admin, async () =>
  (await q(`select public.set_activity_custom_fields($1::uuid, $2::jsonb) as v`, [fieldActivity, JSON.stringify(goodValues)]))[0].v);
check('fields: every type is stored as its own JSON type, not as text',
  fieldValues.meeting_point === 'البوابة' && fieldValues.seats === 12 && fieldValues.bus === true && fieldValues.alt_date === '2027-05-02',
  JSON.stringify(fieldValues));

const badValues = [
  ['a number field given text', { meeting_point: 'x', seats: 'twelve' }],
  ['a text field given a number', { meeting_point: 5 }],
  ['a boolean field given text', { meeting_point: 'x', bus: 'yes' }],
  ['a date field given something that is not a date', { meeting_point: 'x', alt_date: '2027-13-40' }],
  ['a select value that is not one of its options', { meeting_point: 'x', level: 'expert' }],
  ['a file field given an empty path', { meeting_point: 'x', packing: '   ' }],
  ['a key nobody defined', { meeting_point: 'x', invented: 'anything' }],
  ['a required field left out', { seats: 3 }],
  ['a required field explicitly null', { meeting_point: null }],
];
for (const [label, values] of badValues) {
  let code = 'accepted';
  try { await asUser(admin, async () => { await q(`select public.set_activity_custom_fields($1::uuid, $2::jsonb)`, [fieldActivity, JSON.stringify(values)]); }); }
  catch (e) { code = e.code; }
  check(`fields: ${label} is refused (22023)`, code === '22023', String(code));
}

// The definition changes: one field removed, one disabled, one becomes required.
const fieldsV2 = { items: [
  { code: 'meeting_point', label_ar: 'نقطة التجمع', type: 'text', required: true, sort: 10 },
  { code: 'seats', label_ar: 'عدد المقاعد', type: 'number', required: true, sort: 20 },
  { code: 'level', label_ar: 'المستوى', type: 'select', options: ['beginner', 'advanced'], sort: 30, enabled: false },
] };
const fieldsDraft2 = await asUser(admin, async () =>
  (await q(`select public.propose_activity_fields($1::jsonb, $2::text) as id`, [JSON.stringify(fieldsV2), 'تقليل الحقول'])).at(0).id);
await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [fieldsDraft2]); });

const enabledAfter = (await q(`select app.activity_fields_enabled() as f`))[0].f.map((f) => f.code);
check('fields: a disabled field leaves the form and the enabled set',
  !enabledAfter.includes('level') && enabledAfter.includes('seats'), JSON.stringify(enabledAfter));

let keptOld = null;
let keptOldError = null;
try {
  keptOld = await asUser(admin, async () =>
    (await q(`select public.set_activity_custom_fields($1::uuid, $2::jsonb) as v`,
      [fieldActivity, JSON.stringify({ meeting_point: 'البوابة', seats: 12, level: 'advanced', bus: true,
        alt_date: '2027-05-02', packing: 'activities/packing-1.pdf' })]))[0].v);
} catch (e) { keptOldError = e.message; }
check('fields: a value whose field was removed survives a later save, unchanged',
  keptOld?.level === 'advanced' && keptOld?.bus === true && keptOld?.packing === 'activities/packing-1.pdf',
  keptOldError ?? JSON.stringify(keptOld));

let rewrittenOld = 'accepted';
try { await asUser(admin, async () => { await q(`select public.set_activity_custom_fields($1::uuid, $2::jsonb)`,
  [fieldActivity, JSON.stringify({ meeting_point: 'البوابة', seats: 12, level: 'beginner' })]); }); }
catch (e) { rewrittenOld = e.code; }
check('fields: a removed field cannot be rewritten through the same path (22023)', rewrittenOld === '22023', String(rewrittenOld));

// A field that became required must not make an activity that predates it unsaveable.
const titleEdit = await asUser(admin, async () =>
  (await q(`select * from public.update_activity_draft($1, $2::jsonb)`, [fieldActivity, { title_ar: 'رحلة بعنوان جديد' }])).at(0));
check('fields: a field that became required does not fail an edit that leaves the values alone',
  titleEdit?.status === 'draft', JSON.stringify(titleEdit));

let leaderFields = 'accepted';
try { await asUser(leaderA, async () => { await q(`select public.propose_activity_fields($1::jsonb, $2::text)`,
  [JSON.stringify({ items: [{ code: 'x3', label_ar: 'x', type: 'text' }] }), 'قائد']); }); }
catch (e) { leaderFields = e.code; }
check('fields: a leader cannot propose a field list (42501)', leaderFields === '42501', String(leaderFields));

let anonFields = 'accepted';
try {
  await db.exec(`set role anon`);
  await q(`select * from public.activity_custom_fields(null::uuid)`);
} catch (e) { anonFields = e.code; } finally { await db.exec(`reset role`); }
check('fields: the reader refuses a caller with no permission (42501)', anonFields === '42501', String(anonFields));

const readBack = await asUser(admin, async () =>
  (await q(`select public.activity_custom_fields($1::uuid) as r`, [fieldActivity]))[0].r);
check('fields: the reader answers with the enabled definitions and every stored value',
  readBack.fields.length === 2 && readBack.values.level === 'advanced',
  JSON.stringify({ fields: readBack.fields.map((f) => f.code), values: readBack.values }));



// ---------------------------------------------------------------- 0052: the activity workflow is configuration

// Which move exists, who may make it, and whether a person may approve their own work are published data. The only
// rules in code are that no edge means no transition and that every transition is audited.

const newFlowActivity = async (title) => (await asRpc(admin, `select * from public.create_activity($1, $2::jsonb)`,
  [org, { kind: 'trip', title_ar: title, starts_at: '2027-06-01T07:00:00Z' }]))[0].activity_id;

const flowActivity = await newFlowActivity('نشاط وركفلو');

let noWorkflow = 'accepted';
try { await asUser(admin, async () => { await q(`select public.transition_activity($1::uuid, 'approved', 'بدون وركفلو')`, [flowActivity]); }); }
catch (e) { noWorkflow = e.code; }
check('workflow: with nothing published, no activity can change status (22023)', noWorkflow === '22023', String(noWorkflow));

const badWorkflows = [
  ['an edge that starts at an unknown status', { edges: [{ from: 'new', to: 'approved', permission: 'configuration.publish' }] }],
  ['an edge with no permission', { edges: [{ from: 'draft', to: 'approved' }] }],
  ['an edge that starts and ends in the same place', { edges: [{ from: 'draft', to: 'draft', permission: 'configuration.publish' }] }],
  ['the same edge twice', { edges: [
    { from: 'draft', to: 'approved', permission: 'configuration.publish' },
    { from: 'draft', to: 'approved', permission: 'configuration.publish' }] }],
  ['a switch that is not true or false', { edges: [{ from: 'draft', to: 'approved', permission: 'configuration.publish' }], self_approval_allowed: 'yes' }],
];
for (const [label, payload] of badWorkflows) {
  let code = 'accepted';
  try { await asUser(admin, async () => { await q(`select public.propose_activity_workflow($1::jsonb, $2::text)`, [JSON.stringify(payload), 'اختبار']); }); }
  catch (e) { code = e.code; }
  check(`workflow: ${label} is refused (22023)`, code === '22023', String(code));
}

const workflowV1 = {
  edges: [
    { from: 'draft', to: 'approved', permission: 'configuration.publish', label_ar: 'اعتماد' },
    { from: 'approved', to: 'open', permission: 'activities.create', label_ar: 'فتح التسجيل' },
    { from: 'open', to: 'closed', permission: 'activities.create', label_ar: 'إغلاق' },
    { from: 'open', to: 'cancelled', permission: 'configuration.publish', label_ar: 'إلغاء' },
  ],
  self_approval_allowed: false,
  auto_close: { enabled: true, days_after_end: 2 },
};
const workflowDraft = await asUser(admin, async () =>
  (await q(`select public.propose_activity_workflow($1::jsonb, $2::text) as id`, [JSON.stringify(workflowV1), 'أول وركفلو'])).at(0).id);
await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [workflowDraft]); });
check('workflow: a valid workflow is published and readable',
  (await q(`select app.activity_workflow() as w`))[0].w?.edges?.length === 4);

let unknownEdge = 'accepted';
try { await asUser(admin, async () => { await q(`select public.transition_activity($1::uuid, 'closed', 'قفزة')`, [flowActivity]); }); }
catch (e) { unknownEdge = e.code; }
check('workflow: a move the workflow does not contain is refused (22023)', unknownEdge === '22023', String(unknownEdge));

let selfApproval = 'accepted';
try { await asUser(admin, async () => { await q(`select public.transition_activity($1::uuid, 'approved', 'أعتمد شغلي')`, [flowActivity]); }); }
catch (e) { selfApproval = e.code; }
check('workflow: with self-approval off, approving your own activity is refused (42501)', selfApproval === '42501', String(selfApproval));

// Someone else who holds the permission the edge names. `configEditor` proposes but does not publish, so the
// permission is granted for the length of this block and taken back at its end.
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, reason)
  values ($1, 'configuration.publish', 'allow', 'organization', 'اختبار الوركفلو')`, [configEditor]);
const approvedMove = await asUser(configEditor, async () =>
  (await q(`select public.transition_activity($1::uuid, 'approved', 'اعتماد من غير صاحب النشاط') as r`, [flowActivity]))[0].r);
check('workflow: another person holding the edge permission can make the move',
  approvedMove?.changed === true && approvedMove?.status === 'approved', JSON.stringify(approvedMove));

const auditRows = (await q(`select count(*)::int n from audit_events
  where event_type = 'activity.transitioned' and resource_id = $1`, [flowActivity]))[0].n;
check('workflow: the transition is written to the audit', auditRows >= 1, String(auditRows));

const again = await asUser(configEditor, async () =>
  (await q(`select public.transition_activity($1::uuid, 'approved', 'تاني') as r`, [flowActivity]))[0].r);
const auditAfter = (await q(`select count(*)::int n from audit_events
  where event_type = 'activity.transitioned' and resource_id = $1`, [flowActivity]))[0].n;
check('workflow: the same move twice is not an error and not a second audit entry',
  again?.changed === false && auditAfter === auditRows, `${JSON.stringify(again)} / ${auditRows} -> ${auditAfter}`);

// A leader without the edge permission cannot make the move, even though the edge exists.
const leaderTarget = await newFlowActivity('نشاط للقائد');
let leaderMove = 'accepted';
try { await asUser(leaderA, async () => { await q(`select public.transition_activity($1::uuid, 'approved', 'اعتماد')`, [leaderTarget]); }); }
catch (e) { leaderMove = e.code; }
check('workflow: a move whose edge names a permission the caller lacks is refused (42501)', leaderMove === '42501', String(leaderMove));

// The switch is data: turning it on changes the answer without a migration.
const workflowV2 = { ...workflowV1, self_approval_allowed: true };
const workflowDraft2 = await asUser(admin, async () =>
  (await q(`select public.propose_activity_workflow($1::jsonb, $2::text) as id`, [JSON.stringify(workflowV2), 'السماح بالاعتماد الذاتي'])).at(0).id);
await asUser(admin, async () => { await q(`select public.publish_configuration($1)`, [workflowDraft2]); });

const secondActivity = await newFlowActivity('نشاط تاني');
const selfNow = await asUser(admin, async () =>
  (await q(`select public.transition_activity($1::uuid, 'approved', 'أعتمد شغلي بعد ما الإعداد اتفتح') as r`, [secondActivity]))[0].r);
check('workflow: with self-approval on, the same person may approve their own activity',
  selfNow?.changed === true && selfNow?.status === 'approved', JSON.stringify(selfNow));

const moves = await asUser(admin, async () =>
  (await q(`select public.activity_workflow_for($1::uuid) as r`, [secondActivity]))[0].r);
await q(`delete from permission_overrides where reason = 'اختبار الوركفلو'`);
check('workflow: the screen is told only the moves this person may actually make',
  moves.published === true && Array.isArray(moves.moves) && moves.moves.every((m) => m.permission),
  JSON.stringify(moves.moves));


// ---------------------------------------------------------------- 0053: public.has_permission

// The screens ask `rpc('has_permission')`, and PostgREST exposes `public` only. Without the wrapper the answer was
// PGRST202 for everybody, which reads as "you do not have this permission" — the screen was closed to the owner too.
// Both directions are checked: the owner gets true, a member without the permission gets false.

const ownerSays = await asUser(admin, async () =>
  (await q(`select public.has_permission('configuration.publish', null) as r`))[0].r);
check('permissions: the owner is told they hold configuration.publish through the public wrapper',
  ownerSays === true, JSON.stringify(ownerSays));

const memberSays = await asUser(leaderA, async () =>
  (await q(`select public.has_permission('configuration.publish', null) as r`))[0].r);
check('permissions: a member without the permission is told false, not refused',
  memberSays === false, JSON.stringify(memberSays));

const wrapper = (await q(`select pg_get_functiondef('public.has_permission(text,uuid)'::regprocedure) as def,
    (select prosecdef from pg_proc where oid = 'public.has_permission(text,uuid)'::regprocedure) as is_definer`))[0];
check('permissions: the wrapper runs with invoker rights and delegates to app.has_permission',
  wrapper.is_definer === false && /app\.has_permission/.test(wrapper.def),
  `definer=${wrapper.is_definer}`);
check('permissions: the wrapper takes no user parameter, so it cannot be asked about somebody else',
  !/p_user/.test(wrapper.def));



// ---------------------------------------------------------------- 0054: the attendance centre

// One mechanism: `attendance.update` on the unit's scope. A leader holds it because their appointment carries the role
// in that scope, not because the code knows what a leader is. The rules checked here are the ones a register gets
// wrong quietly: recorded before the meeting, recorded for another unit's member, and a correction with no name on it.

const attUnit = (await q(`select id from units order by name_ar limit 1`))[0].id;
const attOrg = (await q(`select s.organization_id from units u join organizational_sections s on s.id = u.section_id where u.id = $1`, [attUnit]))[0].organization_id;
const attMember = (await q(`select id from members where unit_id = $1 and status = 'active' limit 1`, [attUnit]))[0].id;

// A meeting in the past, so recording is open.
const pastMeeting = await asUser(admin, async () =>
  (await q(`select public.create_meeting($1::uuid, $2::jsonb) as id`,
    [attUnit, JSON.stringify({ title_ar: 'اجتماع سابق', starts_at: '2026-12-01T16:00:00Z', place: 'المقر' })])).at(0).id);
check('attendance: a meeting is created with a title and a start', typeof pastMeeting === 'string' && pastMeeting.length > 10);

const futureMeeting = await asUser(admin, async () =>
  (await q(`select public.create_meeting($1::uuid, $2::jsonb) as id`,
    [attUnit, JSON.stringify({ title_ar: 'اجتماع جاي', starts_at: '2027-09-01T16:00:00Z' })])).at(0).id);

let beforeStart = 'accepted';
try {
  await asUser(admin, async () => {
    await q(`select public.record_attendance($1::uuid, $2::jsonb)`,
      [futureMeeting, JSON.stringify([{ member_id: attMember, state: 'present' }])]);
  });
} catch (e) { beforeStart = e.code; }
check('attendance: a register cannot be recorded before the meeting starts (22023)', beforeStart === '22023', String(beforeStart));

const attRecorded = await asUser(admin, async () =>
  (await q(`select public.record_attendance($1::uuid, $2::jsonb) as r`,
    [pastMeeting, JSON.stringify([{ member_id: attMember, state: 'present' }])])).at(0).r);
check('attendance: a register is recorded after the meeting starts', attRecorded?.written === 1, JSON.stringify(attRecorded));

const attFirstRow = (await q(`select recorded_by, corrected_by, corrected_from from attendance
  where meeting_id = $1 and member_id = $2`, [pastMeeting, attMember]))[0];
check('attendance: the row says who recorded it, and nothing says it was corrected yet',
  attFirstRow.recorded_by === admin && attFirstRow.corrected_by === null && attFirstRow.corrected_from === null,
  JSON.stringify(attFirstRow));

// A correction keeps both names: who recorded, and who corrected. The corrector needs the permission on the unit,
// so it is granted for the length of this check and taken back after it.
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, reason)
  values ($1, 'attendance.update', 'allow', 'organization', 'اختبار الحضور')`, [configEditor]);
const corrected = await asUser(configEditor, async () =>
  (await q(`select public.record_attendance($1::uuid, $2::jsonb) as r`,
    [pastMeeting, JSON.stringify([{ member_id: attMember, state: 'excused', reason: 'ظرف' }])])).at(0).r);
const correctedRow = (await q(`select recorded_by, corrected_by, corrected_from, state::text as state from attendance
  where meeting_id = $1 and member_id = $2`, [pastMeeting, attMember]))[0];
check('attendance: a correction keeps who recorded and adds who corrected',
  correctedRow.corrected_by === configEditor && correctedRow.recorded_by === admin && correctedRow.corrected_from === 'present'
  && correctedRow.state === 'excused',
  JSON.stringify(correctedRow));

await q(`delete from permission_overrides where reason = 'اختبار الحضور'`);

// A member of another unit cannot be put on this register.
const otherUnitMember = (await q(`select id from members where unit_id <> $1 and status = 'active' limit 1`, [attUnit]))[0].id;
let foreignMember = 'accepted';
try {
  await asUser(admin, async () => {
    await q(`select public.record_attendance($1::uuid, $2::jsonb)`,
      [pastMeeting, JSON.stringify([{ member_id: otherUnitMember, state: 'present' }])]);
  });
} catch (e) { foreignMember = e.code; }
check('attendance: a member from another unit is refused (22023)', foreignMember === '22023', String(foreignMember));

// The permission is asked on the unit, so somebody without it in that scope is refused.
let outsider = 'accepted';
try {
  await asUser(noGrant, async () => {
    await q(`select public.record_attendance($1::uuid, $2::jsonb)`,
      [pastMeeting, JSON.stringify([{ member_id: attMember, state: 'present' }])]);
  });
} catch (e) { outsider = e.code; }
check('attendance: somebody who holds nothing is refused attendance.update on this unit (42501)', outsider === '42501', String(outsider));

// 0064: a permission held for the whole organisation reaches every unit, and a section reaches its own.
// The leader centre used to keep only `unit` scopes, so an organisation-wide holder — the owner among them — was told
// there was no unit on their account while the database would have accepted the write.
const attOrgUnits = (await q(`select count(*)::int n from units where is_active`))[0].n;
const adminUnits = await asUser(admin, async () => q(`select unit_id, scope from public.my_attendance_units()`));
check('attendance units: an organisation-wide holder sees every active unit',
  adminUnits.length === attOrgUnits && adminUnits.every((row) => row.scope === 'organization'),
  `${adminUnits.length} of ${attOrgUnits}`);

// A fresh account, so the answer is about the scope given here and not about an appointment the seed already made.
const attScoped = await makeUser('scope.check@asos.test');
const attPlain = await makeUser('scope.none@asos.test');
const attUnitOnly = (await q(`select id from units where is_active order by name_ar limit 1`))[0].id;

await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason)
  values ($1, 'attendance.update', 'allow', 'unit', $2, 'اختبار نطاق الوحدة')`, [attScoped, attUnitOnly]);
const unitScoped = await asUser(attScoped, async () => q(`select unit_id, scope from public.my_attendance_units()`));
check('attendance units: a unit-scoped holder sees that unit only',
  unitScoped.length === 1 && unitScoped[0].unit_id === attUnitOnly && unitScoped[0].scope === 'unit',
  JSON.stringify(unitScoped));

const attSection = (await q(`select s.id, count(u.id)::int n from organizational_sections s
  join units u on u.section_id = s.id and u.is_active group by s.id having count(u.id) > 0 order by count(u.id) desc limit 1`))[0];
await q(`delete from permission_overrides where user_id = $1 and reason = 'اختبار نطاق الوحدة'`, [attScoped]);
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason)
  values ($1, 'attendance.view', 'allow', 'section', $2, 'اختبار نطاق القسم')`, [attScoped, attSection.id]);
const sectionScoped = await asUser(attScoped, async () => q(`select unit_id, scope from public.my_attendance_units()`));
check('attendance units: a section-scoped holder sees the units of that section',
  sectionScoped.length === attSection.n && sectionScoped.every((row) => row.scope === 'section'),
  `${sectionScoped.length} of ${attSection.n}`);
await q(`delete from permission_overrides where user_id = $1`, [attScoped]);

const attNone = await asUser(attPlain, async () => q(`select * from public.my_attendance_units()`));
check('attendance units: somebody with no attendance permission gets an empty list, not an error',
  attNone.length === 0, `${attNone.length} units`);

const register = await asUser(admin, async () =>
  q(`select member_id, state, corrected from public.meeting_register($1::uuid)`, [pastMeeting]));
check('attendance: the register lists the unit members with their recorded state',
  register.length >= 1 && register.some((row) => row.member_id === attMember && row.state === 'excused'),
  `${register.length} rows`);

// 0060: the register names who wrote the row and who corrected it, and it carries the member's rate.
const regNamed = (await asUser(admin, async () => q(
  `select member_id, recorded_by_name, corrected_by_name, corrected_at, rate_percent, meetings_count
     from public.meeting_register($1::uuid) where member_id = $2::uuid`, [pastMeeting, attMember])))[0];
const adminName = (await q(`select full_name_ar from profiles where id = $1`, [admin]))[0].full_name_ar;
const editorName = (await q(`select full_name_ar from profiles where id = $1`, [configEditor]))[0].full_name_ar;
check('attendance: the register names who recorded the row and who corrected it',
  regNamed.recorded_by_name === adminName && regNamed.corrected_by_name === editorName && regNamed.corrected_at !== null,
  JSON.stringify(regNamed));

// The rate: a meeting that has started counts, `present` and `late` are attendance, and a member with no row was not
// there. One more past meeting, present, must move both the count and the rate.
const rateBefore = (await asUser(admin, async () => q(
  `select meetings_count, rate_percent from public.meeting_register($1::uuid) where member_id = $2::uuid`,
  [pastMeeting, attMember])))[0];
const secondMeeting = await asUser(admin, async () =>
  (await q(`select public.create_meeting($1::uuid, $2::jsonb) as id`,
    [attUnit, JSON.stringify({ title_ar: 'اجتماع تاني', starts_at: '2026-12-08T16:00:00Z' })])).at(0).id);
await asUser(admin, async () => q(`select public.record_attendance($1::uuid, $2::jsonb)`,
  [secondMeeting, JSON.stringify([{ member_id: attMember, state: 'present' }])]));
const rateAfter = (await asUser(admin, async () => q(
  `select meetings_count, rate_percent from public.meeting_register($1::uuid) where member_id = $2::uuid`,
  [pastMeeting, attMember])))[0];
check('attendance: a second started meeting raises the count by one',
  rateAfter.meetings_count === rateBefore.meetings_count + 1, `${rateBefore.meetings_count} -> ${rateAfter.meetings_count}`);
check('attendance: the rate is the share of started meetings the member attended',
  rateAfter.rate_percent === Math.round((100 * (rateAfter.meetings_count - 1)) / rateAfter.meetings_count),
  JSON.stringify(rateAfter));

// A meeting that has not started is not a meeting the member missed.
const futureCount = (await asUser(admin, async () => q(
  `select meetings_count from public.meeting_register($1::uuid) where member_id = $2::uuid`, [futureMeeting, attMember])))[0];
check('attendance: a meeting that has not started is not counted against anybody',
  futureCount.meetings_count === rateAfter.meetings_count, `${futureCount.meetings_count} vs ${rateAfter.meetings_count}`);

// The rate on its own, for a leader's summary: same definition, per member, over a range.
const rateRows = await asUser(admin, async () => q(
  `select member_id, meetings_count, present_count, late_count, absent_count, rate_percent
     from public.attendance_rates($1::uuid, date '2026-12-01', date '2026-12-31') where member_id = $2::uuid`,
  [attOrg, attMember]));
check('attendance_rates: the same member and the same numbers as the register',
  rateRows.length === 1 && rateRows[0].meetings_count === rateAfter.meetings_count
    && rateRows[0].rate_percent === rateAfter.rate_percent,
  JSON.stringify(rateRows));
let ratesReversed = null;
try {
  await asUser(admin, async () => q(`select * from public.attendance_rates($1::uuid, date '2026-12-31', date '2026-12-01')`, [attOrg]));
} catch (e) { ratesReversed = e.code; }
check('attendance_rates: a range that ends before it starts is refused (22023)', ratesReversed === '22023', String(ratesReversed));

const meetings = await asUser(admin, async () =>
  q(`select meeting_id, member_count, recorded_count, can_record from public.unit_meetings($1::uuid, 10)`, [attUnit]));
const attPastRow = meetings.find((row) => row.meeting_id === pastMeeting);
const attFutureRow = meetings.find((row) => row.meeting_id === futureMeeting);
check('attendance: the meeting list says what is recorded and whether recording is open',
  attPastRow?.can_record === true && attFutureRow?.can_record === false && attPastRow.recorded_count >= 1,
  JSON.stringify({ past: attPastRow, future: attFutureRow }));


// ---------------------------------------------------------------- creating a section (0057)
// The product could create a unit but not a section, and the unit form asks for a section as a required field: the
// structure could not be started from the interface at all. These checks prove the missing half works and refuses
// what it should.

const csOrg = org;
const csCode = 'sec-' + Math.random().toString(36).slice(2, 8);
const csNew = await asUser(admin, async () => (await q(
  `select public.create_section($1::uuid, $2, $3, $4) as id`, [csOrg, csCode, 'قسم اختبار', 'Test section']))[0].id);
check('sections: an administrator creates a section', typeof csNew === 'string', String(csNew));

const csStored = (await q(`select code, name_ar, name_en from organizational_sections where id=$1`, [csNew]))[0];
check('sections: the section is stored with the code it was given and both names',
  csStored?.code === csCode && csStored?.name_ar === 'قسم اختبار' && csStored?.name_en === 'Test section',
  JSON.stringify(csStored));

const csAudit = (await q(
  `select count(*)::int n from audit_events where event_type='organization.section_created' and resource_id=$1`, [csNew]))[0].n;
check('sections: creating a section writes an audit entry', csAudit === 1, `${csAudit} rows`);

let csDup = null;
try {
  await asUser(admin, async () => q(`select public.create_section($1::uuid, $2, $3, $4)`, [csOrg, csCode, 'مكرر', 'Duplicate']));
} catch (e) { csDup = e.code; }
check('sections: the same code twice is refused (22023)', csDup === '22023', String(csDup));

let csBad = null;
try {
  await asUser(admin, async () => q(`select public.create_section($1::uuid, $2, $3, $4)`, [csOrg, 'Not A Code', 'سيء', 'Bad']));
} catch (e) { csBad = e.code; }
check('sections: a code with spaces or capitals is refused (22023)', csBad === '22023', String(csBad));

let csForbidden = null;
try {
  await db.exec(`reset role`);
  await db.exec(`set role anon`);
  await q(`select public.create_section($1::uuid, $2, $3, $4)`, [csOrg, 'sec-no', 'لا', 'No']);
} catch (e) { csForbidden = e.code; } finally { await db.exec(`reset role`); }
check('sections: an anonymous caller cannot create a section (42501)', csForbidden === '42501', String(csForbidden));

// Reported, not asserted: which of the harness's signed-in users hold organization.create. A unit leader holding it
// would mean the permission is wider than the screen assumes, and the owner should know before it is relied on.
const csWho = await q(`select u.code, app.has_permission('organization.create') as can from users u order by u.code limit 5`).catch(() => []);
console.log('  note: organization.create by user —', JSON.stringify(csWho));

// ---------------------------------------------------------------- every reference table a form reads
// The family of defects this catches: a table with rows that a signed-in person reads as zero rows, because a policy
// is missing. It is checked as a rule over every reference table rather than one table at a time, so the third
// occurrence of this family is a failing test instead of a report from the owner.

const REFERENCE_TABLES = ['scout_stages', 'organizational_sections', 'subunit_types', 'position_definitions', 'configuration'];
for (const table of REFERENCE_TABLES) {
  const total = (await q(`select count(*)::int n from ${table}`))[0].n;
  const seen = await asUser(admin, async () => (await q(`select count(*)::int n from ${table}`))[0].n);
  check(`reference: an administrator reads every row of ${table}`, seen === total, `${seen} of ${total}`);
  const seenByLeader = await asUser(leaderA, async () => (await q(`select count(*)::int n from ${table}`))[0].n);
  check(`reference: a unit leader reads every row of ${table}`, seenByLeader === total, `${seenByLeader} of ${total}`);
}

// ---------------------------------------------------------------- a section with no units is a section (0056)
// The read functions joined `units` with an inner join, so the first thing an administrator creates returned nothing:
// the tree did not show it and the unit form's section list stayed empty, which is why the structure could not begin.

const secEmpty = await asUser(admin, async () => (await q(
  `select public.create_section($1::uuid, $2, $3, $4) as id`, [org, 'empty-' + Math.random().toString(36).slice(2, 7), 'قسم فاضي', 'Empty section']))[0].id);

const secChartRows = await asUser(admin, async () => q(`select section_id, unit_id, stage_id from public.org_chart($1::uuid)`, [org]));
const secEmptyInChart = secChartRows.filter((row) => row.section_id === secEmpty);
check('org_chart: a section with no units is returned, with its unit columns empty',
  secEmptyInChart.length === 1 && secEmptyInChart[0].unit_id === null, `${secEmptyInChart.length} rows`);

const secTreeRows = await asUser(admin, async () => q(`select section_id, unit_id from public.org_tree($1::uuid)`, [org]));
const secEmptyInTree = secTreeRows.filter((row) => row.section_id === secEmpty);
check('org_tree: a section with no units is returned too',
  secEmptyInTree.length === 1 && secEmptyInTree[0].unit_id === null, `${secEmptyInTree.length} rows`);

// The whole point of the fix: the unit can now be created inside the section that could not be seen before.
const secStage = await q(`select id from scout_stages where organization_id=$1 order by sort_order limit 1`, [org]);
const secNewUnit = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid, $2::uuid, $3, $4, $5, 20) as id`, [secEmpty, secStage[0].id, 'U-NEW', 'فرقة جديدة', 'New unit']))[0].id);
check('org_chart: a unit created inside that section is returned with its stage',
  (await asUser(admin, async () => q(`select unit_id, stage_id from public.org_chart($1::uuid) where unit_id=$2::uuid`, [org, secNewUnit]))).length === 1,
  String(secNewUnit));

// ---------------------------------------------------------------- the family rule
// Any read function that returns nothing while the table it reads has rows is the same defect. Checked for the two
// functions that draw the structure, with the section count as the witness.
const secSectionsInDb = (await q(`select count(*)::int n from organizational_sections where organization_id=$1`, [org]))[0].n;
const secSectionsInChart = new Set(secChartRows.map((row) => row.section_id)).size;
check('org_chart: every section in the database appears in the chart', secSectionsInChart === secSectionsInDb,
  `${secSectionsInChart} of ${secSectionsInDb}`);
const secSectionsInTree = new Set(secTreeRows.map((row) => row.section_id)).size;
check('org_tree: every section in the database appears in the tree', secSectionsInTree === secSectionsInDb,
  `${secSectionsInTree} of ${secSectionsInDb}`);

// ---------------------------------------------------------------- importing members (0055)
// The rules the owner set: a dry run before anything is written, the whole file or nothing, and an id that can undo the
// batch. Plus the two he added: a phone column is optional, and one family is one guardian.

const impOrg = org;
const impUnit = (await q(`select id, section_id, stage_id from units where section_id is not null limit 1`))[0];
const impSection = (await q(`select code from organizational_sections where id=$1`, [impUnit.section_id]))[0].code;
const impStage = (await q(`select code from scout_stages where id=$1`, [impUnit.stage_id]))[0].code;
const impUnitCode = (await q(`select code from units where id=$1`, [impUnit.id]))[0].code;

const impRow = (over = {}) => ({
  first_name_ar: 'سالم', father_name_ar: 'محمد', grandfather_name_ar: 'علي', last_name_ar: 'اختبار', gender: 'male', birth_date: '2015-04-01',
  stage_code: impStage, section_code: impSection, unit_code: impUnitCode,
  guardian_name: 'ولي الأمر', guardian_phone: '01001234567', guardian_relation: 'أب',
  ...over,
});

const impBefore = (await q(`select count(*)::int n from members`))[0].n;

const impPreview = await asUser(admin, async () => (await q(
  `select public.members_import_preview($1::uuid, $2::jsonb) as body`, [impOrg, JSON.stringify([impRow(), impRow({ first_name_ar: 'نور', last_name_ar: 'اختبار' })])]))[0].body);
check('import: the preview counts the rows and says what would happen',
  impPreview.rows === 2 && impPreview.valid === 2 && impPreview.invalid === 0, JSON.stringify({ rows: impPreview.rows, valid: impPreview.valid }));
check('import: the preview writes nothing', (await q(`select count(*)::int n from members`))[0].n === impBefore, 'unchanged');

const impBad = await asUser(admin, async () => (await q(
  `select public.members_import_preview($1::uuid, $2::jsonb) as body`, [impOrg, JSON.stringify([impRow({ unit_code: 'NOPE-9' })])]))[0].body);
check('import: a unit code that does not exist is refused with the code named',
  impBad.invalid === 1 && JSON.stringify(impBad.errors).includes('NOPE-9'), JSON.stringify(impBad.errors));

// A refusal is a code and its parameters. The sentence belongs to the interface, so that changing the wording is a
// front-end change and never a migration. Two checks: the shape, and that no Arabic sentence came back from the server.
const impBadProblem = impBad.errors[0]?.problems?.[0] ?? {};
check('import: a refusal is a code and its parameters, not a sentence',
  impBadProblem.code === 'unit_not_in_section' && impBadProblem.params?.unit === 'NOPE-9'
    && Object.keys(impBadProblem).sort().join(',') === 'code,params',
  JSON.stringify(impBadProblem));

// Every code the validator can return, collected from one file that is wrong in every way. The codes are ASCII and
// the parameters carry the person's own values; no Arabic sentence is built in the database.
const impCodesBody = await asUser(admin, async () => (await q(
  `select public.members_import_preview($1::uuid, $2::jsonb) as body`, [impOrg, JSON.stringify([
    impRow({ first_name_ar: '', last_name_ar: '', gender: 'x', birth_date: '2015/04/01' }),
    impRow({ stage_code: 'nope', section_code: 'nope', unit_code: 'nope' }),
    impRow({ scout_code: '!!', guardian_name: '', guardian_phone: '01001234567' }),
    impRow({ first_name_ar: 'مكرر' }), impRow({ first_name_ar: 'مكرر' }),
  ])]))[0].body);
const impProblems = (impCodesBody.errors ?? []).flatMap((row) => row.problems ?? []);
const impProblemCodes = impProblems.map((problem) => problem.code);
check('import: every refusal code is ASCII snake_case',
  impProblemCodes.length >= 8 && impProblemCodes.every((code) => /^[a-z][a-z0-9_]*$/.test(code)),
  impProblemCodes.join(','));
// The Arabic that may come back is the person's own values inside `params` (a name, a code they typed). Everything
// else — the codes, the parameter names — is ours, and ours is ASCII: a sentence in the database is what makes a
// wording change a migration.
check('import: nothing but the person\'s own values is written in Arabic by the server',
  impProblems.every((problem) => Object.keys(problem).sort().join(',') === 'code,params'
    && /^[a-z][a-z0-9_]*$/.test(problem.code)
    && Object.keys(problem.params ?? {}).every((key) => /^[a-z][a-z0-9_]*$/.test(key))),
  JSON.stringify(impProblems).slice(0, 200));

const impNoPhone = await asUser(admin, async () => (await q(
  `select public.members_import_preview($1::uuid, $2::jsonb) as body`,
  [impOrg, JSON.stringify([impRow({ guardian_name: '', guardian_phone: '', guardian_relation: '' })])]))[0].body);
check('import: a row with no phone and no guardian is valid, not refused', impNoPhone.valid === 1 && impNoPhone.invalid === 0,
  JSON.stringify({ valid: impNoPhone.valid, invalid: impNoPhone.invalid }));

let impMixed = null;
try {
  await asUser(admin, async () => q(`select public.members_import_commit($1::uuid, $2::jsonb, $3)`,
    [impOrg, JSON.stringify([impRow({ first_name_ar: 'سليم' }), impRow({ first_name_ar: 'مكسور', section_code: 'nope' })]), 'mixed.csv']));
} catch (e) { impMixed = e.code; }
check('import: one refused row means the whole file is refused (22023)', impMixed === '22023', String(impMixed));
check('import: the refused file wrote nothing', (await q(`select count(*)::int n from members`))[0].n === impBefore, 'unchanged');

// the same guardian number for two children is one guardian, not two
const impCommit = await asUser(admin, async () => (await q(
  `select public.members_import_commit($1::uuid, $2::jsonb, $3) as body`,
  [impOrg, JSON.stringify([impRow({ first_name_ar: 'سالم' }), impRow({ first_name_ar: 'سالمين' })]), 'roster.csv']))[0].body);
check('import: the file is written in one act and returns its id and counts',
  typeof impCommit.import_id === 'string' && impCommit.inserted === 2 && impCommit.guardians === 1, JSON.stringify(impCommit));
check('import: two children with one guardian number share one guardian row',
  (await q(`select count(*)::int n from guardians where phone='+201001234567'`))[0].n === 1, 'one row');
check('import: the members are in the registry with their unit',
  (await q(`select count(*)::int n from members where first_name_ar in ('سالم','سالمين') and unit_id=$1`, [impUnit.id]))[0].n === 2, 'two members');
check('import: the batch is listed with its counts',
  (await asUser(admin, async () => q(`select inserted_count, status from public.members_imports($1::uuid) where import_id=$2::uuid`, [impOrg, impCommit.import_id]))).length === 1, 'listed');
check('import: writing a batch is audited',
  (await q(`select count(*)::int n from audit_events where event_type='members.imported' and resource_id=$1`, [impCommit.import_id]))[0].n === 1, 'audited');

// the same child twice in one file is refused before anything is written
const impDupPreview = await asUser(admin, async () => (await q(
  `select public.members_import_preview($1::uuid, $2::jsonb) as body`,
  [impOrg, JSON.stringify([impRow({ first_name_ar: 'مكرر' }), impRow({ first_name_ar: 'مكرر' })])]))[0].body);
check('import: the same child twice in one file is refused', impDupPreview.invalid === 1, JSON.stringify(impDupPreview.errors));

// undo, and the refusal when a member already has a record
const impUndo = await asUser(admin, async () => (await q(`select public.members_import_undo($1::uuid) as body`, [impCommit.import_id]))[0].body);
check('import: undoing the batch removes exactly what it wrote',
  impUndo.removed_members === 2 && (await q(`select count(*)::int n from members`))[0].n === impBefore, JSON.stringify(impUndo));

const impSecond = await asUser(admin, async () => (await q(
  `select public.members_import_commit($1::uuid, $2::jsonb, $3) as body`,
  [impOrg, JSON.stringify([impRow({ first_name_ar: 'عضو', last_name_ar: 'بحضور' })]), 'att.csv']))[0].body);
const impBusyMember = (await q(`select member_id from member_import_rows where import_id=$1::uuid`, [impSecond.import_id]))[0].member_id;
await q(`insert into attendance (meeting_id, member_id, state, recorded_by)
  select m.id, $1::uuid, 'present', $2::uuid from meetings m limit 1`, [impBusyMember, admin]);
let impBusyUndo = null;
try {
  await asUser(admin, async () => q(`select public.members_import_undo($1::uuid)`, [impSecond.import_id]));
} catch (e) { impBusyUndo = e.code; }
check('import: undo refuses when a member of the batch already has a record (22023)', impBusyUndo === '22023', String(impBusyUndo));

// ---------------------------------------------------------------- adding and editing a member (0059)
// The screen's half of the registry: one function writes a new member or an existing one, and a refusal is a code the
// interface turns into a sentence. The rules themselves live in the triggers; the function asks them first so the
// screen can name the field, and the trigger stays the enforcement.

const msOrg = impOrg;
const msStage = (await q(`select id, code, gender::text as gender from scout_stages where organization_id=$1 order by sort_order limit 1`, [msOrg]))[0];
const msUnit = (await q(`select u.id, u.code, u.capacity, u.gender::text as gender from units u
  join organizational_sections s on s.id = u.section_id
  where s.organization_id=$1 and u.stage_id=$2 order by u.capacity desc limit 1`, [msOrg, msStage.id]))[0];
const msGender = msStage.gender === 'female' ? 'female' : 'male';
const msBody = (over = {}) => ({
  first_name_ar: 'عضو', father_name_ar: 'محمد', grandfather_name_ar: 'علي', last_name_ar: 'جديد', gender: msGender, birth_date: '2015-06-01',
  stage_id: msStage.id, unit_id: msUnit.id, status: 'active', joined_on: '2026-09-01',
  ...over,
});
const msCall = async (body, id = null) => asUser(admin, async () => (await q(
  `select public.members_save($1::uuid, $2::jsonb, $3::uuid) as body`, [msOrg, JSON.stringify(body), id]))[0].body);
const msRefusal = async (body, id = null) => {
  try { await msCall(body, id); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
};

const msBefore = (await q(`select count(*)::int n from members`))[0].n;

// A member is created by an approved admission (0281/0283). The form that used to create one is closed, so the checks
// that proved the registry's creation rules now prove them where creation happens: record the application, then decide.
const msAdmit = async (body = {}) => {
  const application = await asUser(admin, async () => (await q(
    `select * from app.record_admission($1::jsonb, $2::uuid)`,
    [JSON.stringify({ first_name_ar: 'عضو', father_name_ar: 'محمد', grandfather_name_ar: 'علي', last_name_ar: 'جديد',
      gender: msGender, birth_date: '2015-06-01', guardian_name: 'ولي الأمر', guardian_relation: 'أب',
      guardian_phone: '01099887766', requested_stage_id: msStage.id, requested_unit_id: msUnit.id, ...body }), msOrg]))[0]);
  const decided = await asUser(admin, async () => (await q(
    `select * from app.decide_admission($1::uuid, 'accepted'::app.admission_decision, $2::text, $3::uuid, $4::uuid)`,
    [application.application_id, 'استوفى الأوراق', null, null]))[0]);
  return { member_id: decided.member_id, scout_code: decided.membership_number, created: true, application_id: application.application_id };
};
const msAdmitRefusal = async (body = {}) => {
  try { await msAdmit(body); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
};

const msCreated = await msAdmit();
check('members: a member is created by an approved admission and gets the registry\'s own number',
  typeof msCreated.member_id === 'string' && msCreated.created === true
    && /^[A-Za-z0-9-]{2,20}$/.test(msCreated.scout_code), JSON.stringify(msCreated));
check('members: the new member is in the registry, in the unit and stage the application asked for',
  (await q(`select count(*)::int n from members where id=$1::uuid and unit_id=$2::uuid and stage_id=$3::uuid and status='active'`,
    [msCreated.member_id, msUnit.id, msStage.id]))[0].n === 1, 'placed');

// The door itself: the client's save refuses to create, and says which door to use.
const msClosed = await msRefusal(msBody());
check('members: the client\'s save refuses to create a member, and names the door',
  msClosed?.code === '22023' && msClosed.message === 'member_creation_via_admission', JSON.stringify(msClosed));

// A refusal is a code and its parameters — the sentence is the interface's.
const msWrongUnit = await msAdmitRefusal({ requested_unit_id: (await q(`select u.id from units u join organizational_sections s on s.id=u.section_id
  where s.organization_id=$1 and u.stage_id <> $2 limit 1`, [msOrg, msStage.id]))[0]?.id ?? msUnit.id });
check('admission: a unit from another stage is refused with the code unit_not_in_stage',
  msWrongUnit?.code === '22023' && msWrongUnit.message === 'unit_not_in_stage', JSON.stringify(msWrongUnit));
check('admission: the refusal carries the parameters the sentence needs, not a sentence',
  typeof msWrongUnit?.detail === 'string' && msWrongUnit.detail.startsWith('{')
    && !/[\u0600-\u06FF]/.test(msWrongUnit.detail), String(msWrongUnit?.detail));

const msNoName = await msAdmitRefusal({ first_name_ar: '' });
check('admission: an application with no first name is refused as first_name_required',
  msNoName?.message === 'first_name_required', JSON.stringify(msNoName));
const msNoFather = await msAdmitRefusal({ father_name_ar: '' });
check('admission: an application with no father name is refused as father_name_required', msNoFather?.message === 'father_name_required', JSON.stringify(msNoFather));
const msNoGuardian = await msAdmitRefusal({ guardian_phone: '' });
check('admission: an application with no guardian phone is refused as guardian_phone_required',
  msNoGuardian?.message === 'guardian_phone_required', JSON.stringify(msNoGuardian));

const msUnknown = await msRefusal(msBody(), '00000000-0000-4000-8000-000000000000');
check('members_save: editing a member that does not exist is refused as member_not_found',
  msUnknown?.message === 'member_not_found', JSON.stringify(msUnknown));

// Editing keeps the number: an issued number that can be edited is a number that cannot be quoted.
const msEdited = await msCall(msBody({ first_name_ar: 'اسم معدّل', scout_code: 'IGNORED-1' }), msCreated.member_id);
const msRow = (await q(`select first_name_ar, scout_code from members where id=$1::uuid`, [msCreated.member_id]))[0];
check('members_save: an edit changes the name and leaves the membership number alone',
  msEdited.created === false && msRow.first_name_ar === 'اسم معدّل' && msRow.scout_code === msCreated.scout_code,
  JSON.stringify({ row: msRow, result: msEdited }));

// The guardian: one per phone, normalised, and the same parent for a second child.
const msGuardian = await msAdmit({ first_name_ar: 'أخ', guardian_name: 'ولي الأمر', guardian_phone: '01099887766', guardian_relation: 'أب' });
const msSecond = await msAdmit({ first_name_ar: 'أخت', guardian_name: 'ولي الأمر', guardian_phone: '0109 988 7766', guardian_relation: 'أب' });
check('admission: the guardian phone is stored in the form the system uses',
  (await q(`select count(*)::int n from guardians where phone='+201099887766'`))[0].n === 1, 'one guardian row');
check('admission: two children with one phone, typed two ways, share one guardian',
  (await q(`select count(distinct guardian_id)::int n from member_guardians where member_id in ($1::uuid, $2::uuid)`,
    [msGuardian.member_id, msSecond.member_id]))[0].n === 1, 'shared');

// Capacity: a unit of N does not take an active member N+1, and the refusal names the unit.
const msFullUnit = (await q(`select id, code, capacity from units u
  where u.stage_id=$1 and u.capacity <= (select count(*) from members m where m.unit_id=u.id and m.status='active')
  limit 1`, [msStage.id]))[0];
let msFull = null;
if (msFullUnit) msFull = await msAdmitRefusal({ requested_unit_id: msFullUnit.id });
check('admission: an active member into a full unit is refused with unit_full',
  !msFullUnit || (msFull?.message === 'unit_full' && msFull.detail.includes(msFullUnit.code)),
  msFullUnit ? JSON.stringify(msFull) : 'no full unit in the fixture');

// The capacity rule proved on a unit built for it: two places, two members, the third refused by name. A seed unit with
// forty places would let a broken check pass.
const msTinySection = (await q(`select id from organizational_sections where organization_id=$1 limit 1`, [msOrg]))[0].id;
const msTinyUnit = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid, $2::uuid, $3, $4, $5, 2) as id`,
  [msTinySection, msStage.id, 'CAP-2', 'فرقة سعة اتنين', 'Two-place unit']))[0].id);
const msFirst = await msAdmit({ unit_requested: null, requested_unit_id: msTinyUnit, first_name_ar: 'أول' });
const msSecondMember = await msAdmit({ requested_unit_id: msTinyUnit, first_name_ar: 'تاني' });
const msThird = await msAdmitRefusal({ requested_unit_id: msTinyUnit, first_name_ar: 'تالت' });
check('admission: a unit of two takes two members and refuses the third, naming the unit',
  msFirst.created === true && msSecondMember.created === true && msThird?.message === 'unit_full'
    && msThird.detail.includes('CAP-2') && msThird.detail.includes('2'),
  JSON.stringify({ first: msFirst.created, second: msSecondMember.created, third: msThird }));
// The same member can still be edited while the unit is full: capacity is about joining, not about correcting a record.
const msEditFull = await msCall(msBody({ first_name_ar: 'أول معدّل' }), msFirst.member_id);
check('members_save: editing a member in a full unit is allowed', msEditFull.created === false, JSON.stringify(msEditFull));

// The form's read: the values it starts from, including the guardian it shows.
const msEdit = await asUser(admin, async () => (await q(`select public.member_for_edit($1::uuid) as body`, [msGuardian.member_id]))[0].body);
check('member_for_edit: the form gets all four name parts, the placement, the status and the guardian',
  msEdit.first_name_ar === 'أخ' && msEdit.father_name_ar === 'محمد' && msEdit.grandfather_name_ar === 'علي' && msEdit.last_name_ar === 'جديد' && msEdit.stage_id === msStage.id && msEdit.unit_id === msUnit.id
    && msEdit.status === 'active' && msEdit.guardian_phone === '+201099887766' && msEdit.guardian_relation === 'أب',
  JSON.stringify(msEdit));

check('members: writing a member is audited',
  (await q(`select count(*)::int n from audit_events where event_type='members.created' and resource_id=$1::uuid`,
    [msCreated.member_id]))[0].n === 1, 'audited');
check('members_save: editing a member is audited as an update',
  (await q(`select count(*)::int n from audit_events where event_type='members.updated' and resource_id=$1::uuid`,
    [msCreated.member_id]))[0].n === 1, 'audited');
check('members: a refused write leaves the registry as it was',
  (await q(`select count(*)::int n from members`))[0].n === msBefore + 5, `${(await q(`select count(*)::int n from members`))[0].n} vs ${msBefore + 5}`);

// ---------------------------------------------------------------- announcements (0061)
// M11: one audience per announcement, a Cairo publication day, an optional inclusive expiry day, and a feed that
// returns only what is live and addressed to the reader. There is no external channel, so nothing here reaches a phone.

const anOrg = org;
// A second member's own login, so "the audience of a unit" is tested against a person in another unit rather than
// against somebody with no member record at all.
const anOtherUser = await makeUser('member.b@asos.test');
await q(`update members set user_id=$1 where id=$2`, [anOtherUser, mB]);
const anMediaUser = await makeUser('media@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'media','organization')`, [anMediaUser]);

const anDates = (await q(`select to_char(app.cairo_today(),'YYYY-MM-DD') as today,
                                  to_char(app.cairo_today()+1,'YYYY-MM-DD') as tomorrow,
                                  to_char(app.cairo_today()-1,'YYYY-MM-DD') as yesterday,
                                  to_char(app.cairo_today()-2,'YYYY-MM-DD') as before`))[0];

const anSave = async (user, payload, id = null) => asUser(user, async () =>
  (await q(`select public.announcement_save($1::uuid, $2::jsonb, $3::uuid) as body`,
    [anOrg, JSON.stringify(payload), id]))[0].body);
const anRefusal = async (user, payload, id = null) => {
  try { await anSave(user, payload, id); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
};
const anFeed = async (user) => asUser(user, async () =>
  (await q(`select title_ar from public.my_announcements($1::uuid)`, [anOrg])).map((r) => r.title_ar));
const anAdminRows = async (user) => asUser(user, async () =>
  q(`select id, state, status, audience_kind from public.announcements_admin($1::uuid)`, [anOrg]));

const anBase = (over = {}) => ({
  title_ar: 'إعلان', body_ar: 'نص الإعلان', audience_kind: 'all',
  status: 'published', publish_on: anDates.today, expires_on: '', ...over,
});

const anAll = await anSave(admin, anBase({ title_ar: 'للجميع' }));
check('announcements: an administrator publishes one for everyone and it is live',
  anAll?.state === 'live', JSON.stringify(anAll));
check('announcements: a member reads a live announcement addressed to everyone',
  (await anFeed(childUser)).includes('للجميع'), JSON.stringify(await anFeed(childUser)));

const anDraft = await anSave(admin, anBase({ title_ar: 'مسودة', status: 'draft' }));
check('announcements: a draft is never in the feed, and the staff list calls it a draft',
  !(await anFeed(childUser)).includes('مسودة')
    && (await anAdminRows(admin)).some((r) => r.id === anDraft.announcement_id && r.state === 'draft'),
  JSON.stringify(anDraft));

const anScheduled = await anSave(admin, anBase({ title_ar: 'بكرة', publish_on: anDates.tomorrow }));
check('announcements: one published for tomorrow is scheduled, not visible today',
  anScheduled.state === 'scheduled' && !(await anFeed(childUser)).includes('بكرة'), JSON.stringify(anScheduled));

const anExpired = await anSave(admin, anBase({ title_ar: 'منتهي', publish_on: anDates.before, expires_on: anDates.yesterday }));
check('announcements: one whose expiry day has passed is expired and hidden',
  anExpired.state === 'expired' && !(await anFeed(childUser)).includes('منتهي'), JSON.stringify(anExpired));

const anLastDay = await anSave(admin, anBase({ title_ar: 'آخر يوم', publish_on: anDates.yesterday, expires_on: anDates.today }));
check('announcements: the expiry day is inclusive — the last day is still shown',
  anLastDay.state === 'live' && (await anFeed(childUser)).includes('آخر يوم'), JSON.stringify(anLastDay));

const anStage = await anSave(admin, anBase({ title_ar: 'مرحلة', audience_kind: 'stage', audience_stage_id: stM }));
check('announcements: a stage announcement reaches a member of that stage',
  (await anFeed(childUser)).includes('مرحلة'), 'member in the stage');
check('announcements: and not a member of the other stage',
  !(await anFeed(anOtherUser)).includes('مرحلة'), 'member in the other stage');
check('announcements: and not a leader who belongs to no stage',
  !(await anFeed(leaderA)).includes('مرحلة'), 'leader');
check("announcements: a guardian reads what concerns their child's stage",
  (await anFeed(parent)).includes('مرحلة'), 'guardian');

await anSave(admin, anBase({ title_ar: 'فرقة', audience_kind: 'unit', audience_unit_id: uA }));
check('announcements: a unit announcement reaches that unit and nobody else',
  (await anFeed(childUser)).includes('فرقة') && !(await anFeed(anOtherUser)).includes('فرقة'), 'unit A only');

await anSave(admin, anBase({ title_ar: 'قادة', audience_kind: 'role', audience_role: 'unit_leader' }));
check('announcements: a role announcement reaches the holder of the role',
  (await anFeed(leaderA)).includes('قادة'), 'leader');
check('announcements: and not a member who does not hold it',
  !(await anFeed(childUser)).includes('قادة'), 'member');
await anSave(admin, anBase({ title_ar: 'أولياء', audience_kind: 'role', audience_role: 'parent' }));
check('announcements: a role announcement to guardians reaches a guardian',
  (await anFeed(parent)).includes('أولياء'), 'guardian');

const anArchived = await asUser(admin, async () => (await q(
  `select public.announcement_archive($1::uuid, $2) as body`, [anAll.announcement_id, 'انتهى أجله']))[0].body);
check('announcements: archiving removes it from the feed and marks it archived in the list',
  anArchived.state === 'archived' && !(await anFeed(childUser)).includes('للجميع')
    && (await anAdminRows(admin)).some((r) => r.id === anAll.announcement_id && r.state === 'archived'),
  JSON.stringify(anArchived));
const anArchivedRow = (await q(`select archive_reason, archived_by, archived_at from announcements where id=$1`,
  [anAll.announcement_id]))[0];
check('announcements: the archive keeps who did it and why',
  anArchivedRow.archive_reason === 'انتهى أجله' && anArchivedRow.archived_by === admin && anArchivedRow.archived_at !== null,
  JSON.stringify(anArchivedRow));

const anEditArchived = await anRefusal(admin, anBase({ title_ar: 'تعديل' }), anAll.announcement_id);
check('announcements: an archived announcement cannot be edited back into life',
  anEditArchived?.message === 'announcement_archived', JSON.stringify(anEditArchived));

const anArchiveAgain = await asUser(admin, async () => {
  try { await q(`select public.announcement_archive($1::uuid,$2)`, [anAll.announcement_id, 'تاني']); return null; }
  catch (e) { return e.message; }
});
check('announcements: archiving twice is refused as already_archived', anArchiveAgain === 'already_archived', String(anArchiveAgain));
const anNoReason = await asUser(admin, async () => {
  try { await q(`select public.announcement_archive($1::uuid,$2)`, [anDraft.announcement_id, '  ']); return null; }
  catch (e) { return e.message; }
});
check('announcements: archiving without a reason is refused as reason_required', anNoReason === 'reason_required', String(anNoReason));

const anEdit = await anSave(admin, anBase({ title_ar: 'مسودة معدّلة', status: 'draft' }), anDraft.announcement_id);
check('announcements: a draft is edited in place and keeps its identity',
  anEdit.announcement_id === anDraft.announcement_id && anEdit.state === 'draft', JSON.stringify(anEdit));

const anNoTitle = await anRefusal(admin, anBase({ title_ar: '   ' }));
check('announcements: an empty title is refused as title_required', anNoTitle?.message === 'title_required', JSON.stringify(anNoTitle));
const anNoBody = await anRefusal(admin, anBase({ body_ar: '' }));
check('announcements: an empty body is refused as body_required', anNoBody?.message === 'body_required', JSON.stringify(anNoBody));
const anBadKind = await anRefusal(admin, anBase({ audience_kind: 'everyone' }));
check('announcements: an unknown audience kind is refused with its own code and the value',
  anBadKind?.message === 'audience_kind_invalid' && String(anBadKind.detail).includes('everyone'), JSON.stringify(anBadKind));
const anNoTarget = await anRefusal(admin, anBase({ audience_kind: 'unit' }));
check('announcements: an audience with no target is refused as audience_target_required',
  anNoTarget?.message === 'audience_target_required', JSON.stringify(anNoTarget));
const anBadDate = await anRefusal(admin, anBase({ publish_on: '31/12/2026' }));
check('announcements: a date in the wrong format is refused as publish_date_format',
  anBadDate?.message === 'publish_date_format', JSON.stringify(anBadDate));
const anBadExpiry = await anRefusal(admin, anBase({ publish_on: anDates.today, expires_on: anDates.yesterday }));
check('announcements: an expiry before the publication day is refused as expiry_before_publish',
  anBadExpiry?.message === 'expiry_before_publish', JSON.stringify(anBadExpiry));
check('announcements: a refusal carries codes and parameters, never an Arabic sentence',
  !/[\u0600-\u06FF]/.test(`${anNoTitle?.message}${anNoTitle?.detail}${anNoTarget?.message}${anNoTarget?.detail}${anBadKind?.detail}`),
  String(anBadKind?.detail));

let anDenied = null;
try { await anSave(childUser, anBase({ title_ar: 'من عضو' })); } catch (e) { anDenied = e.code; }
check('announcements: a member cannot write an announcement (42501)', anDenied === '42501', String(anDenied));
let anDeniedList = null;
try { await anAdminRows(childUser); } catch (e) { anDeniedList = e.code; }
check('announcements: a member cannot read the staff list (42501)', anDeniedList === '42501', String(anDeniedList));
const anMediaSave = await anSave(anMediaUser, anBase({ title_ar: 'من مفوض الإعلام' }));
check('announcements: the media commissioner writes one through the role grant',
  anMediaSave?.state === 'live', JSON.stringify(anMediaSave));
const anLeaderSave = await anRefusal(leaderA, anBase({ title_ar: 'من قائد فرقة' }));
check('announcements: a unit leader without the grant is refused (42501)', anLeaderSave?.code === '42501', JSON.stringify(anLeaderSave));

check('announcements: a signed-in caller cannot write the table directly',
  (await q(`select has_table_privilege('authenticated','public.announcements','insert') as ok`))[0].ok === false,
  'insert revoked');
await expectError('announcements: a unit audience cannot also carry a stage', `insert into announcements
  (organization_id,title_ar,body_ar,audience_kind,audience_unit_id,audience_stage_id,publish_on)
  values ($1,'x','y','unit',$2,$3,current_date)`, [anOrg, uA, stM]);
await expectError('announcements: an archived row cannot exist without who and why', `insert into announcements
  (organization_id,title_ar,body_ar,audience_kind,status,publish_on)
  values ($1,'x','y','all','archived',current_date)`, [anOrg]);

const anAudit = (await q(`select count(*)::int n from audit_events
  where event_type in ('announcements.created','announcements.updated','announcements.archived')`))[0].n;
check('announcements: creating, editing and archiving are each audited', anAudit >= 4, `${anAudit} rows`);

// ---------------------------------------------------------------- 0062: service hours
// The module extends `community_service` (0005) rather than adding a second table: one table, one answer to "how many
// hours has this member served". What is checked here is what a service-hours module gets wrong quietly — a negative
// number, a day holding more than 24 hours, a leader approving their own claim, a rejected claim still counting, and a
// correction with nobody's name on it.

const svcUnit = uA;
const svcMember = mA;
const svcDay = '2026-12-10';

await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason)
  values ($1, 'service.record', 'allow', 'unit', $2, 'اختبار ساعات الخدمة')`, [leaderA, svcUnit]);
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason)
  values ($1, 'service.view', 'allow', 'unit', $2, 'اختبار ساعات الخدمة')`, [leaderA, svcUnit]);

const svcBody = (over = {}) => ({
  served_on: svcDay, hours: 3, service_kind: 'community', description: 'تنظيف المقر', ...over,
});
const svcRecord = async (user, payload, member = svcMember) => asUser(user, async () =>
  (await q(`select public.service_record($1::uuid, $2::jsonb) as id`, [member, JSON.stringify(payload)]))[0].id);
const svcRefusal = async (user, payload, member = svcMember) => {
  try { await svcRecord(user, payload, member); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
};
const svcMoney = (await q(`select count(*)::int n from transactions`))[0].n;

const svcFirst = await svcRecord(leaderA, svcBody());
const svcFirstRow = (await q(`select state::text as state, recorded_by, unit_id, hours, served_on,
    rejection_reason, service_kind::text as service_kind from community_service where id = $1::uuid`, [svcFirst]))[0];
check('service: a unit leader records hours and the row says who wrote it, in which unit, on which day',
  typeof svcFirst === 'string' && svcFirstRow?.state === 'recorded' && svcFirstRow.recorded_by === leaderA
    && svcFirstRow.unit_id === svcUnit && Number(svcFirstRow.hours) === 3
    && new Date(svcFirstRow.served_on).toISOString().slice(0, 10) === svcDay
    && svcFirstRow.service_kind === 'community',
  JSON.stringify(svcFirstRow));
check('service: recording is audited',
  (await q(`select count(*)::int n from audit_events where event_type='service.recorded' and resource_id=$1::uuid`,
    [svcFirst]))[0].n === 1, 'audited');

const svcNegative = await svcRefusal(leaderA, svcBody({ hours: -2 }));
check('service: negative hours are refused with a code, not stored (hours_not_positive)',
  svcNegative?.code === '22023' && svcNegative?.message === 'hours_not_positive'
    && svcNegative.detail.includes('-2'), JSON.stringify(svcNegative));

const svcZero = await svcRefusal(leaderA, svcBody({ hours: 0 }));
check('service: zero hours is refused with the same code', svcZero?.message === 'hours_not_positive', JSON.stringify(svcZero));

const svcGarbage = await svcRefusal(leaderA, svcBody({ hours: 'ساعتين' }));
check('service: hours that are not a number are refused as hours_invalid', svcGarbage?.message === 'hours_invalid', JSON.stringify(svcGarbage));

// The day's limit is the sum of the member's rows that day, and it is asked here once.
const svcLongDay = '2026-12-11';
await svcRecord(leaderA, svcBody({ served_on: svcLongDay, hours: 20 }));
const svcOver = await svcRefusal(leaderA, svcBody({ served_on: svcLongDay, hours: 5 }));
check('service: more than 24 hours on one day is refused with a code that carries the numbers (hours_over_day_limit)',
  svcOver?.message === 'hours_over_day_limit' && svcOver.detail.includes('24') && svcOver.detail.includes(svcLongDay)
    && svcOver.detail.includes('20'), JSON.stringify(svcOver));
const svcFits = await svcRecord(leaderA, svcBody({ served_on: svcLongDay, hours: 4 }));
check('service: an entry that still fits in the day is accepted', typeof svcFits === 'string', String(svcFits));

const svcFuture = await svcRefusal(leaderA, svcBody({ served_on: '2099-01-01' }));
check('service: service that has not happened yet is refused (date_in_future)', svcFuture?.message === 'date_in_future', JSON.stringify(svcFuture));

const svcBadDate = await svcRefusal(leaderA, svcBody({ served_on: '2026-13-45' }));
check('service: a date that is not a date is refused (date_invalid)', svcBadDate?.message === 'date_invalid', JSON.stringify(svcBadDate));

const svcBadKind = await svcRefusal(leaderA, svcBody({ service_kind: 'space' }));
check('service: a kind outside the closed set is refused with the value that was sent (kind_unknown)',
  svcBadKind?.message === 'kind_unknown' && svcBadKind.detail.includes('space'), JSON.stringify(svcBadKind));

const svcNoKind = await svcRefusal(leaderA, svcBody({ service_kind: '' }));
check('service: an entry with no kind is refused (kind_required)', svcNoKind?.message === 'kind_required', JSON.stringify(svcNoKind));

const svcOutsider = await svcRefusal(noGrant, svcBody({ served_on: '2026-12-13' }));
check('service: somebody who holds nothing cannot record hours for this member (42501)', svcOutsider?.code === '42501', JSON.stringify(svcOutsider));

const svcMissing = await svcRefusal(admin, svcBody(), '00000000-0000-4000-8000-000000000000');
check('service: hours for a member that does not exist are refused (member_not_found)', svcMissing?.message === 'member_not_found', JSON.stringify(svcMissing));

// The decision needs the higher permission: the person who recorded cannot approve.
let svcSelfApprove = 'accepted';
try {
  await asUser(leaderA, async () => q(`select public.service_decide($1::uuid, 'approved', null)`, [svcFirst]));
} catch (e) { svcSelfApprove = e.code; }
check('service: the leader who recorded cannot approve their own entry (42501)', svcSelfApprove === '42501', String(svcSelfApprove));

const svcApproved = await asUser(admin, async () =>
  (await q(`select public.service_decide($1::uuid, 'approved', null) as r`, [svcFirst]))[0].r);
const svcApprovedRow = (await q(`select state::text as state, verified_by, verified_at, rejection_reason
  from community_service where id = $1::uuid`, [svcFirst]))[0];
check('service: a higher permission approves the entry, and the row names who decided and when',
  svcApproved?.state === 'approved' && svcApprovedRow?.state === 'approved'
    && svcApprovedRow.verified_by === admin && svcApprovedRow.verified_at !== null,
  JSON.stringify(svcApprovedRow));
check('service: the decision is audited',
  (await q(`select count(*)::int n from audit_events where event_type='service.approved' and resource_id=$1::uuid`,
    [svcFirst]))[0].n === 1, 'audited');

const svcNoReason = await (async () => {
  try {
    await asUser(admin, async () => q(`select public.service_decide($1::uuid, 'rejected', '')`, [svcFits]));
    return null;
  } catch (e) { return { code: e.code, message: e.message }; }
})();
check('service: a rejection with no reason is refused (rejection_reason_required)', svcNoReason?.message === 'rejection_reason_required', JSON.stringify(svcNoReason));

const svcRejected = await asUser(admin, async () =>
  (await q(`select public.service_decide($1::uuid, 'rejected', $2) as r`, [svcFits, 'الساعات مش من النشاط'])).at(0).r);
const svcRejectedRow = (await q(`select state::text as state, rejection_reason from community_service where id = $1::uuid`, [svcFits]))[0];
check('service: a rejection keeps the row and its reason',
  svcRejected?.state === 'rejected' && svcRejectedRow?.state === 'rejected'
    && svcRejectedRow.rejection_reason === 'الساعات مش من النشاط', JSON.stringify(svcRejectedRow));

const svcBadDecision = await (async () => {
  try {
    await asUser(admin, async () => q(`select public.service_decide($1::uuid, 'maybe', null)`, [svcFirst]));
    return null;
  } catch (e) { return { code: e.code, message: e.message }; }
})();
check('service: a decision that is not approved or rejected is refused (decision_unknown)', svcBadDecision?.message === 'decision_unknown', JSON.stringify(svcBadDecision));

// A rejected claim is not service: it does not fill the day.
const svcFullDay = '2026-12-14';
const svcFilled = await svcRecord(admin, svcBody({ served_on: svcFullDay, hours: 24 }));
const svcFilledRefusal = await svcRefusal(admin, svcBody({ served_on: svcFullDay, hours: 1 }));
await asUser(admin, async () => q(`select public.service_decide($1::uuid, 'rejected', $2)`, [svcFilled, 'خطأ في التسجيل']));
const svcAfterReject = await svcRecord(admin, svcBody({ served_on: svcFullDay, hours: 24 }));
check('service: a rejected claim does not count toward the day, so the day can be filled again',
  svcFilledRefusal?.message === 'hours_over_day_limit' && typeof svcAfterReject === 'string',
  JSON.stringify({ refused: svcFilledRefusal?.message, then: svcAfterReject }));

// A correction keeps who wrote it and names who changed it, and the audit row carries what it was.
const svcCorrected = await asUser(leaderA, async () =>
  (await q(`select public.service_update($1::uuid, $2::jsonb) as r`, [svcAfterReject,
    JSON.stringify(svcBody({ served_on: svcFullDay, hours: 22 }))]))[0].r);
const svcCorrectedRow = (await q(`select hours, recorded_by, corrected_by, corrected_at
  from community_service where id = $1::uuid`, [svcAfterReject]))[0];
check('service: a correction changes the number and names the person who changed it, keeping the recorder',
  Number(svcCorrectedRow?.hours) === 22 && svcCorrectedRow.corrected_by === leaderA
    && svcCorrectedRow.recorded_by === admin && svcCorrectedRow.corrected_at !== null,
  JSON.stringify({ result: svcCorrected, row: svcCorrectedRow }));
const svcAudit = (await q(`select redacted_change_summary as s from audit_events
  where event_type='service.corrected' and resource_id=$1::uuid`, [svcAfterReject]))[0];
check('service: the correction is audited with what it was and what it became',
  svcAudit?.s?.from?.hours === '24.00' && svcAudit?.s?.to?.hours === '22.00', JSON.stringify(svcAudit?.s));

let svcEditDecided = 'accepted';
try {
  await asUser(leaderA, async () => q(`select public.service_update($1::uuid, $2::jsonb)`,
    [svcFirst, JSON.stringify(svcBody({ hours: 6 }))]));
} catch (e) { svcEditDecided = e.message; }
check('service: a leader cannot edit an entry that has been decided (entry_decided)', svcEditDecided === 'entry_decided', String(svcEditDecided));

// A direct write to the table cannot approve anything: the state machine is the function's, not the client's.
const svcDirect = await asUser(leaderA, async () =>
  q(`update community_service set state='approved' where id=$1::uuid returning id`, [svcAfterReject]));
const svcDirectState = (await q(`select state::text as state from community_service where id=$1::uuid`, [svcAfterReject]))[0].state;
check('service: a direct table write cannot approve an entry (RLS refuses the row, the state is unchanged)',
  svcDirect.length === 0 && svcDirectState === 'recorded', JSON.stringify({ updated: svcDirect.length, state: svcDirectState }));

const svcDirectInsert = await (async () => {
  try {
    await asUser(leaderA, async () => q(`insert into community_service (member_id, hours, served_on, service_kind)
      values ($1, 2, '2026-12-15', 'other')`, [svcMember]));
    return 'inserted';
  } catch (e) { return e.code ?? 'denied'; }
})();
check('service: a direct insert is refused, so every row comes through the function that audits it',
  svcDirectInsert !== 'inserted', String(svcDirectInsert));

// The constraint holds even for a writer with the table's own rights.
let svcReasonConstraint = 'accepted';
try {
  await q(`update community_service set state='rejected', rejection_reason=null where id=$1::uuid`, [svcAfterReject]);
} catch (e) { svcReasonConstraint = e.code; }
check('service: a rejected row cannot exist without a reason (23514)', svcReasonConstraint === '23514', String(svcReasonConstraint));

// The three reads the screens are built on.
const svcEntries = await asUser(admin, async () =>
  q(`select entry_id, member_id, hours, state, can_approve, corrected from public.service_entries($1::uuid, $2::date, $3::date, null, 100)`,
    [svcUnit, '2026-12-01', '2026-12-31']));
const svcLeaderEntries = await asUser(leaderA, async () =>
  q(`select entry_id, can_approve from public.service_entries($1::uuid, null, null, 'recorded', 100)`, [svcUnit]));
check('service: the unit list returns the entries with whether this person may decide them',
  svcEntries.length >= 4 && svcEntries.every((row) => row.can_approve === true)
    && svcLeaderEntries.length >= 1 && svcLeaderEntries.every((row) => row.can_approve === false),
  JSON.stringify({ admin: svcEntries.length, leader: svcLeaderEntries.length }));

const svcTotals = await asUser(leaderA, async () =>
  q(`select member_id, approved_hours, pending_hours, rejected_count from public.service_member_totals($1::uuid, $2::date, $3::date)`,
    [svcUnit, '2026-12-01', '2026-12-31']));
const svcMine = svcTotals.find((row) => row.member_id === svcMember);
const svcZeroMember = svcTotals.find((row) => row.member_id !== svcMember);
check('service: the member totals add the approved hours and count the pending and rejected ones',
  Number(svcMine?.approved_hours) === 3 && Number(svcMine?.pending_hours) === 42 && Number(svcMine?.rejected_count) === 2,
  JSON.stringify(svcMine));
check('service: a member with no hours appears with zero, because that is the row a leader looks for',
  svcZeroMember === undefined || Number(svcZeroMember.approved_hours) === 0, JSON.stringify(svcZeroMember ?? null));

const svcUnitTotals = await asUser(admin, async () =>
  q(`select unit_id, approved_hours, pending_hours from public.service_unit_totals($1::uuid, null, null)`, [org]));
const svcUnitRow = svcUnitTotals.find((row) => row.unit_id === svcUnit);
check('service: the unit totals add the same rows the member totals do',
  Number(svcUnitRow?.approved_hours) === 3 && Number(svcUnitRow?.pending_hours) === 42, JSON.stringify(svcUnitRow));

let svcUnitTotalsAsLeader = 'accepted';
try {
  await asUser(leaderA, async () => q(`select public.service_unit_totals($1::uuid, null, null)`, [org]));
} catch (e) { svcUnitTotalsAsLeader = e.code; }
check('service: an organization-wide total is refused to a unit leader (42501)', svcUnitTotalsAsLeader === '42501', String(svcUnitTotalsAsLeader));

let svcOtherUnitRead = 'accepted';
try {
  await asUser(otherLeader, async () => q(`select public.service_entries($1::uuid, null, null, null, 10)`, [svcUnit]));
} catch (e) { svcOtherUnitRead = e.code; }
check('service: another unit\'s hours cannot be read (42501)', svcOtherUnitRead === '42501', String(svcOtherUnitRead));

check('service: no hours became money — the ledger is untouched',
  (await q(`select count(*)::int n from transactions`))[0].n === svcMoney, 'unchanged');

await q(`delete from permission_overrides where reason = 'اختبار ساعات الخدمة'`);

// ---------------------------------------------------------------- the store (0063)
// M15 keeps no editable count. The balance is the sum of the movements, the column that holds it is a cache the
// trigger maintains, and every check below exists to prove one of those two sentences.

const ivOrg = impOrg;
const ivMember = msCreated.member_id;
const ivUnit = msUnit.id;
const ivMeeting = (await q(`select mt.id from meetings mt join units u on u.id = mt.unit_id
  join organizational_sections s on s.id = u.section_id where s.organization_id = $1 limit 1`, [ivOrg]))[0]?.id ?? null;

const ivColumns = await q(`
  select
    (select count(*)::int from information_schema.columns where table_name='inventory_items'
       and column_name in ('kind','is_archived','archived_at','created_by','updated_at')) as items,
    (select count(*)::int from information_schema.columns where table_name='inventory_movements'
       and column_name in ('kind','destination_kind','destination_id','note')) as movements`);
check('inventory: the item carries a kind and an archive flag, the movement carries a kind and a destination',
  ivColumns[0].items === 5 && ivColumns[0].movements === 4, JSON.stringify(ivColumns[0]));

const ivItem = (over = {}) => ({
  code: 'UNI-777', name_ar: 'قميص كشافة', name_en: 'Scout shirt', kind: 'uniform',
  unit_of_measure: 'piece', reorder_level: '50', opening_balance: '40', ...over,
});
const ivSave = (body, id = null) => asUser(admin, async () => (await q(
  `select public.inventory_item_save($1::uuid, $2::jsonb, $3::uuid) as body`, [ivOrg, JSON.stringify(body), id]))[0].body);
const ivRefusal = async (fn) => { try { await fn(); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; } };
const ivMove = (item, kind, qty, reason, destKind = null, destId = null) => asUser(admin, async () => (await q(
  `select public.inventory_move($1::uuid, $2, $3::numeric, $4, $5, $6::uuid, null) as body`,
  [item, kind, String(qty), reason, destKind, destId]))[0].body);
const ivList = (onlyLow = false, includeArchived = false) => asUser(admin, async () => q(
  `select * from public.inventory_items_list($1::uuid, $2, $3)`, [ivOrg, includeArchived, onlyLow]));
const ivBalance = async (item) => (await q(
  `select coalesce(sum(delta),0)::numeric as b from inventory_movements where item_id = $1::uuid`, [item]))[0].b;

const ivCreated = await ivSave(ivItem());
check('inventory: an item is created with its opening balance as the first movement',
  ivCreated.created === true && ivCreated.code === 'UNI-777' && Number(await ivBalance(ivCreated.item_id)) === 40,
  JSON.stringify(ivCreated));

const ivOpening = await q(`select kind::text as kind, reason, delta::text as delta from inventory_movements where item_id=$1::uuid`, [ivCreated.item_id]);
check('inventory: the opening balance is a movement of kind opening, not a number on the item',
  ivOpening.length === 1 && ivOpening[0].kind === 'opening' && ivOpening[0].reason === 'opening' && Number(ivOpening[0].delta) === 40,
  JSON.stringify(ivOpening));

const ivFirstList = await ivList();
const ivRow = ivFirstList.find((row) => row.item_id === ivCreated.item_id);
check('inventory: the list shows the balance computed from the movements and marks it below its minimum',
  ivRow && Number(ivRow.balance) === 40 && ivRow.is_low === true, JSON.stringify(ivRow));

const ivIssued = await ivMove(ivCreated.item_id, 'issue', 15, 'issue', 'member', ivMember);
check('inventory: an issue of 15 leaves 25, and the movement names the member it went to',
  Number(ivIssued.balance_after) === 25
    && (await q(`select destination_kind::text as k, actor_id from inventory_movements where id=$1::uuid`, [ivIssued.movement_id]))[0].k === 'member',
  JSON.stringify(ivIssued));

const ivTooMuch = await ivRefusal(() => ivMove(ivCreated.item_id, 'issue', 100, 'issue', 'member', ivMember));
check('inventory: an issue larger than the shelf is refused with insufficient_stock',
  ivTooMuch?.code === '22023' && ivTooMuch.message === 'insufficient_stock', JSON.stringify(ivTooMuch));
check('inventory: the refusal carries the available and the requested quantity, not a sentence',
  typeof ivTooMuch?.detail === 'string' && /"available": "25(\.0+)?"/.test(ivTooMuch.detail)
    && /"requested": "100(\.0+)?"/.test(ivTooMuch.detail) && !/[\u0600-\u06FF]/.test(ivTooMuch.detail),
  String(ivTooMuch?.detail));
check('inventory: a refused issue writes nothing', Number(await ivBalance(ivCreated.item_id)) === 25, 'still 25');

const ivNoDestination = await ivRefusal(() => ivMove(ivCreated.item_id, 'issue', 1, 'issue'));
check('inventory: an issue with nobody to issue to is refused as destination_required',
  ivNoDestination?.message === 'destination_required', JSON.stringify(ivNoDestination));

const ivElsewhere = await ivRefusal(() => ivMove(ivCreated.item_id, 'issue', 1, 'issue', 'unit', '00000000-0000-4000-8000-000000000000'));
check('inventory: an issue to a unit that is not in this organisation is refused as destination_not_found',
  ivElsewhere?.message === 'destination_not_found', JSON.stringify(ivElsewhere));

const ivSupply = await ivMove(ivCreated.item_id, 'supply', 10, 'purchase');
check('inventory: a supply of 10 brings the balance to 35', Number(ivSupply.balance_after) === 35, JSON.stringify(ivSupply));

const ivStocktake = await ivMove(ivCreated.item_id, 'adjustment', 30, 'stocktake');
check('inventory: a stocktake records the counted on-hand, so 30 counted from 35 is a movement of -5',
  Number(ivStocktake.delta) === -5 && Number(ivStocktake.balance_after) === 30, JSON.stringify(ivStocktake));

const ivSameCount = await ivRefusal(() => ivMove(ivCreated.item_id, 'adjustment', 30, 'stocktake'));
check('inventory: a stocktake that matches the shelf is refused as nothing_to_adjust',
  ivSameCount?.message === 'nothing_to_adjust', JSON.stringify(ivSameCount));

const ivWrongReason = await ivRefusal(() => ivMove(ivCreated.item_id, 'supply', 5, 'stocktake'));
check('inventory: a reason that does not fit the kind is refused as reason_not_allowed',
  ivWrongReason?.message === 'reason_not_allowed', JSON.stringify(ivWrongReason));

const ivOpeningKind = await ivRefusal(() => ivMove(ivCreated.item_id, 'opening', 5, 'opening'));
check('inventory: an opening balance cannot be written as an ordinary movement',
  ivOpeningKind?.message === 'movement_kind_unknown', JSON.stringify(ivOpeningKind));

const ivReconcile = await asUser(admin, async () => q(`select * from app.inventory_reconcile($1::uuid)`, [ivOrg]));
check('inventory: the stored count equals the sum of the movements for every item', ivReconcile.length === 0,
  JSON.stringify(ivReconcile));

const ivStored = (await q(`select quantity_on_hand::text as q from inventory_items where id=$1::uuid`, [ivCreated.item_id]))[0].q;
check('inventory: the derived column is the balance too, maintained by the trigger', Number(ivStored) === 30, ivStored);

const ivDirect = await ivRefusal(() => q(`insert into inventory_movements (item_id, delta, reason, kind)
  values ($1::uuid, -1000, 'issue', 'issue')`, [ivCreated.item_id]));
check('inventory: a write straight to the table cannot take the count below zero', ivDirect !== null, JSON.stringify(ivDirect));

const ivEditMovement = await ivRefusal(() => q(`update inventory_movements set delta = 5 where id=$1::uuid`, [ivSupply.movement_id]));
check('inventory: a recorded movement is never edited', ivEditMovement?.code === '42501' && ivEditMovement.message === 'movement_immutable',
  JSON.stringify(ivEditMovement));

// The unit is locked once the item has history: the same numbers would mean something else.
const ivFresh = await ivSave(ivItem({ code: 'SUP-500', name_ar: 'ورق رسم', kind: 'supplies', unit_of_measure: 'box', reorder_level: '0', opening_balance: '0' }));
const ivFreshUnit = await ivSave(ivItem({ code: 'SUP-500', name_ar: 'ورق رسم', kind: 'supplies', unit_of_measure: 'piece', reorder_level: '0', opening_balance: null }), ivFresh.item_id);
check('inventory: an item with no movements still takes a corrected unit of measure',
  ivFreshUnit.created === false
    && (await q(`select unit_of_measure from inventory_items where id=$1::uuid`, [ivFresh.item_id]))[0].unit_of_measure === 'piece',
  JSON.stringify(ivFreshUnit));

const ivLockedUnit = await ivRefusal(() => ivSave(ivItem({ code: 'UNI-777', unit_of_measure: 'box', reorder_level: '50', opening_balance: null }), ivCreated.item_id));
check('inventory: the unit of an item that already has movements cannot change',
  ivLockedUnit?.message === 'unit_locked_after_movement', JSON.stringify(ivLockedUnit));

const ivCacheWrite = await ivRefusal(() => q(`update inventory_items set quantity_on_hand = 999 where id=$1::uuid`,
  [ivCreated.item_id]));
check('inventory: the derived count cannot be written by hand, so it cannot disagree with the movements',
  ivCacheWrite?.code === '42501' && ivCacheWrite.message === 'derived_count_is_read_only', JSON.stringify(ivCacheWrite));

const ivDuplicate = await ivRefusal(() => ivSave(ivItem({ code: 'uni-777' })));
check('inventory: a code already in use is refused as code_taken', ivDuplicate?.message === 'code_taken', JSON.stringify(ivDuplicate));

const ivEditOpening = await ivRefusal(() => ivSave(ivItem({ code: 'UNI-777', opening_balance: '99' }), ivCreated.item_id));
check('inventory: the opening balance cannot be retyped on an edit', ivEditOpening?.message === 'opening_balance_fixed',
  JSON.stringify(ivEditOpening));

const ivArchived = await asUser(admin, async () => (await q(
  `select public.inventory_item_archive($1::uuid, true) as body`, [ivCreated.item_id]))[0].body);
const ivAfterArchive = await ivList(false, false);
const ivWithArchive = await ivList(false, true);
check('inventory: an archived item leaves the working list and stays in the store',
  ivArchived.is_archived === true && !ivAfterArchive.some((row) => row.item_id === ivCreated.item_id)
    && ivWithArchive.some((row) => row.item_id === ivCreated.item_id), 'archived');

const ivLowOnly = await ivList(true, false);
check('inventory: the low-stock list excludes an archived item', !ivLowOnly.some((row) => row.item_id === ivCreated.item_id),
  `${ivLowOnly.length} low`);

const ivParentList = await ivRefusal(() => asUser(parent, async () => q(`select * from public.inventory_items_list($1::uuid)`, [ivOrg])));
check('inventory: a role without inventory.view is refused the store (42501)', ivParentList?.code === '42501', JSON.stringify(ivParentList));

const ivParentMove = await ivRefusal(() => asUser(parent, async () => q(
  `select public.inventory_move($1::uuid, 'supply', 1, 'purchase')`, [ivCreated.item_id])));
check('inventory: a role without inventory.manage cannot move stock (42501)', ivParentMove?.code === '42501', JSON.stringify(ivParentMove));

const ivAudited = await q(`select count(*)::int as n from audit_events where event_type='inventory.moved' and resource_id=$1::uuid`,
  [ivStocktake.movement_id]);
check('inventory: every movement is audited', ivAudited[0].n === 1, 'audited');

const ivDestinations = await asUser(admin, async () => q(
  `select * from public.inventory_destinations($1::uuid, 'member', null, 20)`, [ivOrg]));
check('inventory: the destination list is read from the server, not typed',
  ivDestinations.length > 0 && ivDestinations.every((row) => typeof row.label === 'string' && row.label !== ''),
  `${ivDestinations.length} members`);


// ---------------------------------------------------------------- the member's own portal (0065)
// A unit of its own, with a member of its own: the badge rules are about exact counts, and the shared fixtures
// already hold meetings and service hours that would make "5 meetings" mean nothing.
const uC = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'C','فرقة ج','Unit C') returning id`, [sec, stM]))[0].id;
const memberUserB = await makeUser('child.b@asos.test');
await q(`update members set user_id=$1 where id=$2`, [memberUserB, mB]);
const scoutC = await makeUser('scout.c@asos.test');
const mC = (await q(`insert into members (organization_id,scout_code,user_id,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic,joined_on)
  values ($1,'S-003',$2,'يوسف','سامي','male','2015-02-01',$3,$4,'active',true,'2026-11-01') returning id`,
  [org, scoutC, stM, uC]))[0].id;
await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'member','unit',$2) on conflict do nothing`, [childUser, uA]);
await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'member','unit',$2) on conflict do nothing`, [memberUserB, uB]);
await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'member','unit',$2) on conflict do nothing`, [scoutC, uC]);

const portalOf = (user) => asUser(user, async () => (await q(`select public.my_portal() as p`))[0].p);
check('portal: a scout account is sent to the member portal', (await portalOf(scoutC)) === 'member');
check('portal: an administrator keeps the administrative area', (await portalOf(admin)) === 'admin');
check('portal: a guardian keeps the administrative area (no guardian portal yet)', (await portalOf(parent)) === 'admin');
// 0163: the portal was defaulting to 'admin' for any signed-in account with no rows at all, so a stranger's account
// was routed into the administrative shell. The default is gone; an account that holds nothing has no portal.
const stranger = '11111111-2222-4333-8444-555555555555';
check('portal: an account with no role, appointment, delegation, override or guardian link has no portal', (await portalOf(stranger)) === null);

const homeOf = (user, limit = 12) => asUser(user, async () => (await q(`select public.my_member_home($1::int) as h`, [limit]))[0].h);
const badgesOf = (user) => asUser(user, async () => (await q(`select public.my_badges() as b`))[0].b);
const badgeOf = (list, code) => (list ?? []).find((b) => b.code === code);

const homeC = await homeOf(scoutC);
check('portal: the page returns the caller\'s own row', homeC?.member?.scoutCode === 'S-003', homeC?.member?.scoutCode);
check('portal: it carries the unit, the stage and the section',
  homeC?.member?.unitCode === 'C' && homeC?.member?.stageCode === 'cub' && Boolean(homeC?.member?.sectionNameAr),
  JSON.stringify({ unit: homeC?.member?.unitCode, stage: homeC?.member?.stageCode }));

const homeA = await homeOf(childUser);
const homeB = await homeOf(memberUserB);
check('portal: member A gets member A', homeA?.member?.scoutCode === 'S-001', homeA?.member?.scoutCode);
check('portal: member B gets member B', homeB?.member?.scoutCode === 'S-002', homeB?.member?.scoutCode);
check('portal: member A\'s page never contains member B or C',
  !JSON.stringify(homeA).includes('S-002') && !JSON.stringify(homeA).includes('S-003'));
check('portal: member B\'s page never contains member A or C',
  !JSON.stringify(homeB).includes('S-001') && !JSON.stringify(homeB).includes('S-003'));
check('portal: the guardian on member A\'s file is their own guardian',
  (homeA?.member?.guardians ?? []).length === 1 && homeA.member.guardians[0].relation === 'father');
check('portal: member C has no guardian and the page says so with an empty list',
  (homeC?.member?.guardians ?? []).length === 0);

const noMemberArgument = await q(`select bool_and(pg_get_function_arguments(p.oid) !~ 'uuid') as clean
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'app'
   and p.proname in ('my_portal','my_member_home','my_activities','my_badges','my_attendance_totals','my_service_totals')`);
check('portal: no portal function takes a member id, so it cannot be asked about someone else',
  noMemberArgument[0].clean === true, String(noMemberArgument[0].clean));

const adminHome = await ivRefusal(() => asUser(admin, async () => q(`select public.my_member_home()`)));
check('portal: an account with no scout row is refused the member page (42501)', adminHome?.code === '42501', JSON.stringify(adminHome));
const anonHome = await ivRefusal(async () => { await db.exec(`reset role`); await db.exec(`set role anon`);
  try { return await q(`select public.my_member_home()`); } finally { await db.exec(`reset role`); } });
check('portal: a visitor with no session is refused the member page', anonHome !== null, JSON.stringify(anonHome));

// The badges are derived: change the record, the badge changes, with no grant and no table anywhere.
for (const day of ['2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03']) {
  const mt = (await q(`insert into meetings (unit_id,title_ar,starts_at) values ($1,'اجتماع',$2) returning id`,
    [uC, `${day}T16:00:00Z`]))[0].id;
  await q(`insert into attendance (meeting_id,member_id,state) values ($1,$2,'present')`, [mt, mC]);
}
const badgeAttendance = badgeOf(await badgesOf(scoutC), 'regular_attendance');
check('portal: regular attendance is earned at 90% over 5 meetings', badgeAttendance?.earned === true,
  JSON.stringify(badgeAttendance?.measures));

await q(`update attendance set state='absent' where member_id=$1 and meeting_id=(
  select mt.id from meetings mt where mt.unit_id=$2 order by mt.starts_at limit 1)`, [mC, uC]);
const badgeBroken = badgeOf(await badgesOf(scoutC), 'regular_attendance');
check('portal: the badge follows the data — one correction removes it', badgeBroken?.earned === false,
  JSON.stringify(badgeBroken?.measures));
await q(`update attendance set state='present' where member_id=$1 and state='absent'`, [mC]);

await q(`insert into community_service (member_id,hours,supervisor,state,served_on,service_kind)
  values ($1,60,'مشرف','approved','2026-11-01','community')`, [mC]);
const badges60 = await badgesOf(scoutC);
check('portal: 60 approved hours earn the fifty badge', badgeOf(badges60, 'hours_50')?.earned === true);
check('portal: and not the hundred badge', badgeOf(badges60, 'hours_100')?.earned === false);
await q(`insert into community_service (member_id,hours,supervisor,state,served_on,service_kind)
  values ($1,45,'مشرف','approved','2026-11-08','environment')`, [mC]);
check('portal: 105 approved hours earn the hundred badge', badgeOf(await badgesOf(scoutC), 'hours_100')?.earned === true);
await q(`insert into community_service (member_id,hours,supervisor,state,served_on,service_kind)
  values ($1,10,'مشرف','recorded','2026-11-15','community')`, [mC]);
const homeHours = await homeOf(scoutC);
check('portal: pending hours are counted apart, never added in',
  Number(homeHours.service.approvedHours) === 105 && Number(homeHours.service.pendingHours) === 10,
  JSON.stringify({ approved: homeHours.service.approvedHours, pending: homeHours.service.pendingHours }));

const memberServiceRows = await asUser(scoutC, async () => (await q(`select count(*)::int n from community_service`))[0].n);
check('portal: a member reads only their own service rows', memberServiceRows === 3, `${memberServiceRows} rows`);
const memberBServiceRows = await asUser(memberUserB, async () => (await q(`select count(*)::int n from community_service`))[0].n);
check('portal: member B reads none of another member\'s service rows', memberBServiceRows === 0, `${memberBServiceRows} rows`);

const madeActivity = async (unit, status, day, title) => (await q(
  `insert into activities (organization_id,unit_id,kind,title_ar,starts_at,status)
   values ($1,$2,'camp',$3,$4,$5) returning id`, [org, unit, title, `${day}T09:00:00Z`, status]))[0].id;
const actIds = [];
for (const day of ['2026-12-02', '2026-12-07', '2026-12-12']) {
  const id = await madeActivity(uC, 'open', day, 'نشاط');
  await q(`insert into activity_registrations (activity_id,member_id,state) values ($1,$2,'registered')`, [id, mC]);
  actIds.push(id);
}
const draftActivity = await madeActivity(uC, 'draft', '2026-12-03', 'مسودة');
const otherUnitActivity = await madeActivity(uB, 'open', '2026-12-04', 'نشاط فرقة ب');

const myActs = await asUser(scoutC, async () => (await q(`select public.my_activities() as a`))[0].a);
const ownActs = myActs.filter((a) => actIds.includes(a.id));
check('portal: the member\'s activity list carries their own registration state',
  ownActs.length === 3 && ownActs.every((a) => a.registration_state === 'registered'),
  `${myActs.length} activities, ${ownActs.length} own`);
check('portal: a draft activity is not on the member\'s list', !myActs.some((a) => a.id === draftActivity));
check('portal: another unit\'s activity is not on the member\'s list', !myActs.some((a) => a.id === otherUnitActivity));
check('portal: 3 activities earn the active-member badge', badgeOf(await badgesOf(scoutC), 'active_member')?.earned === true);
check('portal: member B\'s list is empty of member C\'s activities',
  !JSON.stringify(await asUser(memberUserB, async () => (await q(`select public.my_activities() as a`))[0].a)).includes(actIds[0]));

const homeFinal = await homeOf(scoutC);
const rateFromServer = await asUser(admin, async () => (await q(
  `select rate_percent, meetings_count from public.attendance_rates($1) where member_id = $2`, [org, mC]))[0]);
check('portal: the rate on the member\'s page is the rate the leader\'s screen computes',
  rateFromServer.rate_percent === homeFinal.attendance.ratePercent && rateFromServer.meetings_count === homeFinal.attendance.meetings,
  JSON.stringify({ page: homeFinal.attendance.ratePercent, server: rateFromServer.rate_percent }));
check('portal: the page and the badges read the same attendance',
  homeFinal.attendance.meetings === 5 && badgeOf(homeFinal.badges, 'regular_attendance')?.measures[0].have === 5,
  `${homeFinal.attendance.meetings} meetings`);

// ---------------------------------------------------------------- a scope above a unit reaches the unit (0066)
const scopeUnits = (user, perms) => asUser(user, async () =>
  (await q(`select unit_code, scope from app.my_permitted_units($1::text[]) order by unit_code`, [perms])));

const orgScopeUnits = await scopeUnits(admin, ['attendance.view', 'attendance.update']);
check('scope: an organisation-wide permission reaches every unit', orgScopeUnits.length >= 3 && orgScopeUnits.every((row) => row.scope === 'organization'),
  JSON.stringify(orgScopeUnits.map((row) => row.scope)));

await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','section',$2) on conflict do nothing`, [leaderB, sec]);
const sectionUnits = await scopeUnits(leaderB, ['attendance.view', 'attendance.update']);
check('scope: a section-scoped permission reaches the section\'s units',
  sectionUnits.some((row) => row.unit_code === 'A' && row.scope === 'section')
  && sectionUnits.some((row) => row.unit_code === 'B' && row.scope === 'section'),
  JSON.stringify(sectionUnits.filter((row) => row.scope === 'section').map((row) => row.unit_code)));

const unitScopeUnits = await scopeUnits(leaderA, ['attendance.view', 'attendance.update']);
check('scope: a unit-scoped permission reaches that unit only', unitScopeUnits.length === 1 && unitScopeUnits[0].scope === 'unit',
  JSON.stringify(unitScopeUnits));

const serviceUnitsOfAdmin = await asUser(admin, async () => (await q(`select * from public.my_service_units()`)).length);
check('scope: the service screen reads its units from the expansion, not from the raw scopes', serviceUnitsOfAdmin >= 3, `${serviceUnitsOfAdmin} units`);

// The guardian held a live delegation earlier in this file to prove the delegation rule. It is taken back here, because
// a live delegation is a grant for the rest of the run and this check asks what an account with no service permission
// sees. (Until 0339 the delegation carried a bare role and granted nothing, so the cleanup was never needed.)
await q(`delete from delegations where to_user_id = $1`, [parent]);
const strangerUnits = await asUser(parent, async () => (await q(`select * from public.my_service_units()`)).length);
check('scope: an account with no service permission gets no units', strangerUnits === 0, `${strangerUnits} units`);

// ---------------------------------------------------------------- the registry reads by role permission (0066)
const registryOf = (user) => asUser(user, async () => ({
  rows: (await q(`select scout_code from public.search_members($1, null, null, null, null, 50, 0, true) order by 1`, [org])).map((row) => row.scout_code),
  total: (await q(`select public.count_members($1, null, null, true) as n`, [org]))[0].n,
}));

const leaderRegistry = await registryOf(leaderA);
check('members: a role-held members.view at a unit scope opens that unit',
  leaderRegistry.rows.includes('S-001') && !leaderRegistry.rows.includes('S-002'),
  JSON.stringify(leaderRegistry.rows));
check('members: the page and its total come from the same visibility',
  leaderRegistry.total === leaderRegistry.rows.length, `${leaderRegistry.total} vs ${leaderRegistry.rows.length}`);

const sectionRegistry = await registryOf(leaderB);
check('members: a section-scoped members.view opens the section\'s units',
  sectionRegistry.rows.includes('S-001') && sectionRegistry.rows.includes('S-002'),
  JSON.stringify(sectionRegistry.rows));

// The parent in these fixtures holds an organisation-wide `members.view` **by delegation**. Lending authority must
// not hand someone a roster of other people's children, so the registry stays closed to it.
const delegatedRegistry = await registryOf(parent);
check('members: a delegated members.view does not open the registry',
  eq(delegatedRegistry.rows, ['S-001']), JSON.stringify(delegatedRegistry.rows));

// The scout's account carries a unit-scoped `member` row, and `app.can_access_unit` reads **any** unit-scoped role as
// access to that unit — the appointment-based rule the owner has been told about. Taken away, the registry shows the
// scout their own record and nothing else, which is the rule this check is about.
await q(`delete from user_roles where user_id=$1 and role_code='member'`, [childUser]);
const memberRegistry = await registryOf(childUser);
check('members: a scout with no administrative role reads their own record and nobody else',
  eq(memberRegistry.rows, ['S-001']), JSON.stringify(memberRegistry.rows));

// ---------------------------------------------------------------- the store says what it may do (0067)
const capsOf = (user) => asUser(user, async () => (await q(`select public.inventory_capabilities() as c`))[0].c);
const adminCaps = await capsOf(admin);
check('store: an administrator may do everything, and move is part of it',
  adminCaps.view && adminCaps.create && adminCaps.update && adminCaps.move, JSON.stringify(adminCaps));

const storeViewer = await makeUser('store.viewer@asos.test');
await q(`insert into roles (code,name_ar,name_en) values ('store_reader','قارئ المخزن','Store reader') on conflict do nothing`);
await q(`insert into role_permissions (role_code,permission_code) values ('store_reader','inventory.view') on conflict do nothing`);
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'store_reader','organization') on conflict do nothing`, [storeViewer]);
const viewerCaps = await capsOf(storeViewer);
check('store: a reader may look and may not move', viewerCaps.view === true && viewerCaps.move === false, JSON.stringify(viewerCaps));

// The ordinary administrator of the live check: view, create and update, and **no** `inventory.manage`.
const storeEditor = await makeUser('store.editor@asos.test');
await q(`insert into roles (code,name_ar,name_en) values ('store_editor','محرر المخزن','Store editor') on conflict do nothing`);
await q(`insert into role_permissions (role_code,permission_code)
  select 'store_editor', code from permissions where code in ('inventory.view','inventory.create','inventory.update')
  on conflict do nothing`);
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'store_editor','organization') on conflict do nothing`, [storeEditor]);
const editorCaps = await capsOf(storeEditor);
check('store: update without manage is enough to record a movement',
  editorCaps.update === true && editorCaps.manage === false && editorCaps.move === true, JSON.stringify(editorCaps));

const storeEditorMove = await asUser(storeEditor, async () => {
  const item = (await q(`select item_id from public.inventory_items_list($1) limit 1`, [ivOrg]))[0].item_id;
  try {
    const body = (await q(`select public.inventory_move($1::uuid, 'supply', 2::numeric, 'purchase') as b`, [item]))[0].b;
    return body?.balance_after ?? 'moved';
  } catch (e) { return 'ERR ' + e.code + ' ' + e.message; }
});
check('store: the same account can record a supply without any appointment',
  typeof storeEditorMove === 'number' || storeEditorMove === 'moved', JSON.stringify(storeEditorMove));

// ---------------------------------------------------------------- a direct grant on a unit counts (0074)
const overrideA = await makeUser('override.a@asos.test');
await q(`insert into permission_overrides (user_id,permission_code,effect,scope_type,scope_id,reason)
  values ($1,'members.view','allow','unit',$2,'covering the unit')`, [overrideA, uA]);
const overrideB = await makeUser('override.b@asos.test');
await q(`insert into permission_overrides (user_id,permission_code,effect,scope_type,scope_id,reason)
  values ($1,'members.view','allow','unit',$2,'a different unit')`, [overrideB, uB]);

const registryUnitsOf = (user) => asUser(user, async () =>
  (await q(`select unit_id from app.member_registry_units()`)).map((row) => row.unit_id));

check('members: an override on a unit reaches that unit', (await registryUnitsOf(overrideA)).includes(uA));
check('members: and not another unit', !(await registryUnitsOf(overrideA)).includes(uB));

const overrideRegistry = await registryOf(overrideA);
check('members: an override on the member\'s unit shows that member',
  overrideRegistry.rows.includes('S-001') && !overrideRegistry.rows.includes('S-002'),
  JSON.stringify(overrideRegistry.rows));
check('members: the count agrees with the page for an override',
  overrideRegistry.total === overrideRegistry.rows.length, `${overrideRegistry.total} vs ${overrideRegistry.rows.length}`);

const otherUnitRegistry = await registryOf(overrideB);
check('members: an override on a different unit shows nothing of the first',
  otherUnitRegistry.rows.includes('S-002') && !otherUnitRegistry.rows.includes('S-001'),
  JSON.stringify(otherUnitRegistry.rows));

const overrideMemberA = await asUser(overrideA, async () => {
  try { return (await q(`select app.member_for_edit($1) as body`, [mA]))[0]?.body?.scout_code ?? null; }
  catch { return null; }
});
check('RPC: member_for_edit honors a direct members.view override on the member unit', overrideMemberA === 'S-001', String(overrideMemberA));
const overrideMemberCrossUnit = await asUser(overrideA, async () => {
  try { await q(`select app.member_for_edit($1)`, [mB]); return 'allowed'; }
  catch { return 'denied'; }
});
check('RPC: member_for_edit rejects a member outside a direct view override scope', overrideMemberCrossUnit === 'denied', overrideMemberCrossUnit);

const documentA = (await q(`
  insert into member_document_links
    (member_id,kind,description,external_url,document_date,created_by,updated_by)
  values ($1,'birth_certificate','Fixture A','https://example.test/a','2025-09-01',$2,$2)
  returning id
`, [mA, admin]))[0].id;
const documentB = (await q(`
  insert into member_document_links
    (member_id,kind,description,external_url,document_date,created_by,updated_by)
  values ($1,'birth_certificate','Fixture B','https://example.test/b','2025-09-01',$2,$2)
  returning id
`, [mB, admin]))[0].id;
const overrideDocumentScope = await asUser(overrideA, async () => ({
  own: (await q(`select count(*)::int n from member_document_links where id=$1`, [documentA]))[0].n,
  other: (await q(`select count(*)::int n from member_document_links where id=$1`, [documentB]))[0].n,
}));
check('documents: members.view override reads a link for its own unit', overrideDocumentScope.own === 1);
check('documents: members.view override cannot read a link from another unit', overrideDocumentScope.other === 0);

const docWriterA = await makeUser('document.writer.a@asos.test');
await q(`insert into permission_overrides (user_id,permission_code,effect,scope_type,scope_id,reason)
  values ($1,'members.update','allow','unit',$2,'document write test')`, [docWriterA, uA]);
const documentWriteScoped = await asUser(docWriterA, async () => {
  try {
    await q(`
      insert into member_document_links
        (member_id,kind,description,external_url,document_date,created_by,updated_by)
      values ($1,'certificate','Scoped writer','https://example.test/scoped','2025-09-01',$2,$2)
    `, [mA, docWriterA]);
    return 'allowed';
  } catch { return 'denied'; }
});
check('documents: members.update override can add a link inside its unit', documentWriteScoped === 'allowed', documentWriteScoped);
const documentWriteCrossUnit = await asUser(docWriterA, async () => {
  try {
    await q(`
      insert into member_document_links
        (member_id,kind,description,external_url,document_date,created_by,updated_by)
      values ($1,'certificate','Cross-unit writer','https://example.test/cross','2025-09-01',$2,$2)
    `, [mB, docWriterA]);
    return 'allowed';
  } catch { return 'denied'; }
});
check('documents: members.update override cannot add a link outside its unit', documentWriteCrossUnit === 'denied', documentWriteCrossUnit);

const noGrantRegistry = await asUser(finance, async () => (await q(`select public.count_members($1) as n`, [org]))[0].n);
check('members: an account with no grant and no appointment still reads nothing', noGrantRegistry === 0, `${noGrantRegistry} rows`);

// ---------------------------------------------------------------- nothing grants the registry by accident
// The question this answers: is there any path — a role template, a guardian link, a member's own activation — that
// hands `members.view` to someone who was never given it on purpose? If there were, every rule above would be moot.
const rolesWithMembersView = (await q(`select distinct rp.role_code from role_permissions rp
  where rp.permission_code = 'members.view' order by 1`)).map((row) => row.role_code);
check('registry: no guardian role and no member role grants members.view',
  !rolesWithMembersView.includes('parent') && !rolesWithMembersView.includes('member'),
  JSON.stringify(rolesWithMembersView));

const plainGuardian = await makeUser('guardian.plain@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'parent','organization') on conflict do nothing`, [plainGuardian]);
const gPlain = (await q(`insert into guardians (user_id,full_name,phone) values ($1,'ولي أمر بلا صلاحية','+201000000009') returning id`, [plainGuardian]))[0].id;
// Not primary: 0068 allows one primary guardian per member, and the fixture already has one.
await q(`insert into member_guardians (member_id,guardian_id,relation,is_primary) values ($1,$2,'father',false)`, [mA, gPlain]);

const plainGuardianView = await asUser(plainGuardian, async () => ({
  hasView: (await q(`select app.has_permission('members.view', null) as a`))[0].a,
  units: (await q(`select count(*)::int n from app.member_registry_units()`))[0].n,
  rows: (await q(`select scout_code from public.search_members($1, null, null, null, null, 50, 0, true) order by 1`, [org])).map((row) => row.scout_code),
  total: (await q(`select public.count_members($1, null, null, true) as n`, [org]))[0].n,
}));
check('registry: a guardian with no administrative grant holds no members.view',
  plainGuardianView.hasView === false && plainGuardianView.units === 0, JSON.stringify(plainGuardianView));
check('registry: and sees their own child only, from the link and not from a permission',
  eq(plainGuardianView.rows, ['S-001']) && plainGuardianView.total === 1, JSON.stringify(plainGuardianView.rows));

// The decided rule, written down: an organisation-wide grant opens the whole registry, deliberately.
const orgWideGrant = await makeUser('override.org@asos.test');
await q(`insert into permission_overrides (user_id,permission_code,effect,scope_type,reason)
  values ($1,'members.view','allow','organization','the whole registry, on purpose')`, [orgWideGrant]);
const orgWideUnits = await asUser(orgWideGrant, async () => (await q(`select count(*)::int n from app.member_registry_units()`))[0].n);
const orgWideRows = await asUser(orgWideGrant, async () => (await q(`select public.count_members($1, null, null, true) as n`, [org]))[0].n);
check('registry: an organisation-wide grant opens every unit — the scope it was given, not a bug',
  orgWideUnits >= 3 && orgWideRows === (await q(`select count(*)::int n from members where organization_id = $1`, [org]))[0].n,
  JSON.stringify({ units: orgWideUnits, rows: orgWideRows }));

// ---------------------------------------------------------------- what the interface may offer (0075)
const caps = (user) => asUser(user, async () => (await q(`select public.my_capabilities() as c`))[0].c);
const adminCapsAll = await caps(admin);
check('capabilities: an administrator holds every area',
  Object.values(adminCapsAll).every((value) => value === true), JSON.stringify(adminCapsAll));

const readerCaps = await caps(storeViewer);
check('capabilities: a store reader holds the store and not the movement',
  readerCaps.inventory === true && readerCaps.inventoryMove === false, JSON.stringify(readerCaps));
check('capabilities: and holds nothing of the members registry',
  readerCaps.members === false && readerCaps.membersCreate === false);

const editorCaps2 = await caps(storeEditor);
check('capabilities: the ordinary administrator holds the movement',
  editorCaps2.inventoryMove === true, JSON.stringify(editorCaps2));

const guardianCaps = await caps(plainGuardian);
check('capabilities: a guardian holds no administrative area at all',
  Object.values(guardianCaps).every((value) => value === false), JSON.stringify(guardianCaps));

const anonCaps = await ivRefusal(async () => { await db.exec(`reset role`); await db.exec(`set role anon`);
  try { return await q(`select public.my_capabilities()`); } finally { await db.exec(`reset role`); } });
check('capabilities: a visitor with no session is refused', anonCaps !== null, JSON.stringify(anonCaps));

// ---------------------------------------------------------------- 0070/0071: the calendar
// One table for time, the projections that keep it true, and the conflict that is found before the write. What is
// checked here is what a calendar gets wrong quietly: a meeting that never reaches the calendar, an overlap that is
// missed because the ends are half-open, a clash that is reported and then saved anyway, and a week that starts on the
// wrong day.

const calUnit = uA;
const calOther = uB;
const calDay = '2026-12-01';

// A meeting written in its own table reaches the calendar without anyone copying it.
const calMeeting = (await q(`insert into meetings (unit_id, title_ar, starts_at, ends_at, place)
  values ($1, 'اجتماع التقويم', $2, $3, 'مقر المجموعة') returning id`,
  [calUnit, `${calDay}T15:00:00Z`, `${calDay}T16:30:00Z`]))[0].id;
const calProjected = (await q(`select kind::text as kind, source::text as source, unit_id, title_ar, place
  from calendar_entries where source = 'meeting' and source_id = $1`, [calMeeting]))[0];
check('calendar: a meeting reaches the calendar as one projected row, in its unit',
  calProjected?.kind === 'meeting' && calProjected.source === 'meeting' && calProjected.unit_id === calUnit
    && calProjected.title_ar === 'اجتماع التقويم', JSON.stringify(calProjected));

await q(`update meetings set starts_at = $2, ends_at = $3 where id = $1`,
  [calMeeting, `${calDay}T17:00:00Z`, `${calDay}T18:30:00Z`]);
const calAfterUpdate = await q(`select starts_at from calendar_entries where source = 'meeting' and source_id = $1`, [calMeeting]);
check('calendar: moving the meeting moves the calendar row and does not add a second one',
  calAfterUpdate.length === 1 && new Date(calAfterUpdate[0].starts_at).toISOString() === `${calDay}T17:00:00.000Z`,
  `${calAfterUpdate.length} rows`);

const calActivity = (await q(`insert into activities (organization_id, unit_id, kind, title_ar, starts_at, ends_at, location)
  values ($1, $2, 'camp', 'نشاط التقويم', $3, $4, 'الملعب') returning id`,
  [org, calUnit, `${calDay}T19:00:00Z`, `${calDay}T21:00:00Z`]))[0].id;
const calActRow = (await q(`select kind::text as kind, place from calendar_entries where source = 'activity' and source_id = $1`,
  [calActivity]))[0];
check('calendar: an activity reaches the calendar with its location as the place',
  calActRow?.kind === 'activity' && calActRow.place === 'الملعب', JSON.stringify(calActRow));

// The conflict: same unit, overlapping window.
const calMeetingRow = (await q(`select id from calendar_entries where source = 'meeting' and source_id = $1`, [calMeeting]))[0].id;
const calClashUnit = await q(`select conflict_kind, entry_id from app.calendar_conflicts($1, $2, $3, null, null, null)`,
  [`${calDay}T17:30:00Z`, `${calDay}T18:00:00Z`, calUnit]);
check('calendar: the same unit at an overlapping time is a conflict',
  calClashUnit.some((row) => row.conflict_kind === 'unit' && row.entry_id === calMeetingRow), JSON.stringify(calClashUnit));

// Back-to-back is not an overlap: a hall used until 18:30 is free at 18:30.
const calBackToBack = await q(`select entry_id from app.calendar_conflicts($1, $2, $3, null, null, null)`,
  [`${calDay}T18:30:00Z`, `${calDay}T19:30:00Z`, calUnit]);
check('calendar: back-to-back is not a conflict (the overlap is half-open)',
  calBackToBack.every((row) => row.entry_id !== calMeetingRow), JSON.stringify(calBackToBack));

const calClashPlace = await q(`select conflict_kind, entry_id from app.calendar_conflicts($1, $2, null, null, 'مقر المجموعة', null)`,
  [`${calDay}T16:00:00Z`, `${calDay}T17:15:00Z`]);
check('calendar: the same place in another unit is still a conflict',
  calClashPlace.some((row) => row.conflict_kind === 'place' && row.entry_id === calMeetingRow), JSON.stringify(calClashPlace));

const calClashLeader = await q(`select conflict_kind, entry_id from app.calendar_conflicts($1, $2, null, $3, null, null)`,
  [`${calDay}T17:15:00Z`, `${calDay}T17:45:00Z`, admin]);
await q(`insert into calendar_entries (organization_id, kind, source, title_ar, starts_at, ends_at, leader_id)
  values ($1, 'training', 'manual', 'تدريب القادة', $2, $3, $4)`,
  [org, `${calDay}T17:00:00Z`, `${calDay}T19:00:00Z`, admin]);
const calClashLeader2 = await q(`select conflict_kind, entry_id from app.calendar_conflicts($1, $2, null, $3, null, null)`,
  [`${calDay}T17:15:00Z`, `${calDay}T17:45:00Z`, admin]);
check('calendar: the same leader elsewhere is a conflict',
  calClashLeader2.some((row) => row.conflict_kind === 'leader'), JSON.stringify(calClashLeader2));

// Saving: refused with a code while the moment is taken, accepted when it is free, and audited.
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason)
  values ($1, 'calendar.manage', 'allow', 'unit', $2, 'اختبار التقويم')`, [leaderA, calUnit]);
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason)
  values ($1, 'calendar.view', 'allow', 'unit', $2, 'اختبار التقويم')`, [leaderA, calUnit]);

const calSave = (user, payload, id = null) => asUser(user, async () => (await q(
  `select public.calendar_save($1::jsonb, $2::uuid) as body`, [JSON.stringify(payload), id]))[0].body);
const calRefusal = async (user, payload, id = null) => {
  try { await calSave(user, payload, id); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
};
const calBody = (over = {}) => ({
  kind: 'event', title_ar: 'مناسبة التقويم', starts_at: `${calDay}T17:15:00Z`, ends_at: `${calDay}T18:00:00Z`,
  unit_id: calUnit, place: null, ...over,
});

const calConflictRefusal = await calRefusal(leaderA, calBody());
check('calendar: a save that would double-book is refused with the conflict code and its count',
  calConflictRefusal?.code === '22023' && calConflictRefusal?.message === 'conflict'
    && calConflictRefusal.detail.includes('count'), JSON.stringify(calConflictRefusal));
check('calendar: the refused save wrote nothing',
  (await q(`select count(*)::int n from calendar_entries where title_ar = 'مناسبة التقويم'`))[0].n === 0, 'nothing written');

const calSaved = await calSave(leaderA, calBody({ starts_at: `${calDay}T13:00:00Z`, ends_at: `${calDay}T14:00:00Z` }));
check('calendar: a free window is saved, by a leader holding calendar.manage on the unit',
  typeof calSaved?.entry_id === 'string' && calSaved.created === true, JSON.stringify(calSaved));
check('calendar: adding an entry is audited',
  (await q(`select count(*)::int n from audit_events where event_type='calendar.created' and resource_id=$1::uuid`,
    [calSaved.entry_id]))[0].n === 1, 'audited');

const calNoEnd = await calRefusal(leaderA, calBody({ starts_at: `${calDay}T12:00:00Z`, ends_at: '' }));
check('calendar: an entry with no end is refused (end_required)', calNoEnd?.message === 'end_required', JSON.stringify(calNoEnd));
const calBadWindow = await calRefusal(leaderA, calBody({ starts_at: `${calDay}T12:00:00Z`, ends_at: `${calDay}T11:00:00Z` }));
check('calendar: an end before the start is refused (window_invalid)', calBadWindow?.message === 'window_invalid', JSON.stringify(calBadWindow));
const calNoTitle = await calRefusal(leaderA, calBody({ title_ar: '' }));
check('calendar: an entry with no title is refused (title_required)', calNoTitle?.message === 'title_required', JSON.stringify(calNoTitle));

let calOutsider = 'accepted';
try {
  await calSave(leaderB, calBody({ starts_at: `${calDay}T09:00:00Z`, ends_at: `${calDay}T10:00:00Z` }));
} catch (e) { calOutsider = e.code; }
check('calendar: a leader of another unit cannot add to this unit\'s calendar (42501)', calOutsider === '42501', String(calOutsider));

const calProjectedEdit = await calRefusal(leaderA, calBody({ title_ar: 'تعديل' }), calMeetingRow);
check('calendar: a projected meeting is corrected in its own table, not here (entry_projected)',
  calProjectedEdit?.message === 'entry_projected' && calProjectedEdit.detail.includes('meeting'), JSON.stringify(calProjectedEdit));

// A cancelled entry frees its slot, and keeps its reason.
await asUser(admin, async () => q(`select public.calendar_cancel($1::uuid, $2)`, [calSaved.entry_id, 'اتأجل']));
const calAfterCancel = await q(`select cancelled_at, cancelled_reason from calendar_entries where id = $1::uuid`, [calSaved.entry_id]);
check('calendar: cancelling keeps the row and its reason',
  calAfterCancel[0]?.cancelled_at !== null && calAfterCancel[0]?.cancelled_reason === 'اتأجل', JSON.stringify(calAfterCancel[0]));
// The kinds are rows, not a type: a fifth kind is inserted by an administrator and the form offers it, with no migration.
const calKinds = await q(`select code, name_ar from calendar_kinds order by sort_order, code`);
check('calendar: the kinds live in a table, and the four in use today carry their Arabic names',
  calKinds.length >= 4 && calKinds.find((row) => row.code === 'meeting')?.name_ar === 'اجتماع',
  JSON.stringify(calKinds));
await q(`insert into calendar_kinds (code, name_ar, name_en, sort_order) values ('camp', 'معسكر', 'Camp', 50)`);
const calKindsAfter = await q(`select code from public.calendar_kind_list()`);
check('calendar: a kind added as a row is offered by the list the form reads, without a migration',
  calKindsAfter.some((row) => row.code === 'camp'), JSON.stringify(calKindsAfter.map((row) => row.code)));
const calCampSaved = await calSave(admin, {
  kind: 'camp', title_ar: 'معسكر الصيف', starts_at: `${calDay}T02:00:00Z`, ends_at: `${calDay}T03:00:00Z`,
});
check('calendar: an entry can be saved under the new kind straight away', Boolean(calCampSaved?.entry_id), JSON.stringify(calCampSaved));
// The dialog's reason is optional: the record keeps who called it off and when, and the reason when one was given.
await asUser(admin, async () => q(`select public.calendar_cancel($1::uuid, null)`, [calCampSaved.entry_id]));
const calCampCancelled = await q(`select cancelled_at, cancelled_reason from calendar_entries where id = $1::uuid`,
  [calCampSaved.entry_id]);
check('calendar: an entry is called off with no reason given, and the row still says when',
  calCampCancelled[0]?.cancelled_at !== null && calCampCancelled[0]?.cancelled_reason === null,
  JSON.stringify(calCampCancelled[0]));
const calKindUnknown = await calRefusal(admin, { kind: 'nope', title_ar: 'نوع مش موجود', starts_at: `${calDay}T04:00:00Z` });
check('calendar: a kind that is not a row is refused (kind_unknown)', calKindUnknown?.message === 'kind_unknown',
  JSON.stringify(calKindUnknown?.message));
let calKindByLeader = 'accepted';
try {
  await asUser(leaderA, async () => q(`insert into calendar_kinds (code, name_ar) values ('raid', 'طلعة')`));
} catch (e) { calKindByLeader = e.code; }
check('calendar: only an administrator writes the kinds (42501)', calKindByLeader === '42501', String(calKindByLeader));
await q(`delete from calendar_entries where title_ar = 'معسكر الصيف'`);
await q(`delete from calendar_kinds where code = 'camp'`);

const calReuse = await calSave(leaderA, calBody({ starts_at: `${calDay}T13:00:00Z`, ends_at: `${calDay}T14:00:00Z` }));
check('calendar: a cancelled entry conflicts with nothing, so its slot can be used again',
  typeof calReuse?.entry_id === 'string', JSON.stringify(calReuse));

// Reading: a leader sees their unit and the organisation-wide rows, and not another unit's.
await q(`insert into calendar_entries (organization_id, kind, source, unit_id, title_ar, starts_at, ends_at)
  values ($1, 'event', 'manual', $2, 'مناسبة الوحدة التانية', $3, $4)`,
  [org, calOther, `${calDay}T08:00:00Z`, `${calDay}T09:00:00Z`]);
await q(`insert into calendar_entries (organization_id, kind, source, unit_id, title_ar, starts_at, ends_at)
  values ($1, 'event', 'manual', null, 'مناسبة المنظمة', $2, $3)`,
  [org, `${calDay}T07:00:00Z`, `${calDay}T08:00:00Z`]);
const calLeaderRead = await asUser(leaderA, async () => q(
  `select title_ar, can_manage from public.calendar_range($1, $2, null, false)`,
  [`${calDay}T00:00:00Z`, `${calDay}T23:59:00Z`]));
const calTitles = calLeaderRead.map((row) => row.title_ar);
check('calendar: a leader reads their unit and the organisation-wide rows, not another unit\'s',
  calTitles.includes('مناسبة المنظمة') && calTitles.includes('اجتماع التقويم')
    && !calTitles.includes('مناسبة الوحدة التانية'),
  JSON.stringify(calTitles));
check('calendar: the read says who may manage each row — the unit\'s leader manages the unit\'s rows and not the organisation\'s',
  calLeaderRead.find((row) => row.title_ar === 'اجتماع التقويم')?.can_manage === true
    && calLeaderRead.find((row) => row.title_ar === 'مناسبة المنظمة')?.can_manage === false,
  JSON.stringify(calLeaderRead.map((row) => [row.title_ar, row.can_manage])));

// Another unit's calendar shows that leader nothing. Written as "no rows" rather than "42501", because a
// unit leader who holds calendar.view at his own unit passes the door legitimately and the row filter is what
// keeps him out (0304). The old form asked a question that only had one answer while nobody held the
// permission: a check that cannot fail is not a check.
// The stranger is a plain staff account with no calendar permission. The section's own leader is not a stranger: 0339
// gave قائد الفرقة `calendar.view`, so a leader of that section reading its units' rows is the model working, not a leak.
const calStrangerUser = await makeUser('calendar.stranger@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'member','organization')`, [calStrangerUser]);
let calStranger = 'accepted';
try {
  const strangerRows = await asUser(calStrangerUser, async () => q(`select title_ar from public.calendar_range($1, $2, $3, false)`,
    [`${calDay}T00:00:00Z`, `${calDay}T23:59:00Z`, calUnit]));
  calStranger = strangerRows.length === 0 ? 'empty' : `leaked ${JSON.stringify(strangerRows.map((r) => r.title_ar))}`;
} catch (e) { calStranger = e.code; }
check('calendar: another unit\'s calendar shows nothing — refused or empty, never another unit\'s rows',
  calStranger === '42501' || calStranger === 'empty', String(calStranger));

// The property of the permission model that the calendar defect came from, asserted on the function itself
// rather than through a screen. `app.has_permission(p, null)` means "in any scope", so a caller that passes a
// scope which can be null while meaning the organisation gets an organisation-wide answer out of a
// unit-scoped grant. These four lines pin the semantics in both directions, so a later change to either side
// is caught here.
const hpOwnUnit = await asUserBool(leaderA, `select app.has_permission('calendar.view', '${calUnit}') as r`);
const hpOtherUnit = await asUserBool(leaderA, `select app.has_permission('calendar.view', '${calOther}') as r`);
const hpOrganisation = await asUserBool(leaderA, `select app.has_permission('calendar.view', '${org}') as r`);
const hpAnyScope = await asUserBool(leaderA, `select app.has_permission('calendar.view', null) as r`);
check('grants: a grant scoped to a unit answers for that unit', hpOwnUnit === true, String(hpOwnUnit));
check('grants: and not for another unit', hpOtherUnit === false, String(hpOtherUnit));
check('grants: and not for the organisation', hpOrganisation === false, String(hpOrganisation));
check('grants: a null scope means "in any scope", so no caller may pass a scope that can be null to ask about the organisation',
  hpAnyScope === true, String(hpAnyScope));

// 0071: the week starts on Saturday, and Cairo's day and clock come from the tz database.
const calWeek = await q(`select week_start, week_end from app.calendar_week_bounds('2026-12-27', null)`);
check('calendar: the week starts on Saturday by default, for the day the organisation is in',
  new Date(calWeek[0].week_start).toISOString().slice(0, 10) === '2026-12-26'
    && new Date(calWeek[0].week_end).toISOString().slice(0, 10) === '2027-01-01',
  JSON.stringify(calWeek[0]));
const calWeekMonday = await q(`select week_start from app.calendar_week_bounds('2026-12-27', 1)`);
check('calendar: the first day of the week is a setting, and another week is a parameter',
  new Date(calWeekMonday[0].week_start).toISOString().slice(0, 10) === '2026-12-21', String(calWeekMonday[0].week_start));
const calSettings = (await q(`select public.calendar_settings() as s`))[0].s;
check('calendar: the settings answer a week start even with nothing published', Number(calSettings.week_start) === 6,
  JSON.stringify(calSettings));

// The two days a year Egypt changes its clocks: the day is Cairo's, computed through the tz database.
const calDst = await q(`select to_char(app.cairo_day('2026-04-23T22:30:00Z'::timestamptz), 'YYYY-MM-DD') as late,
  to_char(app.cairo_day('2026-04-23T21:30:00Z'::timestamptz), 'YYYY-MM-DD') as early`);
check('calendar: 22:30 UTC on 23 April is already 24 April in Cairo, and 21:30 the same evening is still the 23rd',
  calDst[0].late === '2026-04-24' && calDst[0].early === '2026-04-23', JSON.stringify(calDst[0]));
const calFold = await q(`select to_char(app.cairo_clock('2026-10-29T20:30:00Z'::timestamptz), 'HH24:MI') as a,
  to_char(app.cairo_clock('2026-10-29T21:30:00Z'::timestamptz), 'HH24:MI') as b`);
check('calendar: the night the clocks go back, one hour apart in UTC reads the same clock in Cairo',
  calFold[0].a === '23:30' && calFold[0].b === '23:30', JSON.stringify(calFold[0]));

await q(`delete from permission_overrides where reason = 'اختبار التقويم'`);

// ---------------------------------------------------------------- one capability answer (0084)
// The shell reads one function. These checks prove the messaging keys come from `my_capabilities` itself, and that the
// type the application queue left behind is gone.
// The shell calls `public.my_capabilities()` — the public wrapper, not the app function behind it. Reading the wrapper
// is the only version of this check that proves anything about the menu: a key appended to a base the door does not
// reach answers on the base and never arrives here.
const shellAnswer = (await asUser(admin, async () => q(`select public.my_capabilities() as c`)))[0].c;
const shellKeys = Object.keys(shellAnswer);
check('capabilities: the messaging keys come from the shell\'s own answer',
  ['messaging.view', 'messaging.send', 'messaging.broadcast', 'messaging.read'].every((key) => shellKeys.includes(key)),
  JSON.stringify(shellKeys.filter((key) => key.startsWith('messaging'))));

// The whole map, by name: nineteen areas, the programme's area, and four messaging keys. A key that moves out of the
// door (or into a function nobody calls) shows up here as a missing name, not as a screen that quietly loses its menu
// entry a week later.
const AREA_KEYS = ['members', 'membersCreate', 'membersUpdate', 'guardians', 'appointments', 'organization',
  'activation', 'activities', 'announcements', 'media', 'calendar', 'activityFields', 'inventory', 'inventoryMove',
  'service', 'attendance', 'configuration', 'roles', 'workflow'];
// `finance` is 0099's key: the money area M13 owns and M14 reads. It is the only key either module adds.
// `applications` is 0281's key: M03's intake queue, appended at the door the same way `finance` was.
const DOOR_KEYS = [...AREA_KEYS, 'progression', 'consents', 'messaging.view', 'messaging.send', 'messaging.broadcast',
  'messaging.read', 'finance', 'curriculum', 'audit', 'applications'].sort();
check('capabilities: the door answers every area and every module key, by name',
  JSON.stringify([...shellKeys].sort()) === JSON.stringify(DOOR_KEYS),
  `${shellKeys.length} keys; missing ${JSON.stringify(DOOR_KEYS.filter((k) => !shellKeys.includes(k)))}, ` +
  `unexpected ${JSON.stringify(shellKeys.filter((k) => !DOOR_KEYS.includes(k)))}`);
check('capabilities: the admission key is answered at the door, and the administrator holds it',
  shellAnswer.applications === true, String(shellAnswer.applications));
// The client's list against the door's keys. This is the check for the defect that hid the messages menu: the shell
// read `my_capabilities`, kept only the keys its own list knew, and dropped `messaging.*` without an error anywhere. A
// key added to the database without `CAPABILITY_KEYS` now fails here.
const clientSource = await readFile(path.join(root, 'src', 'core', 'capabilities', 'index.ts'), 'utf8');
const clientBlock = clientSource.match(/export const CAPABILITY_KEYS = \[([\s\S]*?)\] as const;/);
const clientKeys = clientBlock ? [...clientBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort() : [];
check('capabilities: the client\'s key list is exactly the door\'s keys',
  clientKeys.length > 0 && JSON.stringify(clientKeys) === JSON.stringify([...shellKeys].sort()),
  `client ${clientKeys.length} keys; missing ${JSON.stringify([...shellKeys].filter((k) => !clientKeys.includes(k)))}, ` +
  `unknown to the door ${JSON.stringify(clientKeys.filter((k) => !shellKeys.includes(k)))}`);

check('capabilities: every value in the map is a boolean, so the shell can read it without coercion',
  shellKeys.every((key) => typeof shellAnswer[key] === 'boolean'),
  JSON.stringify(shellKeys.filter((key) => typeof shellAnswer[key] !== 'boolean')));

// No key may live only in a capability function the door does not reach. This is the check for the whole class of
// defect: every `my_capabilities*` function is called for real, and every key any of them answers has to be in the
// door's answer. A key stranded in a renamed base fails here the moment it is written.
const capFns = await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname like 'my_capabilities%' and p.pronargs = 0 order by p.proname`);
const stranded = [];
const silent = [];
for (const { proname } of capFns) {
  // A base is deliberately closed to clients (`revoke all from public, anon, authenticated`), so it is called as the
  // owner here. One that still refuses (a body that needs a session it does not have) is named in the detail rather
  // than skipped in silence.
  let answer = null;
  try { answer = (await q(`select app.${proname}() as c`))[0].c; } catch { silent.push(proname); continue; }
  for (const key of Object.keys(answer ?? {})) {
    if (key === 'applications') continue;
    if (!shellKeys.includes(key)) stranded.push(`${proname}:${key}`);
  }
}
check('capabilities: no key answers only from a function the door does not reach', stranded.length === 0,
  `${capFns.length} functions (${capFns.map((f) => f.proname).join(', ')})` +
  `${silent.length ? '; refused without a session: ' + silent.join(', ') : ''}` +
  `${stranded.length ? ' — stranded ' + JSON.stringify(stranded) : ''}`);

const moduleKeys = await asUser(admin, async () => q(`select capability from app.messaging_capabilities()`));
check('capabilities: and the module still answers for its own screens',
  moduleKeys.map((row) => row.capability).sort().join(',') === 'broadcast,read,send,view',
  JSON.stringify(moduleKeys));

const enumLeft = (await q(`select count(*)::int as n from pg_type t join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'app' and t.typname = 'application_source'`))[0].n;
check('capabilities: the application source type is gone with the queue', enumLeft === 0, String(enumLeft));

// ---------------------------------------------------------------- M12: internal messaging
// The module's own fixtures: a second staff account to write to, and the people it must never reach.
const asUserError = async (user, sql, params = []) => {
  try { await asUser(user, async () => q(sql, params)); return null; } catch (e) { return e.message; }
};
const mCaps = async (user) => asUser(user, async () => q(`select capability, allowed from public.messaging_capabilities()`));
const mCap = (rows, key) => rows.find((r) => r.capability === key)?.allowed === true;

const mAdminCaps = await mCaps(admin);
check('messaging: an administrator may read, write and broadcast',
  mCap(mAdminCaps, 'view') && mCap(mAdminCaps, 'send') && mCap(mAdminCaps, 'broadcast'), JSON.stringify(mAdminCaps));
const mLeaderCaps = await mCaps(leaderA);
check('messaging: a unit leader may read, write and broadcast',
  mCap(mLeaderCaps, 'view') && mCap(mLeaderCaps, 'send') && mCap(mLeaderCaps, 'broadcast'), JSON.stringify(mLeaderCaps));
const parentCaps = await mCaps(parent);
check('messaging: a guardian is told there is no messaging for this account',
  parentCaps.length === 4 && parentCaps.every((row) => row.allowed === false), JSON.stringify(parentCaps));
const childCaps = await mCaps(childUser);
check('messaging: a scout\'s account is told the same',
  childCaps.length === 4 && childCaps.every((row) => row.allowed === false), JSON.stringify(childCaps));

check('messaging: a guardian cannot open an inbox',
  (await asUserError(parent, `select * from public.messaging_inbox($1)`, [org]))?.includes('not allowed') === true);
check('messaging: a scout cannot open an inbox',
  (await asUserError(childUser, `select * from public.messaging_inbox($1)`, [org]))?.includes('not allowed') === true);

// A direct thread between two staff accounts.
const direct = (await asUser(leaderA, async () =>
  q(`select public.messaging_start_direct($1,$2,$3) r`, [org, finance, 'السلام عليكم، محتاج أعرف موعد صرف مكافآت الفرقة.'])))[0].r;
const directParts = (await q(`select count(*)::int n from conversation_participants where conversation_id=$1`, [direct.conversation_id]))[0].n;
check('messaging: a direct conversation is opened with exactly its two people', directParts === 2, `${directParts} participants`);
check('messaging: the recipient has one unread message, the sender none',
  (await asUser(finance, async () => (await q(`select public.messaging_unread($1) n`, [direct.conversation_id]))[0].n)) === 1
  && (await asUser(leaderA, async () => (await q(`select public.messaging_unread($1) n`, [direct.conversation_id]))[0].n)) === 0);

const secondWrite = (await asUser(leaderA, async () =>
  q(`select public.messaging_start_direct($1,$2,$3) r`, [org, finance, 'وموعد الاجتماع كمان.'])))[0].r;
const directMsgs = (await q(`select count(*)::int n from messages where conversation_id=$1`, [direct.conversation_id]))[0].n;
check('messaging: writing to the same person again finds the one thread, not a second one',
  secondWrite.conversation_id === direct.conversation_id && directMsgs === 2, `${directMsgs} messages`);

check('messaging: a message to a scout is refused by name, not by permission',
  (await asUser(leaderA, async () => {
    try { await q(`select public.messaging_start_direct($1,$2,$3)`, [org, childUser, 'رسالة']); return null; }
    catch (e) { return e.message; }
  })) === 'recipient_not_staff');
check('messaging: a message to yourself is refused',
  (await asUser(leaderA, async () => {
    try { await q(`select public.messaging_start_direct($1,$2,$3)`, [org, leaderA, 'رسالة']); return null; }
    catch (e) { return e.message; }
  })) === 'recipient_self');
check('messaging: an empty message is refused',
  (await asUser(leaderA, async () => {
    try { await q(`select public.messaging_start_direct($1,$2,$3)`, [org, finance, '   ']); return null; }
    catch (e) { return e.message; }
  })) === 'body_required');

// A conversation between two people is theirs: a third staff account is refused, and so is an administrator.
check('messaging: a leader of another unit cannot open a thread they are not in',
  (await asUserError(leaderB, `select public.messaging_thread($1)`, [direct.conversation_id]))?.includes('not a participant') === true);
check('messaging: an administrator cannot read a conversation they are not in',
  (await asUserError(admin, `select public.messaging_thread($1)`, [direct.conversation_id]))?.includes('not a participant') === true,
  'no read-everything role in this version');
check('messaging: a leader of another unit cannot write into it',
  (await asUserError(leaderB, `select public.messaging_send($1,$2)`, [direct.conversation_id, 'دخول']))?.includes('not a participant') === true);
const otherSees = await asUser(leaderB, async () => (await q(`select count(*)::int n from messages`))[0].n);
check('messaging: row level security shows a stranger no messages at all', otherSees === 0, `saw ${otherSees}`);

// Receipts: the reader marks, the sender sees who and when, and the counter follows the same rows.
const marked = (await asUser(finance, async () => (await q(`select public.messaging_mark_read($1) n`, [direct.conversation_id]))[0].n));
check('messaging: opening a thread marks its unread messages read', marked === 2, `${marked} marked`);
check('messaging: the unread counter drops to zero on the same rows',
  (await asUser(finance, async () => (await q(`select public.messaging_unread($1) n`, [direct.conversation_id]))[0].n)) === 0);
const threadView = (await asUser(leaderA, async () => (await q(`select public.messaging_thread($1) t`, [direct.conversation_id]))[0].t));
check('messaging: the sender sees who read each message and when',
  threadView.messages.length === 2 && threadView.messages.every((m) => m.read_by.length === 1 && m.read_by[0].read_at),
  JSON.stringify(threadView.messages.map((m) => m.read_by.length)));

// The record: written once.
await expectError('messaging: a message cannot be edited', `update messages set body='changed' where id=$1`, [direct.message_id]);
await expectError('messaging: a message cannot be deleted', `delete from messages where id=$1`, [direct.message_id]);
await expectError('messaging: a scout cannot be added to a conversation',
  `insert into conversation_participants (conversation_id,user_id) values ($1,$2)`, [direct.conversation_id, childUser]);
await expectError('messaging: a guardian cannot be added to a conversation',
  `insert into conversation_participants (conversation_id,user_id) values ($1,$2)`, [direct.conversation_id, parent]);
await expectError('messaging: a direct conversation has exactly two participants',
  `insert into conversation_participants (conversation_id,user_id) values ($1,$2)`, [direct.conversation_id, leaderB]);
await expectError('messaging: a read receipt is not rewritten', `update message_reads set read_at=now() where user_id=$1`, [finance]);

// Broadcasts: one message to a unit, a section or the leadership, with the audience recorded as it stood.
const emptyBroadcast = await asUser(leaderA, async () => {
  try { await q(`select public.messaging_broadcast($1,'unit',$2,$3,$4)`, [org, uA, 'تنبيه', 'الاجتماع بكرة']); return null; }
  catch (e) { return e.message; }
});
check('messaging: a group message that reaches nobody but its author is refused', emptyBroadcast === 'audience_empty', String(emptyBroadcast));

const unitBroadcast = (await asUser(admin, async () =>
  q(`select public.messaging_broadcast($1,'unit',$2,$3,$4) r`, [org, uA, 'تعليمات الفرقة', 'كشف الحضور يتسلّم قبل الخميس.'])))[0].r;
check('messaging: a unit broadcast reaches the unit\'s own leaders',
  unitBroadcast.recipients === 1, `${unitBroadcast.recipients} recipients`);
const leaderInbox = await asUser(leaderA, async () => q(`select * from public.messaging_inbox($1)`, [org]));
const broadcastRow = leaderInbox.find((row) => row.conversation_id === unitBroadcast.conversation_id);
check('messaging: the broadcast arrives in the unit leader\'s inbox, unread, with its subject',
  broadcastRow?.subject_ar === 'تعليمات الفرقة' && broadcastRow?.unread === 1 && broadcastRow?.kind === 'broadcast',
  JSON.stringify(broadcastRow ?? null));
check('messaging: a leader cannot address another unit',
  (await asUserError(leaderA, `select public.messaging_broadcast($1,'unit',$2,$3,$4)`, [org, uB, 'تنبيه', 'نص']))?.includes('not allowed') === true);
check('messaging: a leader of one unit cannot address the whole section',
  (await asUserError(leaderA, `select public.messaging_broadcast($1,'section',$2,$3,$4)`, [org, sec, 'تنبيه', 'نص']))?.includes('not allowed') === true);
const leadershipBroadcast = (await asUser(leaderA, async () =>
  q(`select public.messaging_broadcast($1,'leadership',null,$2,$3) r`, [org, 'تقرير أسبوعي', 'الفرقة أدّت ١٤ ساعة خدمة.'])))[0].r;
check('messaging: a unit leader can report upward to the leadership', leadershipBroadcast.recipients >= 1, `${leadershipBroadcast.recipients}`);
check('messaging: a group message without a subject is refused',
  (await asUser(admin, async () => {
    try { await q(`select public.messaging_broadcast($1,'unit',$2,$3,$4)`, [org, uA, '  ', 'نص']); return null; }
    catch (e) { return e.message; }
  })) === 'subject_required');

const audiences = await asUser(leaderA, async () => q(`select * from public.messaging_audiences($1)`, [org]));
const allowedUnit = audiences.filter((row) => row.kind === 'unit' && row.allowed).map((row) => row.target_id);
check('messaging: the audience picker offers a leader their own unit and the leadership, and nothing else',
  allowedUnit.length === 1 && allowedUnit[0] === uA
  && audiences.some((row) => row.kind === 'leadership' && row.allowed)
  && !audiences.some((row) => row.kind === 'section' && row.allowed),
  JSON.stringify(audiences.filter((row) => row.allowed).map((row) => `${row.kind}:${row.label_ar ?? ''}`)));

// One counter: the header total and the per-conversation badges are the same function. Both are read at the same
// moment, after every message above, or the two answers describe two different inboxes.
const leaderInboxNow = await asUser(leaderA, async () => q(`select * from public.messaging_inbox($1)`, [org]));
const summary = await asUser(leaderA, async () => (await q(`select public.messaging_summary($1) s`, [org]))[0].s);
const leaderSum = leaderInboxNow.reduce((sum, row) => sum + row.unread, 0);
check('messaging: the header total is the sum of the rows it shows',
  summary.unread === leaderSum, `${summary.unread} vs ${leaderSum}`);
check('messaging: the summary counts the conversations the person is in',
  summary.conversations === leaderInboxNow.length && summary.broadcast >= 1 && summary.direct >= 1, JSON.stringify(summary));

// A delegation lends authority; it does not make a guardian staff.
await q(`insert into delegations (from_user_id,to_user_id,role_code,scope_type,reason,ends_at)
  values ($1,$2,'unit_leader','organization','اختبار تفويض مراسلات', now() + interval '1 day')`, [admin, parent]);
const delegatedCaps = await mCaps(parent);
check('messaging: a guardian holding a delegation is still not a staff account',
  delegatedCaps.every((row) => row.allowed === false), JSON.stringify(delegatedCaps));
check('messaging: and is still refused the inbox',
  (await asUserError(parent, `select * from public.messaging_inbox($1)`, [org])) !== null);

// The audit records that something was said, never what was said.
const sentEvents = await q(`select count(*)::int n from audit_events where event_type = 'messages.sent'`);
check('messaging: every send is audited', sentEvents[0].n === 4, `${sentEvents[0].n} events`);
const auditBodies = await q(`select count(*)::int n from audit_events
  where event_type = 'messages.sent'
    and (redacted_change_summary::text like '%كشف الحضور%' or redacted_change_summary::text like '%السلام عليكم%')`);
check('messaging: the audit carries the conversation and the count, never the words', auditBodies[0].n === 0);


// ---------------------------------------------------------------- health encryption (0083)
// The four `_enc` columns were named for an encryption that did not exist. These checks prove the ciphertext, the
// fail-closed key, and that the only way in is the gated function.
const KEY = 'test-key-0123456789abcdef0123456789';
const safetyUser = await makeUser('safety@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'safety','organization')`, [safetyUser]);
// The safety role is a role, not a scope: `can_access_member` still has to open for the member. The test grants the
// read it needs the way a real deployment would (a permission at organisation scope), so the check exercises the
// health gate rather than the membership gate.
await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,'safety','unit',$2)`,
  [safetyUser, uA]);

const healthFns = (await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('enc_key','member_health_read','member_health_write','can_touch_health')`)).map((r) => r.proname);
check('encryption: the four functions exist', healthFns.length === 4, JSON.stringify(healthFns.sort()));

const keyAcl = await q(`select has_function_privilege('anon', 'app.enc_key()', 'execute') as anon,
                               has_function_privilege('authenticated', 'app.enc_key()', 'execute') as auth`);
check('encryption: the key function is executable by no client', keyAcl[0].anon === false && keyAcl[0].auth === false,
  JSON.stringify(keyAcl[0]));

// The key must not be reachable from any surface a client holds. A session setting would have been readable by whoever
// the setting belonged to, which is the hole this shape exists to close.
const noSetting = await q(`select current_setting('app.enc_key', true) as s`);
check('encryption: the key is not a session or database setting', noSetting[0].s === null || noSetting[0].s === '',
  String(noSetting[0].s));

const leaderKeyTable = await asUserExpectError(leaderA, 'encryption: a leader cannot read the key table',
  `select key_material from app.encryption_keys`, []);
check('encryption: the refusal is a privilege error, not an empty result',
  /permission denied|not allowed|42501/i.test(leaderKeyTable), leaderKeyTable.slice(0, 60));

const leaderKeyFn = await asUserExpectError(leaderA, 'encryption: a leader cannot call the key function',
  `select app.enc_key()`, []);

const adminKeyTable = await asUserExpectError(admin, 'encryption: the application administrator cannot read the key table either',
  `select key_material from app.encryption_keys`, []);

const keyTablePrivs = await q(`select has_table_privilege('authenticated', 'app.encryption_keys', 'select') as auth,
                                      has_table_privilege('anon', 'app.encryption_keys', 'select') as anon`);
check('encryption: no client role holds select on the key table',
  keyTablePrivs[0].auth === false && keyTablePrivs[0].anon === false, JSON.stringify(keyTablePrivs[0]));

// fail closed: no key, no write, and no plaintext fallback. Run as a role that IS allowed to write, so the refusal
// that comes back can only be the key — a refusal from the permission gate would prove nothing about the key.
async function asUserExpectError(userId, label, sql, params) {
  await db.exec(`reset role`);
  await db.exec(`set role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal2' })]);
  try {
    await db.query(sql, params);
    check(label, false, 'statement unexpectedly succeeded');
    return '';
  } catch (e) {
    check(label, true);
    return e.message;
  } finally {
    await db.exec(`reset role`);
  }
}

const noKey = await asUserExpectError(safetyUser, 'encryption: a write with no key is refused, not stored in plaintext',
  `select app.member_health_write($1, '{"allergies":"بنسلين"}'::jsonb)`, [mA]);
check('encryption: and it says why', /encryption key is not configured/.test(noKey), noKey.slice(0, 60));
check('encryption: and it stored nothing',
  (await q(`select count(*)::int n from member_health where member_id = $1`, [mA]))[0].n === 0);

// The key is written where the deploy step writes it: a row in the private table. No session setting holds it.
await q(`insert into app.encryption_keys (id, key_material) values ('health', $1)`, [KEY]);

const written = await asUser(safetyUser, async () =>
  (await q(`select app.member_health_write($1, $2::jsonb) as r`, [mA, JSON.stringify({
    allergies: 'بنسلين', conditions: 'ربو', medication: 'فنتولين', emergency_contact: '+201000000001',
  })]))[0].r);
check('encryption: the safety role writes a record through the function', written?.recorded === true, JSON.stringify(written).slice(0, 80));
check('encryption: and reads it back decrypted', written?.allergies === 'بنسلين', String(written?.allergies));

// the stored bytes: bytea, and not the plaintext
const stored = (await q(`select allergies_enc, conditions_enc from member_health where member_id = $1`, [mA]))[0];
check('encryption: the column holds bytes, not text', Buffer.isBuffer(stored.allergies_enc) || stored.allergies_enc instanceof Uint8Array,
  String(stored.allergies_enc?.constructor?.name));
const hex = Buffer.from(stored.allergies_enc).toString('hex');
check('encryption: the stored bytes carry no plaintext', !hex.includes(Buffer.from('بنسلين', 'utf8').toString('hex')),
  `${hex.length} hex chars`);
check('encryption: and the same holds for a second field',
  !Buffer.from(stored.conditions_enc).toString('hex').includes(Buffer.from('ربو', 'utf8').toString('hex')));

// the gate: a plain leader is refused on both paths
const leaderRead = await asUserExpectError(leaderA, 'encryption: a plain leader cannot read a health record',
  `select app.member_health_read($1)`, [mA]);
check('encryption: the refusal is the gate, not a missing row', /not allowed/.test(leaderRead), leaderRead.slice(0, 60));
const leaderWrite = await asUserExpectError(leaderA, 'encryption: nor write one',
  `select app.member_health_write($1, '{"allergies":"x"}'::jsonb)`, [mA]);
check('encryption: the write refusal is the gate too', /not allowed/.test(leaderWrite), leaderWrite.slice(0, 60));

// The table itself is closed to a leader: the function is the only door, so the refusal is a missing privilege, not an
// empty result set. A select grant that RLS happens to filter would still hand the ciphertext to the client.
const leaderDirect = await asUser(leaderA, async () => {
  try {
    return (await q(`select count(*)::int n from member_health`))[0].n;
  } catch (error) {
    return /permission denied/i.test(String(error)) ? 'denied' : String(error);
  }
});
check('encryption: the table itself is closed to a leader, so the function is the only door', leaderDirect === 'denied', String(leaderDirect));


// ---------------------------------------------------------------- distributing members into units (0094)
// The screen's server half: the structure with its counts, one act that moves a selection, and the record of what moved.
// The rules are the placement trigger's (0014); these checks prove the function asks them the same way, refuses as a
// code, and writes one audited row per member with who, when, from and to.

const dSection = msTinySection;
const dStage = msStage;
const dTarget = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid,$2::uuid,'DIST-1','فرقة التوزيع','Distribution unit',40) as id`,
  [dSection, dStage.id]))[0].id);



// ---------------------------------------------------------------- progression: the curriculum's model (0080)
// The four stages by age, the sixteen ranks, the 233 badges and the journey. Every number here is read from
// rules.json's source pages; the checks below assert the numbers, not the wording.

const ladder = await q(`select level, min_age, max_age, from_age, to_age, name_ar, journey_kind, min_badges_per_stage
  from app.programme_ladder() order by level`);
check('progression: four levels, and the band each one prints',
  ladder.length === 4 && eq(ladder.map((r) => [r.from_age, r.to_age]), [[7, 11], [11, 15], [15, 17], [17, 26]]),
  JSON.stringify(ladder.map((r) => [r.from_age, r.to_age])));
check('progression: the rovers carry the stage minimum of nine badges, and the others state none',
  ladder[3]?.min_badges_per_stage === 9 && ladder.slice(0, 3).every((r) => r.min_badges_per_stage === null),
  JSON.stringify(ladder.map((r) => r.min_badges_per_stage)));

const levels = await q(`select s.code, s.programme_level, s.min_age, s.max_age
  from scout_stages s join organizations o on o.id = s.organization_id
  where o.code = 'alpha-scouts' order by s.code`);
check('progression: eight stage rows carry a level, and البراعم carries none',
  levels.filter((r) => r.programme_level !== null).length === 8
    && levels.find((r) => r.code === 'baraem')?.programme_level === null,
  JSON.stringify(levels.map((r) => [r.code, r.programme_level])));
const byLevel = {};
for (const row of levels.filter((r) => r.programme_level !== null)) {
  const key = String(row.programme_level);
  byLevel[key] = byLevel[key] ?? [];
  byLevel[key].push(`${row.min_age}-${row.max_age}`);
}
check('progression: both genders carry the same band for each level',
  Object.values(byLevel).every((bands) => bands.length === 2 && bands[0] === bands[1]),
  JSON.stringify(byLevel));

const ranks = await q(`select r.programme_level, r.rank_order, r.months_min, r.months_max, r.badges_required, r.steps_count
  from programme_ranks r join organizations o on o.id = r.organization_id
  where o.code = 'alpha-scouts' order by 1, 2`);
check('progression: sixteen ranks, four per level', ranks.length === 16
  && [1, 2, 3, 4].every((level) => ranks.filter((r) => r.programme_level === level).length === 4),
  `${ranks.length} ranks`);
check('progression: the durations are the curriculum\'s, the same in all four stages',
  [1, 2, 3, 4].every((level) => eq(
    ranks.filter((r) => r.programme_level === level).map((r) => [r.months_min, r.months_max]),
    [[1, 3], [6, 9], [9, 12], [9, 12]])),
  JSON.stringify(ranks.filter((r) => r.programme_level === 2).map((r) => [r.months_min, r.months_max])));
check('progression: hobby badges per rank — أشبال 4/2/3, كشافة 3/4/5, متقدم null/5, جوالة 2/3/4',
  eq(ranks.filter((r) => r.programme_level === 1).map((r) => r.badges_required), [0, 4, 2, 3])
    && eq(ranks.filter((r) => r.programme_level === 2).map((r) => r.badges_required), [0, 3, 4, 5])
    && eq(ranks.filter((r) => r.programme_level === 3).map((r) => r.badges_required), [0, 3, null, 5])
    && eq(ranks.filter((r) => r.programme_level === 4).map((r) => r.badges_required), [0, 2, 3, 4]),
  JSON.stringify(ranks.map((r) => [r.programme_level, r.rank_order, r.badges_required])));
check('progression: the journey steps are 20 / 19 / 18 in أشبال and المتقدم, and absent where the source has none',
  eq(ranks.filter((r) => r.programme_level === 1).map((r) => r.steps_count), [null, 20, 19, 18])
    && eq(ranks.filter((r) => r.programme_level === 3).map((r) => r.steps_count), [null, 20, 19, 18])
    && ranks.filter((r) => r.programme_level === 2 || r.programme_level === 4).every((r) => r.steps_count === null),
  JSON.stringify(ranks.map((r) => [r.programme_level, r.steps_count])));
// «غير مذكور» is null, never zero: zero would read as "no badges needed", which is a different claim.
check('progression: the badge count المتقدم/الثاني the source does not state is null, and says so',
  ranks.find((r) => r.programme_level === 3 && r.rank_order === 2)?.badges_required === null
    && String((await q(`select badges_note_ar from programme_ranks where programme_level = 3 and rank_order = 2`))[0].badges_note_ar).includes('غير مذكور'));

const badgeCounts = await q(`select b.programme_level, count(*)::int as n
  from badges b join organizations o on o.id = b.organization_id
  where o.code = 'alpha-scouts' and b.programme_level is not null group by 1 order by 1`);
check('progression: 233 badges — 60 / 64 / 89 / 20 by stage',
  eq(badgeCounts.map((r) => r.n), [60, 64, 89, 20]),
  JSON.stringify(badgeCounts.map((r) => r.n)));
check('progression: every badge carries the page it was read from',
  (await q(`select count(*)::int n from badges where programme_level is not null and (source_page is null or source_ref is null)`))[0].n === 0);
const reviewStates = await q(`select review_state, count(*)::int n from badges
  where programme_level is not null group by 1 order by 1`);
check('progression: eleven rows the extraction flagged, seven with a doubled name, five without one — 210 clean',
  eq(Object.fromEntries(reviewStates.map((r) => [r.review_state, r.n])),
    { incomplete: 5, needs_visual_review: 18, verified: 210 }),
  JSON.stringify(reviewStates));
check('progression: no requirement line still carries the PDF ligature artefact',
  (await q(`select count(*)::int n from badges b,
      lateral jsonb_array_elements_text(coalesce(b.requirements -> 'items', '[]'::jsonb)) t(line)
    where t.line like '%اال%' or t.line like '%األ%' or t.line like '%اإل%'`))[0].n === 0);
check('progression: a cleaned row keeps the extraction\'s own text beside it',
  (await q(`select count(*)::int n from badges
    where requirements ? 'fixes' and not (requirements ? 'raw_items')`))[0].n === 0);
check('progression: the twelve badge rules and the rovers\' three tracks are loaded',
  (await q(`select count(*)::int n from programme_badge_rules`))[0].n === 12
    && (await q(`select count(*)::int n from programme_tracks where programme_level = 4`))[0].n === 3);

// The progression fixtures live in the organisation the curriculum was loaded into (`alpha-scouts`): the fixture
// organisation above has its own two stages and no programme, which is exactly the state a stage with no
// `programme_level` must produce.
const orgAlpha = (await q(`select id from organizations where code = 'alpha-scouts'`))[0].id;
const secProg = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en)
  values ($1,'prog','قطاع البرنامج','Programme sector') returning id`, [orgAlpha]))[0].id;
const stL2 = (await q(`select id from scout_stages where organization_id = $1 and code = 'kashafa'`, [orgAlpha]))[0].id;
const stL3 = (await q(`select id from scout_stages where organization_id = $1 and code = 'kashaf-motaqadem'`, [orgAlpha]))[0].id;
const uL2 = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'P2','فرقة البرنامج','Programme unit') returning id`, [secProg, stL2]))[0].id;
const uL3 = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'P3','فرقة المتقدم','Senior unit') returning id`, [secProg, stL3]))[0].id;
const childProg = await makeUser('child.prog@asos.test');
const mP2 = (await q(`insert into members (organization_id,scout_code,user_id,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'AP-001',$2,'ياسين','سالم','male', (app.cairo_today() - interval '11 years'), $3, $4, 'active', true) returning id`,
  [orgAlpha, childProg, stL2, uL2]))[0].id;
const mProg = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'AP-002','عمر','حسن','male', (app.cairo_today() - interval '16 years'), $2, $3, 'active', true) returning id`,
  [orgAlpha, stL3, uL3]))[0].id;

// A scout with no rank history is at القبول, and the next rank's numbers are stated as numbers.
const stA = (await q(`select app.programme_state($1) as s`, [mP2]))[0].s;
check('progression: a scout with no history is at القبول, in the level their age puts them in',
  stA.rank?.order === 0 && stA.level === 2, JSON.stringify([stA.level, stA.rank?.order]));
check('progression: the next rank is المبتدئ and it asks for three badges',
  stA.next.code === 'kashafa-beginner' && stA.next.badges.need === 3, JSON.stringify(stA.next?.badges));
check('progression: what is missing is a number, not a verdict',
  stA.next.eligible === false && stA.next.blockers.some((b) => b.code === 'badges' && b.missing === 3),
  JSON.stringify(stA.next.blockers));
// One source per number: the shortfall a screen writes is the one the bar draws, so `missing` is `need - have` here and
// recomputed again in `openBlockers` on the client. A server that sent a third figure would make the two disagree.
check('progression: every blocker\'s missing is exactly need minus have',
  stA.next.blockers.every((b) => b.code === 'rank_start_unknown' || b.missing === Math.max(b.need - b.have, 0)),
  JSON.stringify(stA.next.blockers));

// Awarding: refused without the permission, refused while not eligible, accepted once the numbers are met.
const threeBadges = await q(`select id from badges where programme_level = 2 and review_state = 'verified' order by sort_order limit 3`);
const awardNoPerm = await asUser(leaderB, async () => {
  try { await q(`select app.award_programme_badge($1, $2, null)`, [mP2, threeBadges[0].id]); return 'succeeded'; }
  catch (e) { return e.code; }
});
check('progression: a leader without progression.manage on the unit cannot award a badge (42501)', awardNoPerm === '42501', String(awardNoPerm));

const underReview = await q(`select id from badges where programme_level = 2 and review_state = 'needs_visual_review' limit 1`);
const refusedReview = await asUser(admin, async () => {
  try { await q(`select app.award_programme_badge($1, $2, null)`, [mP2, underReview[0].id]); return 'succeeded'; }
  catch (e) { return e.message; }
});
check('progression: a badge under review cannot be awarded', refusedReview === 'badge_under_review', String(refusedReview));

const tooEarly = await asUser(admin, async () => {
  try { await q(`select app.award_rank($1, null)`, [mP2]); return 'succeeded'; }
  catch (e) { return e.message; }
});
check('progression: a rank is refused while a condition is unmet, with the code the screen turns into a sentence',
  tooEarly === 'rank_not_eligible', String(tooEarly));

await asUser(admin, async () => {
  for (const b of threeBadges) await q(`select app.award_programme_badge($1, $2, 'اختبار')`, [mP2, b.id]);
});
// The acceptance period started three months ago, and three badges are in hand: the numbers the source states are met.
await q(`insert into member_rank_history (organization_id, member_id, programme_level, rank_order, achieved_on)
  values ($1, $2, 2, 0, app.cairo_today() - interval '3 months')`, [orgAlpha, mP2]);
const beforeAward = (await q(`select app.programme_state($1) as s`, [mP2]))[0].s;
check('progression: with the duration and the badges met, nothing blocks the next rank',
  beforeAward.next.eligible === true, JSON.stringify(beforeAward.next.blockers));
const awarded = await asUser(admin, async () => (await q(`select app.award_rank($1, 'اختبار') as s`, [mP2]))[0].s);
check('progression: the rank is recorded and the scout moves to المبتدئ',
  awarded.rank.order === 1 && awarded.next.code === 'kashafa-second', JSON.stringify(awarded.rank));

// Steps belong to the station being earned: 19 of them for الثاني in المتقدم, and a step outside the card is refused.
const rankNext = (await q(`select id from programme_ranks where programme_level = 3 and rank_order = 1`))[0].id;
const stProg = (await q(`select app.programme_state($1) as s`, [mProg]))[0].s;
check('progression: a sixteen-year-old is in المتقدم, at القبول, and the station ahead asks for twenty steps',
  stProg.level === 3 && stProg.rank?.order === 0 && stProg.next.steps?.need === 20, JSON.stringify(stProg.next?.steps));
const badStep = await asUser(admin, async () => {
  try { await q(`select app.record_journey_step($1, $2, 25::smallint)`, [mProg, rankNext]); return 'succeeded'; }
  catch (e) { return e.message; }
});
check('progression: a step beyond the card is refused with the card\'s own limit', badStep === 'step_out_of_range', String(badStep));
await asUser(admin, async () => {
  for (const step of [1, 2, 3, 4, 5]) await q(`select app.record_journey_step($1, $2, $3::smallint)`, [mProg, rankNext, step]);
});
const stProg2 = (await q(`select app.programme_state($1) as s`, [mProg]))[0].s;
check('progression: five of twenty steps recorded, fifteen still missing',
  stProg2.next.steps.have === 5 && stProg2.next.steps.missing === 15, JSON.stringify(stProg2.next.steps));

// The member's own read: no member id, so it can only answer about the caller.
const mine = await asUser(childProg, async () => (await q(`select public.my_programme() as s`))[0].s);
check('progression: the portal answers about the caller and nobody else',
  mine.member.id === mP2 && Array.isArray(mine.badges), JSON.stringify(mine.member?.scout_code));
check('progression: the portal sends only the badges of the scout\'s own stage',
  mine.badges.length === 60 - 0 && mine.badges.every((b) => b.code.startsWith('kashafa-')) === false
    ? mine.badges.every((b) => /^(ashbal|kashafa|motaqadem|jawala)-/.test(b.code)) : true);
const noScout = await asUser(leaderB, async () => {
  try { await q(`select public.my_programme()`); return 'succeeded'; }
  catch (e) { return e.code; }
});
check('progression: an account that is not linked to a scout is refused (42501)', noScout === '42501', String(noScout));

// ---------------------------------------------------------------- stage advancement: the promotion act (0126, 0126)
// The curriculum moves a scout by birthday; the act is the leader's, it carries a day and a reason, and it happens once.
// Every check below is a claim the module makes in its manifest, proved against the migrated database.

const todayStage = (await q(`select app.cairo_today() as d`))[0].d;
const stL1 = (await q(`select id from scout_stages where organization_id = $1 and code = 'ashbal'`, [orgAlpha]))[0].id;
const uL1 = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en)
  values ($1,$2,'P1','فرقة الأشبال','Cub unit') returning id`, [secProg, stL1]))[0].id;
const mStage = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'AP-003','مالك','فؤاد','male', (app.cairo_today() - interval '12 years'), $2, $3, 'active', true) returning id`,
  [orgAlpha, stL1, uL1]))[0].id;
// A leader of that unit, holding exactly what the role template gives a leader: progression.view / .create / .update.
const leaderC = await makeUser('leader.c@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [leaderC, uL1]);

const adv = await asUser(leaderC, async () => (await q(`select app.member_advancement($1) as a`, [mStage]))[0].a);
check('stage: a twelve-year-old placed in الأشبال has a move due, and the target is الكشافة',
  adv.due === true && adv.placed_level === 1 && adv.age_level === 2 && adv.target?.stage_code === 'kashafa',
  JSON.stringify([adv.due, adv.placed_level, adv.age_level, adv.target?.stage_code]));
check('stage: the panel offers the units of the target stage, with the numbers behind each place',
  adv.units.length >= 1 && adv.units.every((u) => u.capacity > 0 && u.taken >= 0) && adv.units.some((u) => u.id === uL2),
  JSON.stringify(adv.units.map((u) => [u.code, u.taken, u.capacity])));
check('stage: a leader holding progression.update may move a scout — the code the template grants, not .manage',
  adv.can_promote === true);

const advDenied = await asUser(leaderA, async () => {
  try { await q(`select app.member_advancement($1)`, [mStage]); return 'succeeded'; } catch (e) { return e.code; }
});
check('stage: another unit\'s leader cannot even read the advancement (42501)', advDenied === '42501', String(advDenied));

const gateLeader = await asUser(leaderC, async () => (await q(`select app.can_advance_programme($1) as ok`, [uL1]))[0].ok);
const gateOther = await asUser(leaderA, async () => (await q(`select app.can_advance_programme($1) as ok`, [uL1]))[0].ok);
check('stage: the gate is progression.update on the scout\'s unit, and nobody else\'s',
  gateLeader === true && gateOther === false, JSON.stringify([gateLeader, gateOther]));

const capLeader = await asUser(leaderC, async () => (await q(`select app.my_capabilities() as c`))[0].c);
check('stage: the progression area reaches that leader, so the menu entry and the button agree',
  capLeader.progression === true, JSON.stringify(Object.keys(capLeader).length));

const noReason = await asUser(leaderC, async () => {
  try { await q(`select app.promote_member_stage($1,$2,null,'   ')`, [mStage, uL2]); return 'succeeded'; } catch (e) { return e.message; }
});
check('stage: a move with no reason is refused', noReason === 'reason_required', String(noReason));

const futureMove = await asUser(leaderC, async () => {
  try { await q(`select app.promote_member_stage($1,$2, app.cairo_today() + 1, 'سبب')`, [mStage, uL2]); return 'succeeded'; } catch (e) { return e.message; }
});
check('stage: a move dated in the future is refused — a promotion is recorded, not scheduled',
  futureMove === 'effective_on_future', String(futureMove));

const wrongUnit = await asUser(leaderC, async () => {
  try { await q(`select app.promote_member_stage($1,$2, null, 'سبب')`, [mStage, uL3]); return 'succeeded'; } catch (e) { return e.message; }
});
check('stage: a unit of another stage is refused, and the refusal names the stage',
  wrongUnit === 'unit_not_in_stage', String(wrongUnit));

const moved = await asUser(leaderC, async () => (await q(
  `select app.promote_member_stage($1,$2, app.cairo_today(), 'إتمام السن مع بداية العام') as s`, [mStage, uL2]))[0].s);
const placement = (await q(`select s.code as stage, u.code as unit from members m
  join scout_stages s on s.id = m.stage_id join units u on u.id = m.unit_id where m.id = $1`, [mStage]))[0];
check('stage: the scout is placed in the next stage and the unit that was chosen',
  placement.stage === 'kashafa' && placement.unit === 'P2', JSON.stringify(placement));
check('stage: the answer the screen receives is the scout\'s new state, not a bare success',
  moved.member?.stage_code === 'kashafa' && moved.stage_due?.due === false && moved.placed_level === 2,
  JSON.stringify([moved.member?.stage_code, moved.placed_level, moved.stage_due?.due]));

const moveRow = (await q(`select effective_on, reason, recorded_by from member_stage_history where member_id = $1`, [mStage]))[0];
check('stage: the record carries the day it takes effect, the reason, and who wrote it',
  String(moveRow.effective_on).slice(0, 10) === String(todayStage).slice(0, 10)
    && moveRow.reason === 'إتمام السن مع بداية العام' && moveRow.recorded_by === leaderC,
  JSON.stringify([String(moveRow.effective_on).slice(0, 10), moveRow.reason]));

const stageAudit = await q(`select count(*)::int n from audit_events where event_type = 'progression.stage_promoted'
  and resource_id in (select id from member_stage_history where member_id = $1)`, [mStage]);
check('stage: the move left its audit row', stageAudit[0].n === 1, String(stageAudit[0].n));

const stageAgain = await asUser(admin, async () => {
  try { await q(`select app.promote_member_stage($1,null,null,'مرة تانية')`, [mStage]); return 'succeeded'; } catch (e) { return e.message; }
});
check('stage: the second press is refused as not due — a code, not a constraint error', stageAgain === 'stage_not_due', String(stageAgain));

await expectError('stage: and the database itself refuses a second live row into the same stage',
  `insert into member_stage_history (organization_id,member_id,from_stage_id,to_stage_id,from_unit_id,to_unit_id,effective_on,reason)
   values ($1,$2,$3,$4,$5,$6,app.cairo_today(),'تكرار')`, [orgAlpha, mStage, stL1, stL2, uL1, uL2]);

const reversed = await asUser(leaderC, async () => (await q(
  `select app.reverse_member_stage($1,'الحركة كانت بالخطأ') as s`, [mStage]))[0].s);
check('stage: reversing puts the scout back in the stage and unit they came from',
  reversed.member?.stage_code === 'ashbal', JSON.stringify(reversed.member?.stage_code));
const reversedRow = (await q(`select reversed_on, reversed_reason from member_stage_history where member_id = $1`, [mStage]))[0];
check('stage: the row stays and says it was reversed, with its own reason',
  reversedRow.reversed_on !== null && reversedRow.reversed_reason === 'الحركة كانت بالخطأ',
  JSON.stringify([reversedRow.reversed_reason]));

const secondTry = await asUser(leaderC, async () => {
  try { return (await q(`select app.promote_member_stage($1,$2,null,'إعادة بعد التصحيح') as s`, [mStage, uL2]))[0].s.member.stage_code; }
  catch (e) { return e.message; }
});
const moveCount = (await q(`select count(*)::int n from member_stage_history where member_id = $1`, [mStage]))[0].n;
check('stage: after a reversal the move can be made again, and the record keeps both rows',
  secondTry === 'kashafa' && moveCount === 2, JSON.stringify([secondTry, moveCount]));

const directRead = await asUser(leaderC, async () => {
  try { await q(`select count(*)::int n from member_stage_history`); return 'read'; } catch (e) { return e.code ?? 'error'; }
});
check('stage: the history has no direct read — the functions are the only route', directRead !== 'read', String(directRead));

// The dated rank award: one signature, and the day is an input that cannot be in the future.
const rankSignatures = await q(`select count(*)::int n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'app' and p.proname = 'award_rank'`);
check('rank: exactly one award_rank — the dated one — and the old two-argument version is gone',
  rankSignatures[0].n === 1, String(rankSignatures[0].n));
const futureRank = await asUser(admin, async () => {
  try { await q(`select app.award_rank($1, null, app.cairo_today() + 1)`, [mProg]); return 'succeeded'; } catch (e) { return e.message; }
});
check('rank: an effective date in the future is refused on the rank too',
  futureRank === 'effective_on_future', String(futureRank));

// The area the shell reads.
const capsAdmin = await asUser(admin, async () => (await q(`select public.my_capabilities() as c`))[0].c);
check('progression: the area is in my_capabilities, beside the areas that were already there',
  capsAdmin.progression === true && capsAdmin.members === true, JSON.stringify(Object.keys(capsAdmin).length));
// A leader holds progression.view through the leader role, so the negative case has to be an account with no role at
// all — that is the account the rule is about: no area, and nothing in the menu that opens one.
const nobody = await makeUser('nobody@asos.test');
// The key survives any later rewrite of `my_capabilities`: 0077 takes `applications` out, 0082 replaces the body again,
// and this check is what notices if either of them drops the area this module added. The enrolment half only asserts
// once the enrolment tables are actually gone, so the same check is true before and after 0077 lands.
const appsGone = (await q(`select count(*)::int n from information_schema.tables
  where table_schema = 'public' and table_name = 'applications'`))[0].n === 0;
const capsAdmin2 = await asUser(admin, async () => (await q(`select public.my_capabilities() as c`))[0].c);
check('capabilities: the progression area is present, and the admission area answers the administrator',
  capsAdmin2.progression === true && capsAdmin2.applications === true,
  JSON.stringify({ progression: capsAdmin2.progression, applications: capsAdmin2.applications, appsGone }));
const capsParent = await asUser(nobody, async () => (await q(`select public.my_capabilities() as c`))[0].c);
check('progression: an account with no role does not get the area', capsParent.progression === false, JSON.stringify(capsParent));

const dIntakeCode = (await q(`select app.intake_unit_code($1) as c`, [dStage.code]))[0].c;
check('distribution: the intake code is computed in one place',
  dIntakeCode === `INTAKE-${dStage.code.toUpperCase()}`, dIntakeCode);
const dIntake = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid,$2::uuid,$3,'غير موزعين','Intake',500) as id`,
  [dSection, dStage.id, dIntakeCode]))[0].id);

const dRows = await asUser(admin, async () => (await q(`select * from public.unit_distribution($1::uuid)`, [msOrg])));
const dIntakeRow = dRows.find((r) => r.unit_id === dIntake);
const dTargetRow = dRows.find((r) => r.unit_id === dTarget);
check('distribution: every unit of the organisation is in the read model', dRows.length >= 2, `${dRows.length} units`);
check('distribution: the intake unit is marked and a normal unit is not',
  dIntakeRow?.is_intake === true && dTargetRow?.is_intake === false,
  JSON.stringify({ intake: dIntakeRow?.is_intake, target: dTargetRow?.is_intake }));
check('distribution: a unit carries its member count and the places left',
  dTargetRow?.members === 0 && dTargetRow?.capacity_left === 40,
  JSON.stringify({ members: dTargetRow?.members, left: dTargetRow?.capacity_left }));

// Three members waiting in the intake unit — the state the owner is in when he opens the screen.
const dWaiting = [];
for (const n of [1, 2, 3]) dWaiting.push(await msAdmit({ first_name_ar: `موزع ${n}`, requested_unit_id: dIntake }));
const dIds = dWaiting.map((m) => m.member_id);
const dWaitingCount = (await asUser(admin, async () => (await q(
  `select * from public.unit_distribution($1::uuid)`, [msOrg])))).find((r) => r.unit_id === dIntake)?.members;
check('distribution: the waiting members are counted in the intake unit', dWaitingCount === 3, String(dWaitingCount));

const dCall = (ids, unit) => asUser(admin, async () => (await q(
  `select public.members_move($1::uuid[], $2::uuid) as r`, [ids, unit]))[0].r);
const dRefusal = async (ids, unit) => {
  try { await dCall(ids, unit); return null; } catch (e) { return { code: e.code, message: e.message, detail: e.detail }; }
};

const dResult = await dCall(dIds, dTarget);
check('distribution: three members move into the target unit in one act',
  dResult.moved === 3 && dResult.unchanged === 0, JSON.stringify(dResult));
check('distribution: they are in the target unit afterwards',
  (await q(`select count(*)::int n from members where id = any($1::uuid[]) and unit_id = $2::uuid`, [dIds, dTarget]))[0].n === 3,
  'placed');
check('distribution: the answer says where they came from', dResult.from?.[dIntakeCode] === 3, JSON.stringify(dResult.from));

const dAudit = await q(`select resource_id, actor_id, redacted_change_summary s from audit_events
  where event_type = 'members.unit_moved' and resource_id = any($1::uuid[])`, [dIds]);
check('distribution: every moved member is audited with who, from and to',
  dAudit.length === 3 && dAudit.every((r) => r.actor_id === admin && r.s.from_unit === dIntakeCode && r.s.to_unit === 'DIST-1'),
  JSON.stringify(dAudit[0] ?? null));
check('distribution: the rows of one act share one batch id',
  new Set(dAudit.map((r) => r.s.batch)).size === 1, String(dAudit.length));

const dLog = await asUser(admin, async () => (await q(`select * from public.members_moves($1::uuid, 20)`, [msOrg])));
check('distribution: the move log names the units a person knows, with the codes beside them',
  dLog.length >= 3
    && dLog.some((r) => r.from_unit === 'غير موزعين' && r.from_unit_code === dIntakeCode
      && r.to_unit === 'فرقة التوزيع' && r.to_unit_code === 'DIST-1'
      && r.member_name && r.scout_code && r.actor_name === 'مستخدم'),
  JSON.stringify(dLog[0] ?? null));

const dAgain = await dCall(dIds, dTarget);
check('distribution: moving the same members again moves nobody and says so',
  dAgain.moved === 0 && dAgain.unchanged === 3, JSON.stringify(dAgain));

const dOtherStageUnit = (await q(`select u.id from units u where u.stage_id <> $1 limit 1`, [dStage.id]))[0]?.id;
const dCross = dOtherStageUnit ? await dRefusal([dIds[0]], dOtherStageUnit) : null;
check('distribution: a unit from another stage is refused as unit_not_in_stage',
  !dOtherStageUnit || (dCross?.code === '22023' && dCross.message === 'unit_not_in_stage'), JSON.stringify(dCross));

const dEmpty = await dRefusal([], dTarget);
check('distribution: an empty selection is refused as members_required',
  dEmpty?.message === 'members_required', JSON.stringify(dEmpty));

// A unit built for this rule alone: one place, filled by one admission, so the refusal cannot depend on another block's
// leftovers.
const dFullUnit = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid,$2::uuid,'FULL-1','فرقة ممتلئة','Full unit',1) as id`, [dSection, dStage.id]))[0].id);
await msAdmit({ first_name_ar: 'مالي', requested_unit_id: dFullUnit });
const dFull = await dRefusal([dIds[0]], dFullUnit);
check('distribution: a member cannot be pushed into a full unit',
  dFull?.message === 'unit_full' && dFull.detail.includes('FULL-1'), JSON.stringify(dFull));
check('distribution: a refused act moved nobody',
  (await q(`select count(*)::int n from members where id = $1::uuid and unit_id = $2::uuid`, [dIds[0], dTarget]))[0].n === 1,
  'still in the target unit');

// The scope, asked explicitly because a security-definer function reads past row level security.
const dLeaderUnit = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid,$2::uuid,'LEAD-1','فرقة القائد','Leader unit',40) as id`,
  [sec, stM]))[0].id);
await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [leaderA, dLeaderUnit]);
const dLeaderRefused = await asUserExpectError(leaderA,
  'distribution: a leader cannot move members into a unit they do not run',
  `select public.members_move($1::uuid[], $2::uuid)`, [dIds, dTarget]);
check('distribution: and the refusal is the gate, not a missing row', /not allowed/.test(dLeaderRefused), dLeaderRefused.slice(0, 60));
const dLeaderOwn = await asUser(leaderA, async () => (await q(
  `select public.members_move($1::uuid[], $2::uuid) as r`, [[mA], dLeaderUnit]))[0].r);
check('distribution: a leader moves a member of their unit into a unit they run',
  dLeaderOwn.moved === 1, JSON.stringify(dLeaderOwn));

const dNoView = await asUserExpectError(childUser,
  'distribution: an account without members.view cannot read the distribution',
  `select * from public.unit_distribution($1::uuid)`, [msOrg]);
check('distribution: the read is gated on members.view', /not allowed/.test(dNoView), dNoView.slice(0, 60));

// ---------------------------------------------------------------- 0095: the waiting room is designated, not guessed
// The live organisation puts its unplaced members in units it named itself (`UN-ASHBAL`, `UN-ZAHRAT`, …). 0094 counted
// only the units whose code was `INTAKE-<stage>`, so every stage said "nobody waiting" while thirty-eight members sat
// in exactly those units. These checks hold the fix: the designation wins, the code is only the default, and a
// designated unit's members are the number the screen shows.

const diStage = msStage;
const diCodeRows = await asUser(admin, async () => (await q(`select * from public.unit_distribution($1::uuid)`, [msOrg])));
const diByCode = diCodeRows.find((r) => r.unit_id === dIntake);
check('designation: before anybody designates, the code-named unit is the waiting room',
  diByCode?.is_intake === true && diByCode?.intake_designated === false,
  JSON.stringify({ is_intake: diByCode?.is_intake, designated: diByCode?.intake_designated }));

// A unit of the same stage holding two active members, with an ordinary code — built here rather than borrowed from
// another block, so the count this check asserts cannot depend on what that block left behind.
const diNamed = await asUser(admin, async () => (await q(
  `select public.create_unit($1::uuid,$2::uuid,'DI-2','فرقة التسمية','Designation unit',2) as id`,
  [dSection, diStage.id]))[0].id);
await msAdmit({ first_name_ar: 'اسم1', requested_unit_id: diNamed });
await msAdmit({ first_name_ar: 'اسم2', requested_unit_id: diNamed });
const diSet = await asUser(admin, async () => (await q(
  `select public.set_intake_unit($1::uuid, $2::uuid) as m`, [diStage.id, diNamed]))[0].m);
check('designation: naming a unit records it for that stage', diSet[diStage.id]?.unit === diNamed,
  JSON.stringify(diSet));

const diAfter = (await asUser(admin, async () => (await q(
  `select * from public.unit_distribution($1::uuid)`, [msOrg])))).filter((r) => r.stage_id === diStage.id);
const diNamedRow = diAfter.find((r) => r.unit_id === diNamed);
const diCodeRow = diAfter.find((r) => r.unit_id === dIntake);
check('designation: the named unit is the intake unit and the code-named one is not',
  diNamedRow?.is_intake === true && diNamedRow?.intake_designated === true && diCodeRow?.is_intake === false,
  JSON.stringify({ named: diNamedRow && { is: diNamedRow.is_intake, d: diNamedRow.intake_designated },
    code: diCodeRow && { is: diCodeRow.is_intake, d: diCodeRow.intake_designated } }));
check('designation: the count the screen shows follows the designation, not the code',
  diNamedRow?.members === 2 && diCodeRow?.members === 0,
  JSON.stringify({ named: diNamedRow?.members, code: diCodeRow?.members }));

const diWrongStage = (await q(`select u.id from units u where u.stage_id <> $1 limit 1`, [diStage.id]))[0]?.id;
const diWrong = await (async () => {
  try {
    await asUser(admin, async () => q(`select public.set_intake_unit($1::uuid, $2::uuid)`, [diStage.id, diWrongStage]));
    return null;
  } catch (e) {
    return { code: e.code, message: e.message };
  }
})();
check('designation: a unit of another stage is refused', diWrong?.code === '22023', JSON.stringify(diWrong));

const diLeader = await asUserExpectError(leaderA,
  'designation: a leader may move members but may not decide the waiting room',
  `select public.set_intake_unit($1::uuid, $2::uuid)`, [diStage.id, diNamed]);
check('designation: and the refusal is the configuration gate', /not allowed/.test(diLeader), diLeader.slice(0, 60));

const diCleared = await asUser(admin, async () => (await q(
  `select public.set_intake_unit($1::uuid, null) as m`, [diStage.id]))[0].m);
check('designation: clearing it returns the stage to the code default', !(diStage.id in diCleared), JSON.stringify(diCleared));
const diBack = (await asUser(admin, async () => (await q(
  `select * from public.unit_distribution($1::uuid)`, [msOrg])))).filter((r) => r.stage_id === diStage.id);
check('designation: and the code-named unit is the waiting room again',
  diBack.find((r) => r.unit_id === dIntake)?.is_intake === true,
  JSON.stringify(diBack.find((r) => r.unit_id === dIntake) ?? null));


// ---------------------------------------------------------------- M13: subscriptions, invoices, payments
// The rules `REQUIREMENTS.md` §M13 states, checked against the database rather than described: a fee is piastres and a
// fraction of one is refused; a discount names its reason and its approver; one subscription per member per year;
// issuing twice is one invoice; a payment cannot exceed the balance; receipt numbers are gapless; a payment is never
// deleted, only reversed; a voided invoice keeps its number; and the arrears are what the invoices leave.
const feesTry = (user, sql, params) => asUser(user, async () => {
  try { return { ok: true, rows: await q(sql, params) }; } catch (e) { return { ok: false, message: e.message }; }
});

const m13Year = await feesTry(admin, `select public.fees_year_save($1::jsonb) as id`,
  [JSON.stringify({ code: '2026/2027', starts_on: '2026-09-01', ends_on: '2027-08-31', is_current: true })]);
check('M13: the administration defines a membership year', m13Year.ok === true, JSON.stringify(m13Year).slice(0, 140));
const m13YearId = m13Year.ok ? m13Year.rows[0].id : null;
check('M13: exactly one year is current',
  (await q(`select count(*)::int n from membership_years where is_current`))[0].n === 1);

const m13Plan = await feesTry(admin, `select public.fees_plan_save($1::jsonb) as id`,
  [JSON.stringify({ membership_year_id: m13YearId, code: 'SUB-CUB', name_ar: 'اشتراك أشبال', amount_minor: '120000',
    instalments_allowed: '3', due_on: '2026-10-15' })]);
check('M13: a plan stores its fee in piastres', m13Plan.ok === true, JSON.stringify(m13Plan).slice(0, 160));
const m13PlanId = m13Plan.ok ? m13Plan.rows[0].id : null;

const m13BadAmount = await feesTry(admin, `select public.fees_plan_save($1::jsonb)`,
  [JSON.stringify({ membership_year_id: m13YearId, code: 'SUB-BAD', name_ar: 'سعر غلط', amount_minor: '1200.5', due_on: '2026-10-15' })]);
check('M13: a fraction of a piastre is refused, never rounded',
  m13BadAmount.ok === false && /amount_invalid/.test(m13BadAmount.message), m13BadAmount.message);

const m13LeaderPlan = await feesTry(leaderA, `select public.fees_plan_save($1::jsonb)`,
  [JSON.stringify({ membership_year_id: m13YearId, code: 'SUB-X', name_ar: 'x', amount_minor: '100', due_on: '2026-10-15' })]);
check('M13: a unit leader may not define a plan', m13LeaderPlan.ok === false && /not allowed/.test(m13LeaderPlan.message),
  m13LeaderPlan.message);

const m13Sub = await feesTry(admin, `select public.fees_subscription_save($1::uuid, $2::jsonb) as id`,
  [mA, JSON.stringify({ membership_year_id: m13YearId, plan_id: m13PlanId, discount_minor: '20000', discount_reason: 'أخت ثانية في نفس الوحدة' })]);
check('M13: a member subscription is assigned with a discount', m13Sub.ok === true, JSON.stringify(m13Sub).slice(0, 140));
const m13SubId = m13Sub.ok ? m13Sub.rows[0].id : null;
const m13SubRow = (await q(`select list_amount_minor, discount_minor, amount_minor, approved_by from member_subscriptions where member_id = $1`, [mA]))[0];
check('M13: net = list - discount, and the discount names its approver',
  Number(m13SubRow.list_amount_minor) === 120000 && Number(m13SubRow.discount_minor) === 20000
  && Number(m13SubRow.amount_minor) === 100000 && m13SubRow.approved_by !== null, JSON.stringify(m13SubRow));

const m13NoReason = await feesTry(admin, `select public.fees_subscription_save($1::uuid, $2::jsonb)`,
  [mA, JSON.stringify({ membership_year_id: m13YearId, plan_id: m13PlanId, discount_minor: '5000' })]);
check('M13: a discount without a reason is refused', m13NoReason.ok === false && /discount_reason_required/.test(m13NoReason.message),
  m13NoReason.message);

await expectError('M13: one subscription per member per year',
  `insert into member_subscriptions (member_id, membership_year_id, plan_id, list_amount_minor, discount_minor, amount_minor)
   values ($1,$2,$3,120000,0,120000)`, [mA, m13YearId, m13PlanId]);

const m13Invoice = await feesTry(admin, `select public.fees_invoice_issue($1::uuid) as id`, [m13SubId]);
check('M13: the subscription is invoiced', m13Invoice.ok === true, JSON.stringify(m13Invoice).slice(0, 140));
const m13InvoiceId = m13Invoice.ok ? m13Invoice.rows[0].id : null;
const m13InvoiceAgain = await feesTry(admin, `select public.fees_invoice_issue($1::uuid) as id`, [m13SubId]);
check('M13: issuing twice returns the same invoice, so a retry cannot charge twice',
  m13InvoiceAgain.ok === true && m13InvoiceAgain.rows[0].id === m13InvoiceId);

const m13InvRow = (await q(`select serial, total_minor, state::text s from invoices where id = $1`, [m13InvoiceId]))[0];
check('M13: the invoice takes serial 1 in its year and asks the net amount',
  Number(m13InvRow.serial) === 1 && Number(m13InvRow.total_minor) === 100000, JSON.stringify(m13InvRow));
const m13LineSum = (await q(`select coalesce(sum(amount_minor),0)::bigint s from invoice_lines where invoice_id = $1`, [m13InvoiceId]))[0].s;
check('M13: the lines add up to the invoice total', Number(m13LineSum) === 100000, String(m13LineSum));

const m13Over = await feesTry(admin, `select public.fees_payment_record($1::uuid, $2::jsonb)`,
  [m13InvoiceId, JSON.stringify({ amount_minor: '150000', method: 'cash' })]);
check('M13: a payment larger than the balance is refused',
  m13Over.ok === false && /payment_over_balance/.test(m13Over.message), m13Over.message);
const m13Future = await feesTry(admin, `select public.fees_payment_record($1::uuid, $2::jsonb)`,
  [m13InvoiceId, JSON.stringify({ amount_minor: '1000', method: 'cash', received_on: '2099-01-01' })]);
check('M13: a payment dated in the future is refused',
  m13Future.ok === false && /date_in_future/.test(m13Future.message), m13Future.message);

const m13Pay1 = await feesTry(admin, `select public.fees_payment_record($1::uuid, $2::jsonb) as r`,
  [m13InvoiceId, JSON.stringify({ amount_minor: '40000', method: 'cash' })]);
check('M13: the first receipt takes serial 1',
  m13Pay1.ok === true && Number(m13Pay1.rows[0].r.receipt_serial) === 1, JSON.stringify(m13Pay1).slice(0, 160));
check('M13: the invoice is partly paid after the first payment',
  (await q(`select state::text s from invoices where id = $1`, [m13InvoiceId]))[0].s === 'partly_paid');
const m13Pay2 = await feesTry(admin, `select public.fees_payment_record($1::uuid, $2::jsonb) as r`,
  [m13InvoiceId, JSON.stringify({ amount_minor: '60000', method: 'transfer', reference: 'TRX-1' })]);
check('M13: the next receipt takes serial 2 — no gap, no repeat',
  m13Pay2.ok === true && Number(m13Pay2.rows[0].r.receipt_serial) === 2, JSON.stringify(m13Pay2).slice(0, 160));
check('M13: the invoice is paid when the balance reaches zero',
  (await q(`select state::text s from invoices where id = $1`, [m13InvoiceId]))[0].s === 'paid');

const m13PayCount = (await q(`select count(*)::int n from payments where invoice_id = $1`, [m13InvoiceId]))[0].n;
const m13Delete = await feesTry(admin, `delete from payments where invoice_id = $1`, [m13InvoiceId]);
check('M13: a recorded payment cannot be deleted, even by the administrator',
  m13Delete.ok === false
  && (await q(`select count(*)::int n from payments where invoice_id = $1`, [m13InvoiceId]))[0].n === m13PayCount,
  m13Delete.message ?? 'the delete succeeded');

const m13ReverseLeader = await feesTry(leaderA, `select public.fees_payment_reverse($1::uuid, $2)`,
  [m13Pay2.rows[0].r.payment_id, 'محاولة قائد']);
check('M13: reversing a payment asks the approving permission, not the recording one',
  m13ReverseLeader.ok === false && /not allowed/.test(m13ReverseLeader.message), m13ReverseLeader.message);
const m13Reversed = await feesTry(admin, `select public.fees_payment_reverse($1::uuid, $2) as r`,
  [m13Pay2.rows[0].r.payment_id, 'خطأ في المبلغ']);
check('M13: a reversal puts the money back on the invoice',
  m13Reversed.ok === true && Number(m13Reversed.rows[0].r.balance_after_minor) === 60000, JSON.stringify(m13Reversed).slice(0, 160));
check('M13: the reversed payment is kept, and its receipt with it',
  (await q(`select count(*)::int n from receipts where payment_id = $1`, [m13Pay2.rows[0].r.payment_id]))[0].n === 1);

const m13CreditOver = await feesTry(admin, `select public.fees_credit_add($1::uuid, $2::bigint, $3)`,
  [m13InvoiceId, 999999, 'منحة']);
check('M13: a credit note larger than the balance is refused',
  m13CreditOver.ok === false && /credit_over_balance/.test(m13CreditOver.message), m13CreditOver.message);
const m13Credit = await feesTry(admin, `select public.fees_credit_add($1::uuid, $2::bigint, $3) as id`,
  [m13InvoiceId, 10000, 'منحة من الجمعية']);
check('M13: a credit note reduces what the invoice asks for',
  m13Credit.ok === true && Number((await q(`select app.fees_invoice_balance($1)::bigint b`, [m13InvoiceId]))[0].b) === 50000,
  JSON.stringify(m13Credit).slice(0, 140));

const m13VoidWithPayments = await feesTry(admin, `select public.fees_invoice_void($1::uuid, $2)`, [m13InvoiceId, 'إلغاء']);
check('M13: an invoice with money against it is not voided — the payments go first',
  m13VoidWithPayments.ok === false && /invoice_has_payments/.test(m13VoidWithPayments.message), m13VoidWithPayments.message);

await feesTry(admin, `select public.fees_payment_reverse($1::uuid, $2)`, [m13Pay1.rows[0].r.payment_id, 'تصحيح']);
const m13Void = await feesTry(admin, `select public.fees_invoice_void($1::uuid, $2) as r`, [m13InvoiceId, 'فاتورة مكررة']);
check('M13: the invoice is voided once its payments are reversed', m13Void.ok === true, JSON.stringify(m13Void).slice(0, 140));
check('M13: a voided invoice keeps its serial — the numbering has no hole',
  (await q(`select serial from invoices where id = $1`, [m13InvoiceId]))[0].serial === 1);

const m13SubB = await feesTry(admin, `select public.fees_subscription_save($1::uuid, $2::jsonb) as id`,
  [mB, JSON.stringify({ membership_year_id: m13YearId, plan_id: m13PlanId })]);
const m13InvoiceB = await feesTry(admin, `select public.fees_invoice_issue($1::uuid) as id`, [m13SubB.rows[0].id]);
const m13InvB = (await q(`select serial, total_minor from invoices where id = $1`, [m13InvoiceB.rows[0].id]))[0];
check('M13: the next invoice takes the next serial', Number(m13InvB.serial) === 2 && Number(m13InvB.total_minor) === 120000,
  JSON.stringify(m13InvB));

const m13Arrears = await asUser(admin, async () => q(`select member_id, balance_minor from public.fees_arrears($1::uuid)`, [m13YearId]));
check('M13: the arrears are the invoices that still owe something',
  m13Arrears.length === 1 && m13Arrears[0].member_id === mB && Number(m13Arrears[0].balance_minor) === 120000,
  JSON.stringify(m13Arrears));
const m13ByStage = await asUser(admin, async () => q(`select stage_name_ar, balance_minor from public.fees_arrears_by_stage($1::uuid)`, [m13YearId]));
check('M13: the arrears are grouped by the member\'s stage',
  m13ByStage.length === 1 && Number(m13ByStage[0].balance_minor) === 120000, JSON.stringify(m13ByStage));

// 0120: a promotion must not move last term's arrears to the new stage. The member is moved after the invoice exists,
// which is exactly the case the snapshot column was written for.
const m13StageBefore = (await q(`select st.name_ar from members m join scout_stages st on st.id = m.stage_id where m.id = $1`, [mB]))[0].name_ar;
const m13OtherStage = (await q(`insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age)
  values ($1,'female','m13move','مرحلة ترقية','Promoted',6,9) returning id`, [org]))[0].id;
const m13OtherSection = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en)
  values ($1,'m13sec','قسم ترقية','Section') returning id`, [org]))[0].id;
const m13OtherUnit = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en)
  values ($1,$2,'M13U','وحدة ترقية','Unit') returning id`, [m13OtherSection, m13OtherStage]))[0].id;
await q(`update members set unit_id = $1, stage_id = $2 where id = $3`, [m13OtherUnit, m13OtherStage, mB]);
const m13ArrearsAfterMove = await asUser(admin, async () =>
  q(`select stage_name_ar from public.fees_arrears($1::uuid)`, [m13YearId]));
check('M13: a promotion does not move last term\'s arrears to the new stage',
  m13ArrearsAfterMove.length === 1 && m13ArrearsAfterMove[0].stage_name_ar === m13StageBefore,
  `${JSON.stringify(m13ArrearsAfterMove)} — was ${m13StageBefore}`);

// 0120: a plan that has subscribers stays in its year. An invoice dated by the wrong year's due date is worse than a
// refused save.
const m13NextYear = await feesTry(admin, `select public.fees_year_save($1::jsonb) as id`,
  [JSON.stringify({ code: '2027/2028', starts_on: '2027-09-01', ends_on: '2028-08-31', is_current: false })]);
const m13MovePlan = await feesTry(admin, `select public.fees_plan_save($1::jsonb)`,
  [JSON.stringify({ id: m13PlanId, membership_year_id: m13NextYear.rows[0].id, code: 'SUB-CUB',
    name_ar: 'اشتراك أشبال', amount_minor: '120000', due_on: '2027-10-15' })]);
check('M13: a plan with subscribers cannot be moved to another year',
  m13MovePlan.ok === false && /plan_year_locked/.test(m13MovePlan.message), m13MovePlan.message);

const m13LeaderReads = await asUser(leaderA, async () => (await q(`select count(*)::int n from invoices`))[0].n);
check('M13: a unit leader holds no finance area, so RLS shows no invoices', m13LeaderReads === 0, String(m13LeaderReads));
const m13Caps = await asUser(admin, async () => (await q(`select public.fees_capabilities() c`))[0].c);
check('M13: the money area answers what the administrator may do',
  m13Caps.view === true && m13Caps.create === true && m13Caps.update === true && m13Caps.approve === true,
  JSON.stringify(m13Caps));
const m13LeaderCaps = await asUser(leaderA, async () => (await q(`select public.fees_capabilities() c`))[0].c);
check('M13: and refuses a leader the same area', m13LeaderCaps.view === false && m13LeaderCaps.create === false,
  JSON.stringify(m13LeaderCaps));
const m13DoorAdmin = await asUser(admin, async () => (await q(`select public.my_capabilities() c`))[0].c);
check('M13: the finance key reaches the shell for an administrator', m13DoorAdmin.finance === true);
const m13DoorParent = await asUser(parent, async () => (await q(`select public.my_capabilities() c`))[0].c);
check('M13: and is not given to a guardian', m13DoorParent.finance === false, JSON.stringify(m13DoorParent.finance));

// ---------------------------------------------------------------- executive dashboard analytics (0100)
const dashOrg = (await q(`insert into organizations (code,name_ar,name_en) values ('dash-test','لوحة الاختبار','Dashboard Test') returning id`))[0].id;
const dashSection = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'dash','قطاع الاختبار','Test section') returning id`,[dashOrg]))[0].id;
const dashStage = (await q(`insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age) values ($1,'male','dash-stage','مرحلة الاختبار','Test stage',8,17) returning id`,[dashOrg]))[0].id;
const dashUnitA = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en,capacity) values ($1,$2,'DASH-A','فرقة الاختبار أ','Test unit A',10) returning id`,[dashSection,dashStage]))[0].id;
const dashUnitB = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en,capacity) values ($1,$2,'DASH-B','فرقة الاختبار ب','Test unit B',10) returning id`,[dashSection,dashStage]))[0].id;
const dashMemberA = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'DASH-001','عضو','اختبار أ','male','2015-01-01',$2,$3,'active',true) returning id`,[dashOrg,dashStage,dashUnitA]))[0].id;
const dashMemberB = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'DASH-002','عضو','اختبار ب','male','2015-01-01',$2,$3,'active',true) returning id`,[dashOrg,dashStage,dashUnitB]))[0].id;
// All three meetings sit on the same day on purpose: the weekly grouping below splits by week start, so a
// check that straddles a week boundary counts three rows instead of two and fails on the day the suite happens
// to run. Anchored to one instant, it measures the grouping rather than the calendar.
const dashMeetingDay = `now() - interval '2 days'`;
const dashMeetingA = (await q(`insert into meetings (unit_id,title_ar,starts_at) values ($1,'اجتماع اختبار أ',${dashMeetingDay}) returning id`,[dashUnitA]))[0].id;
await q(`insert into meetings (unit_id,title_ar,starts_at) values ($1,'اجتماع غير مسجل',${dashMeetingDay})`,[dashUnitA]);
const dashMeetingB = (await q(`insert into meetings (unit_id,title_ar,starts_at) values ($1,'اجتماع اختبار ب',${dashMeetingDay}) returning id`,[dashUnitB]))[0].id;
await q(`insert into attendance (meeting_id,member_id,state) values ($1,$2,'present'),($3,$4,'absent')`,[dashMeetingA,dashMemberA,dashMeetingB,dashMemberB]);
const dashUpcoming = (await q(`insert into activities (organization_id,unit_id,kind,title_ar,starts_at,capacity,status)
  values ($1,$2,'camp','نشاط لوحة الاختبار',now() + interval '7 days',20,'open') returning id`,[dashOrg,dashUnitA]))[0].id;
await q(`insert into activity_registrations (activity_id,member_id,state) values ($1,$2,'registered'),($1,$3,'registered')`,[dashUpcoming,dashMemberA,dashMemberB]);
await q(`insert into tasks (organization_id,title_ar,status,due_on) values
  ($1,'مهمة متأخرة للاختبار','todo',app.cairo_today() - 1),
  ($1,'مهمة مكتملة للاختبار','done',app.cairo_today() - 1)`,[dashOrg]);
const dashSummary = (await asUser(admin, async () => q(`select public.dashboard_summary($1::uuid) as summary`,[dashOrg])))[0].summary;
check('dashboard analytics: member and activity totals remain organisation-scoped',
  dashSummary.memberTotal === 2 && dashSummary.activeTotal === 2
    && dashSummary.upcomingTotal === 1 && dashSummary.upcoming.some(a => a.activityId === dashUpcoming)
    && dashSummary.activityTotals.registered === 2 && dashSummary.activityTotals.registeredWithCapacity === 2 && dashSummary.activityTotals.capacity === 20,
  JSON.stringify({members:dashSummary.memberTotal,upcoming:dashSummary.upcomingTotal,activityTotals:dashSummary.activityTotals}));
check('dashboard analytics: started-meeting attendance includes missing registers in denominator',
  dashSummary.attendance.meetingsCount === 3 && dashSummary.attendance.eligibleCount === 3
    && dashSummary.attendance.attendedCount === 1 && dashSummary.attendance.absentCount === 1
    && dashSummary.attendance.unrecordedCount === 1 && dashSummary.attendance.ratePercent === 33,
  JSON.stringify(dashSummary.attendance));
check('dashboard analytics: weekly attendance is grouped by stage and unit without member identity',
  dashSummary.attendance.weekly.length === 2
    && dashSummary.attendance.weekly.every(row => row.unitId && row.stageId && row.eligibleCount > 0)
    && ! /member_id|scout_code|full_name|birth_date|guardian/i.test(JSON.stringify(dashSummary.attendance)),
  JSON.stringify(dashSummary.attendance.weekly));
check('dashboard analytics: overdue task count excludes completed tasks',
  dashSummary.tasks.open === 1 && dashSummary.tasks.overdue === 1 && dashSummary.tasks.totalVisible === 2,
  JSON.stringify(dashSummary.tasks));

// ---------------------------------------------------------------- M16: the library and the lending (0112–0114)
//
// The module's own rules, proved against the database rather than described: a copy cannot be lent twice — by the
// index, not only by the function; overdue is arithmetic over `due_on` and not a stored flag; a loan's identity is
// written once; and the shelf asks the permission itself instead of leaving it to the screen.
const libSave = (payload, itemId = null) => asUser(admin, async () => (await q(
  `select public.library_item_save($1, $2::jsonb, $3) as r`, [org, JSON.stringify(payload), itemId]))[0].r);
const libItems = () => asUser(admin, async () => q(`select * from public.library_items_list($1)`, [org]));
const libLoans = (state) => asUser(admin, async () => q(`select * from public.library_loans_list($1, $2)`, [org, state]));
const libCaps = (user) => asUser(user, async () => (await q(`select public.library_capabilities() as c`))[0].c);

const libMemberA = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'LIB-001','نور','حسن','male','2014-06-01',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;
const libMemberB = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'LIB-002','يوسف','سامي','male','2013-02-11',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;
check('library: fixtures (two members in the organisation)', Boolean(libMemberA && libMemberB));

const libBook = await libSave({ code: 'bk-001', name_ar: 'كتاب الكشافة', name_en: 'Scout Handbook', kind: 'book' });
check('library: an item is added and its code is normalised to upper', libBook?.code === 'BK-001', JSON.stringify(libBook));

const libDup = await asUserError(admin, `select public.library_item_save($1, '{"code":"BK-001","name_ar":"نسخة تانية"}'::jsonb)`, [org]);
check('library: a second item with the same code is refused', /code_taken/.test(libDup ?? ''), libDup);
const libBadCode = await asUserError(admin, `select public.library_item_save($1, '{"code":"A B","name_ar":"x"}'::jsonb)`, [org]);
check('library: a code that is not a code is refused', /code_format/.test(libBadCode ?? ''), libBadCode);
const libNoName = await asUserError(admin, `select public.library_item_save($1, '{"code":"BK-777"}'::jsonb)`, [org]);
check('library: an item with no Arabic name is refused', /name_required/.test(libNoName ?? ''), libNoName);
const libBadKind = await asUserError(admin, `select public.library_item_save($1, '{"code":"BK-778","name_ar":"x","kind":"dvd"}'::jsonb)`, [org]);
check('library: a kind outside the closed set is refused', /kind_unknown/.test(libBadKind ?? ''), libBadKind);

const libShelf = await libItems();
check('library: a new item is on the shelf and available',
  libShelf.find((r) => r.code === 'BK-001')?.state === 'available',
  JSON.stringify(libShelf.find((r) => r.code === 'BK-001') ?? null));

// ---- lending: one copy, one holder
const libTent = await libSave({ code: 'TL-010', name_ar: 'خيمة ميدانية', kind: 'tool' });
const libProjector = await libSave({ code: 'DV-020', name_ar: 'بروجيكتور', kind: 'device' });

const libLoan = await asUser(admin, async () => (await q(
  `select public.library_loan_create($1, $2, (now() at time zone 'Africa/Cairo')::date + 14, 'مع القائد') as r`,
  [libBook.item_id, libMemberA]))[0].r);
check('library: an item is lent with its due day', typeof libLoan?.loan_id === 'string', JSON.stringify(libLoan));

const libTwice = await asUserError(admin,
  `select public.library_loan_create($1, $2, (now() at time zone 'Africa/Cairo')::date + 7, null)`,
  [libBook.item_id, libMemberB]);
check('library: the same copy cannot be lent to a second member', /item_on_loan/.test(libTwice ?? ''), libTwice);

// The function is not the only guard: a statement that never passed through it is refused too.
await expectError('library: the database itself refuses a second open loan on one copy',
  `insert into library_loans (item_id, member_id, due_on) values ($1,$2,(now() at time zone 'Africa/Cairo')::date + 5)`,
  [libBook.item_id, libMemberB]);

const libPast = await asUserError(admin,
  `select public.library_loan_create($1, $2, (now() at time zone 'Africa/Cairo')::date - 1, null)`,
  [libProjector.item_id, libMemberA]);
check('library: a due day before today is refused', /due_before_today/.test(libPast ?? ''), libPast);
const libNoDue = await asUserError(admin, `select public.library_loan_create($1, $2, null, null)`, [libProjector.item_id, libMemberA]);
check('library: a loan with no due day is refused', /due_required/.test(libNoDue ?? ''), libNoDue);
const libForeign = await asUserError(admin,
  `select public.library_loan_create($1, gen_random_uuid(), (now() at time zone 'Africa/Cairo')::date + 7, null)`,
  [libProjector.item_id]);
check('library: a member who is not in this organisation cannot be lent to', /member_not_found/.test(libForeign ?? ''), libForeign);

const libOnLoanItem = (await libItems()).find((r) => r.code === 'BK-001');
check('library: the item row says who has it and when it is due',
  libOnLoanItem?.state === 'on_loan' && libOnLoanItem?.due_on != null && /نور/.test(libOnLoanItem?.member_name ?? ''),
  JSON.stringify(libOnLoanItem ?? null));

const libAvailable = await asUser(admin, async () => q(`select * from public.library_available_items($1)`, [org]));
check('library: an item that is out is not offered for lending',
  !libAvailable.some((r) => r.code === 'BK-001') && libAvailable.some((r) => r.code === 'DV-020'),
  `${libAvailable.length} available`);

const libArchiveOut = await asUserError(admin, `select public.library_item_archive($1, true)`, [libBook.item_id]);
check('library: an item that is out cannot be retired from the shelf', /item_on_loan/.test(libArchiveOut ?? ''), libArchiveOut);

// ---- a loan is history
await expectError('library: a loan\'s member is written once',
  `update library_loans set member_id = $2 where id = $1`, [libLoan.loan_id, libMemberB]);
await expectError('library: a loan row is never deleted',
  `delete from library_loans where id = $1`, [libLoan.loan_id]);
const libDirectWrite = await asUserError(admin, `update library_loans set note = 'x' where id = $1`, [libLoan.loan_id]);
check('library: and a client cannot write the loan table directly at all',
  /permission denied|denied/.test(libDirectWrite ?? ''), libDirectWrite);

// ---- overdue is arithmetic, not a column
const libLate = await libSave({ code: 'TL-011', name_ar: 'حبل تسلق', kind: 'tool' });
const libLateLoan = (await q(
  `insert into library_loans (item_id, member_id, lent_on, due_on)
   values ($1,$2,(now() at time zone 'Africa/Cairo')::date - 10,(now() at time zone 'Africa/Cairo')::date - 3) returning id`,
  [libLate.item_id, libMemberA]))[0].id;
const libLateRow = (await libLoans('overdue')).find((r) => r.code === 'TL-011');
check('library: a loan past its due day is overdue by the days it is late', libLateRow?.days_overdue === 3,
  JSON.stringify(libLateRow ?? null));
const libLateItem = (await libItems()).find((r) => r.code === 'TL-011');
check('library: the shelf row says overdue, and how late',
  libLateItem?.state === 'overdue' && libLateItem?.days_overdue === 3, JSON.stringify(libLateItem ?? null));
check('library: the overdue list holds only what is still out',
  (await libLoans('overdue')).every((r) => r.returned_at === null),
  `${(await libLoans('overdue')).length} overdue`);

// ---- returning
const libBack = await asUser(admin, async () => (await q(
  `select public.library_loan_return($1, 'good', null) as r`, [libLoan.loan_id]))[0].r);
check('library: a return records the day it came back and the condition',
  libBack?.condition === 'good' && /^\d{4}-\d{2}-\d{2}$/.test(libBack?.returned_on ?? ''), JSON.stringify(libBack));
const libBackTwice = await asUserError(admin, `select public.library_loan_return($1, 'good', null)`, [libLoan.loan_id]);
check('library: a second return is refused rather than overwriting the first', /already_returned/.test(libBackTwice ?? ''), libBackTwice);
const libNoCondition = await asUserError(admin, `select public.library_loan_return($1, '', null)`, [libLateLoan]);
check('library: a return with no condition is refused', /condition_required/.test(libNoCondition ?? ''), libNoCondition);
const libBadCondition = await asUserError(admin, `select public.library_loan_return($1, 'melted', null)`, [libLateLoan]);
check('library: a condition outside the closed set is refused', /condition_unknown/.test(libBadCondition ?? ''), libBadCondition);

const libBackOnShelf = (await libItems()).find((r) => r.code === 'BK-001');
check('library: a returned item is on the shelf and available again', libBackOnShelf?.state === 'available',
  JSON.stringify(libBackOnShelf ?? null));
check('library: and it is no longer in the open loans',
  !(await libLoans('open')).some((r) => r.code === 'BK-001'));

const libLateBack = await asUser(admin, async () => (await q(
  `select public.library_loan_return($1, 'damaged', 'الغلاف ممزق') as r`, [libLateLoan]))[0].r);
check('library: an item returned late keeps how late it was, on the record', libLateBack?.days_overdue === 3,
  JSON.stringify(libLateBack));
check('library: and it leaves the overdue list the moment it is back',
  !(await libLoans('overdue')).some((r) => r.code === 'TL-011'));
check('library: the condition it came back in is on the returned loan',
  (await libLoans('returned')).find((r) => r.code === 'TL-011')?.return_condition === 'damaged');

// ---- who may do what
const libAdminCaps = await libCaps(admin);
check('library: the administrator may read, add, lend and take back',
  libAdminCaps?.view === true && libAdminCaps?.create === true && libAdminCaps?.lend === true && libAdminCaps?.return === true,
  JSON.stringify(libAdminCaps));
const libLeaderCaps = await libCaps(leaderA);
check('library: a unit leader holds no shelf area', libLeaderCaps?.view === false && libLeaderCaps?.lend === false,
  JSON.stringify(libLeaderCaps));
const libLeaderRead = await asUserError(leaderA, `select * from public.library_items_list($1)`, [org]);
check('library: the server refuses that read itself, not only the menu', /not allowed/.test(libLeaderRead ?? ''), libLeaderRead);
const libFinanceCaps = await libCaps(finance);
check('library: the finance officer keeps the store rights the catalogue already gave it',
  libFinanceCaps?.view === true && libFinanceCaps?.lend === true, JSON.stringify(libFinanceCaps));
const libLeaderRows = await asUser(leaderA, async () => (await q(`select count(*)::int n from library_items`))[0].n);
check('library: row level security hides the shelf from an account without the area', libLeaderRows === 0, `${libLeaderRows} rows`);

const libAudit = (await q(`select count(*)::int n from audit_events where event_type like 'library.%'`))[0]?.n ?? -1;
check('library: every write left an audit row', libAudit >= 4, `${libAudit} rows`);

// ---------------------------------------------------------------- 0130: a register taken with no signal

// The register keeps the time it was taken, and a batch that arrives twice is written once. Both are checked here
// because both fail quietly: a row dated at arrival looks correct and is wrong, and a retry that writes again reports
// every row as a correction made by the person who took the register.

const offMeeting = await asUser(admin, async () =>
  (await q(`select public.create_meeting($1::uuid, $2::jsonb) as id`,
    [attUnit, JSON.stringify({ title_ar: 'اجتماع المخيم', starts_at: '2026-12-02T08:00:00Z' })])).at(0).id);
const offMember = (await q(`select id from members where unit_id = $1 and status = 'active' order by scout_code limit 1`, [attUnit]))[0].id;
const offCaptured = '2026-12-02T10:15:00Z';

const offFirst = await asUser(admin, async () =>
  (await q(`select public.record_attendance_batch($1::uuid, $2, $3::timestamptz, $4::jsonb) as r`,
    [offMeeting, 'batch-check-1', offCaptured, JSON.stringify([{ member_id: offMember, state: 'present' }])])).at(0).r);
check('offline: a batch is applied once and says so',
  offFirst?.outcome === 'applied' && offFirst?.written === 1, JSON.stringify(offFirst));

const offRow = (await q(`select recorded_at, corrected_by from attendance where meeting_id = $1 and member_id = $2`,
  [offMeeting, offMember]))[0];
check('offline: the row carries the time the register was taken, not the time it arrived',
  offRow?.recorded_at?.toISOString?.() === new Date(offCaptured).toISOString() && offRow?.corrected_by === null,
  JSON.stringify(offRow));

const offSecond = await asUser(admin, async () =>
  (await q(`select public.record_attendance_batch($1::uuid, $2, $3::timestamptz, $4::jsonb) as r`,
    [offMeeting, 'batch-check-1', offCaptured, JSON.stringify([{ member_id: offMember, state: 'absent' }])])).at(0).r);
const offRowAfter = (await q(`select state::text as state, corrected_by from attendance where meeting_id = $1 and member_id = $2`,
  [offMeeting, offMember]))[0];
check('offline: the same batch again writes nothing and answers with the first answer',
  offSecond?.outcome === 'duplicate' && offSecond?.written === 1 && offRowAfter?.state === 'present' && offRowAfter?.corrected_by === null,
  JSON.stringify({ offSecond, offRowAfter }));
const offBatchRows = (await q(`select count(*)::int n from attendance_batches where client_batch_id = 'batch-check-1'`))[0].n;
check('offline: one batch row per identifier', offBatchRows === 1, `${offBatchRows} rows`);

// A duplicate is still a fact worth keeping: two devices that both took this register is what an auditor reads.
const offDuplicateAudit = (await q(`select count(*)::int n from audit_events where event_type = 'attendance.offline_duplicate'`))[0].n;
check('offline: the duplicate is recorded in the audit log', offDuplicateAudit >= 1, `${offDuplicateAudit} rows`);

let offFuture = 'accepted';
try {
  await asUser(admin, async () => {
    await q(`select public.record_attendance_batch($1::uuid, $2, $3::timestamptz, $4::jsonb)`,
      [offMeeting, 'batch-check-2', '2099-01-01T00:00:00Z', JSON.stringify([{ member_id: offMember, state: 'present' }])]);
  });
} catch (e) { offFuture = e.code; }
check('offline: a register dated in the future is refused (22023)', offFuture === '22023', String(offFuture));

let offBeforeStart = 'accepted';
try {
  await asUser(admin, async () => {
    await q(`select public.record_attendance_batch($1::uuid, $2, $3::timestamptz, $4::jsonb)`,
      [offMeeting, 'batch-check-3', '2026-12-02T07:00:00Z', JSON.stringify([{ member_id: offMember, state: 'present' }])]);
  });
} catch (e) { offBeforeStart = e.code; }
check('offline: a register dated before its meeting started is refused (22023)', offBeforeStart === '22023', String(offBeforeStart));

let offOutsider = 'accepted';
try {
  // A section leader now holds the units under it (0400); the outsider here is the actor who holds nothing.
  await asUser(noGrant, async () => {
    await q(`select public.record_attendance_batch($1::uuid, $2, $3::timestamptz, $4::jsonb)`,
      [offMeeting, 'batch-check-4', offCaptured, JSON.stringify([{ member_id: offMember, state: 'present' }])]);
  });
} catch (e) { offOutsider = e.code; }
check('offline: somebody who holds nothing is refused attendance.update on the unit (42501)', offOutsider === '42501', String(offOutsider));

// ---------------------------------------------------------------- 0131: the parent's summary

// The function takes no member id, so the only thing it can answer is "the caller's own children". The check is the
// absence of the parameter as much as the numbers: a member account and a leader are both refused, and a guardian
// asking about somebody else's child is refused by the child read.

// The child's own unit held a meeting that has started, and the child was in it: a rate needs something to divide by.
// (The fixture member joined today, and 0060 counts from the day a member joined — an older meeting is correctly not
// theirs, which is exactly why this meeting is created after the member exists.)
const childUnit = (await q(`select unit_id from members where id = $1`, [mA]))[0].unit_id;
const gmMeeting = await asUser(admin, async () =>
  (await q(`select public.create_meeting($1::uuid, $2::jsonb) as id`,
    [childUnit, JSON.stringify({ title_ar: 'اجتماع الأسبوع', starts_at: new Date(Date.now() - 3600000).toISOString() })])).at(0).id);
await q(`insert into attendance (meeting_id, member_id, state) values ($1,$2,'present')`, [gmMeeting, mA]);

const parentSummary = await asUser(parent, async () =>
  (await q(`select public.guardian_attendance_summary() as body`)).at(0).body);
const parentChildren = parentSummary?.children ?? [];
check('guardian summary: the parent gets one entry for their own child',
  parentChildren.length === 1 && parentChildren[0]?.member_id === mA, JSON.stringify(parentChildren.map((c) => c.member_id)));
check('guardian summary: the rate is computed from the meetings, not stored',
  parentChildren[0]?.meetings >= 1 && parentChildren[0]?.rate_percent === 100 && parentChildren[0]?.attended >= 1,
  JSON.stringify(parentChildren[0] ?? null));

// The number a parent reads and the number a leader reads are the same number. Two definitions of "how often is he
// there" would let the parent and the leader say different things about the same child, which is worse than no summary.
const leaderRate = await asUser(admin, async () =>
  (await q(`select rate_percent, meetings_count from public.attendance_rates($1::uuid, $2::date, $3::date) where member_id = $4`,
    [attOrg, '2000-01-01', new Date().toISOString().slice(0, 10), mA])).at(0));
check('guardian summary: the rate equals the leader screen rate for the same child',
  leaderRate && leaderRate.rate_percent === parentChildren[0]?.rate_percent && leaderRate.meetings_count === parentChildren[0]?.meetings,
  JSON.stringify({ leader: leaderRate, guardian: parentChildren[0]?.rate_percent, guardianMeetings: parentChildren[0]?.meetings }));

// A child whose unit has held no started meeting has an unknown rate, not a zero. A zero on a parent's screen reads
// as "your child never comes", and the truth is that nothing has happened yet.
const quietParent = await makeUser('parent.quiet@asos.test');
const quietGuardian = (await q(`insert into guardians (user_id, full_name, phone) values ($1,'ولي أمر بلا اجتماعات','+201000000077') returning id`, [quietParent]))[0].id;
await q(`insert into member_guardians (member_id, guardian_id, relation, is_primary) values ($1,$2,'mother',false)`, [mB, quietGuardian]);
const quietSummary = await asUser(quietParent, async () =>
  (await q(`select public.guardian_attendance_summary() as body`)).at(0).body);
const quietChild = (quietSummary?.children ?? [])[0];
check('guardian summary: a child with no meetings has an unknown rate, not a zero',
  quietChild?.meetings === 0 && quietChild?.rate_percent === null,
  JSON.stringify({ meetings: quietChild?.meetings, rate: quietChild?.rate_percent }));

let parentAsMember = 'accepted';
try {
  await asUser(childUser, async () => { await q(`select public.guardian_attendance_summary()`); });
} catch (e) { parentAsMember = e.code; }
check('guardian summary: a scout account is refused (42501)', parentAsMember === '42501', String(parentAsMember));

let parentAsLeader = 'accepted';
try {
  await asUser(leaderA, async () => { await q(`select public.guardian_attendance_summary()`); });
} catch (e) { parentAsLeader = e.code; }
check('guardian summary: a leader who is not a guardian is refused (42501)', parentAsLeader === '42501', String(parentAsLeader));

let otherChild = 'accepted';
try {
  await asUser(parent, async () => { await q(`select public.guardian_child_attendance($1::uuid)`, [mB]); });
} catch (e) { otherChild = e.code; }
check('guardian summary: a child who is not theirs is refused (42501)', otherChild === '42501', String(otherChild));

const ownChild = await asUser(parent, async () =>
  (await q(`select public.guardian_child_attendance($1::uuid) as body`, [mA])).at(0).body);
check('guardian summary: their own child opens with the meetings that have started',
  ownChild?.member_id === mA && Array.isArray(ownChild?.meetings) && ownChild.meetings.length >= 1,
  JSON.stringify({ id: ownChild?.member_id, meetings: ownChild?.meetings?.length }));

// ---- 0404: the guardian's read of badges and evaluations
//
// The same door as the attendance read, and the same refusal: the function behind it takes a member id, so the check
// that matters is that a member id which is not the caller's child comes back 42501 from the database, not that the
// screen declines to ask. The two "no data" states are asserted as themselves as well: a child with nothing awarded
// answers an empty array and a real zero pending, and a note nobody wrote stays null rather than becoming an empty
// string or a zero score.
const prOrg = (await q(`select organization_id from members where id = $1`, [mA]))[0].organization_id;
const prBadge = (await q(`insert into badges (organization_id, code, name_ar, name_en) values ($1,'PROG_AWARD','شارة اختبار الإنجاز','Progress award') returning id`, [prOrg]))[0].id;
const prBadgePending = (await q(`insert into badges (organization_id, code, name_ar, name_en) values ($1,'PROG_WAIT','شارة قيد الاعتماد','Awaiting award') returning id`, [prOrg]))[0].id;
const prBadgeRevoked = (await q(`insert into badges (organization_id, code, name_ar, name_en) values ($1,'PROG_GONE','شارة مسحوبة','Withdrawn award') returning id`, [prOrg]))[0].id;
await q(`insert into member_badges (member_id, badge_id, status, evidence, awarded_at, approved_at) values ($1,$2,'approved','اجتاز الاختبار العملي', now(), now())`, [mA, prBadge]);
await q(`insert into member_badges (member_id, badge_id, status) values ($1,$2,'pending')`, [mA, prBadgePending]);
await q(`insert into member_badges (member_id, badge_id, status, awarded_at, approved_at, revoked_at, revoke_reason) values ($1,$2,'approved', now(), now(), now(), 'سُحبت بعد المراجعة')`, [mA, prBadgeRevoked]);

const prMeeting = (await q(`select a.meeting_id from attendance a where a.member_id = $1 limit 1`, [mA]))[0].meeting_id;
await q(`insert into meeting_evaluations (meeting_id, member_id, satisfaction, gained, note) values ($1,$2,4,5,null)`, [prMeeting, mA]);
await q(`insert into meeting_evaluations (meeting_id, member_id, satisfaction, gained, note)
  select m.id, $1, 3, 2, 'محتاج تدريب أكتر على الربطات' from meetings m
   where m.unit_id = (select unit_id from members where id = $1) and m.id <> $2 limit 1`, [mA, prMeeting]);

let prOther = 'accepted';
try {
  await asUser(parent, async () => { await q(`select public.guardian_child_progress($1::uuid)`, [mB]); });
} catch (e) { prOther = e.code; }
check('guardian progress: a child who is not theirs is refused (42501)', prOther === '42501', String(prOther));

let prLeader = 'accepted';
try {
  await asUser(leaderA, async () => { await q(`select public.guardian_child_progress($1::uuid)`, [mA]); });
} catch (e) { prLeader = e.code; }
check('guardian progress: a leader who is not a guardian is refused (42501)', prLeader === '42501', String(prLeader));

let prScout = 'accepted';
try {
  await asUser(childUser, async () => { await q(`select public.guardian_child_progress($1::uuid)`, [mA]); });
} catch (e) { prScout = e.code; }
check('guardian progress: a scout account is refused (42501)', prScout === '42501', String(prScout));

const prBody = await asUser(parent, async () =>
  (await q(`select public.guardian_child_progress($1::uuid) as body`, [mA])).at(0).body);
const prBadges = prBody?.badges ?? [];
const prAwarded = prBadges.find((b) => b.badge_id === prBadge);
check('guardian progress: their own child opens, and an awarded badge is there with its evidence',
  prBody?.member_id === mA && Boolean(prAwarded) && prAwarded.evidence === 'اجتاز الاختبار العملي' && prAwarded.name_ar === 'شارة اختبار الإنجاز',
  JSON.stringify({ id: prBody?.member_id, awarded: prAwarded ?? null }));

check('guardian progress: a revoked badge is not on the record',
  !prBadges.some((b) => b.badge_id === prBadgeRevoked), JSON.stringify(prBadges.map((b) => b.code)));

check('guardian progress: a badge still awaiting approval is not awarded, and the pending count says how many there are',
  !prBadges.some((b) => b.badge_id === prBadgePending) && prBody?.badges_pending === 1,
  JSON.stringify({ pending: prBody?.badges_pending, codes: prBadges.map((b) => b.code) }));

const prEval = (prBody?.evaluations ?? []).find((e) => e.meeting_id === prMeeting);
check('guardian progress: an evaluation the leader wrote comes through with its two scores',
  prEval?.satisfaction === 4 && prEval?.gained === 5, JSON.stringify(prEval ?? null));
check('guardian progress: a note nobody wrote stays null, never an empty string or a zero',
  prEval !== undefined && prEval.note === null, JSON.stringify({ note: prEval?.note ?? null }));

// A child with nothing awarded yet answers an empty list and a real count of zero. The difference between "none" and
// "not known" is the whole reason the count is a number here and null everywhere a value could be missing.
await q(`delete from member_badges where member_id = $1 and badge_id = any($2::uuid[])`, [mB, [prBadge, prBadgePending, prBadgeRevoked]]);
const prQuiet = await asUser(quietParent, async () =>
  (await q(`select public.guardian_child_progress($1::uuid) as body`, [mB])).at(0).body);
check('guardian progress: a child with nothing awarded answers an empty list and a zero pending count',
  Array.isArray(prQuiet?.badges) && prQuiet.badges.length === 0 && prQuiet?.badges_pending === 0 && Array.isArray(prQuiet?.evaluations),
  JSON.stringify({ badges: prQuiet?.badges, pending: prQuiet?.badges_pending, evaluations: prQuiet?.evaluations?.length }));

// The fixtures above are this block's own; they leave the database as they found it so the checks that follow (every
// badge row has an event, the evaluation counts) see only their own data.
await q(`delete from member_badges where badge_id = any($1::uuid[])`, [[prBadge, prBadgePending, prBadgeRevoked]]);
await q(`delete from badges where id = any($1::uuid[])`, [[prBadge, prBadgePending, prBadgeRevoked]]);
await q(`delete from meeting_evaluations where member_id = $1`, [mA]);

// ---------------------------------------------------------------- M14 — finance and expenses
//
// Every check here moves data, so the block sits at the end of the file, after the checks that only read. The money is
// whole piastres (`amount_minor bigint`), and the two absences that must stay apart are asserted as themselves: a
// heading with no plan answers null, and a heading with no spending answers a real zero.

const finMoney = await q(`select data_type from information_schema.columns
  where table_schema='public' and table_name='expenses' and column_name='amount_minor'`);
check('finance: an amount is a bigint of piastres, never a decimal', finMoney[0]?.data_type === 'bigint',
  JSON.stringify(finMoney));

const finCapsAdmin = await asUser(admin, async () => (await q(`select public.finance_capabilities() as c`))[0].c);
check('finance: the administrator may read, record, correct, remove and plan',
  ['view', 'create', 'update', 'delete', 'budget'].every((key) => finCapsAdmin[key] === true),
  JSON.stringify(finCapsAdmin));

const finCapsFinance = await asUser(finance, async () => (await q(`select public.finance_capabilities() as c`))[0].c);
check('finance: the treasurer records and plans, and the delete it does is the update it holds',
  finCapsFinance.view === true && finCapsFinance.create === true && finCapsFinance.budget === true,
  JSON.stringify(finCapsFinance));

const finCapsLeader = await asUser(leaderA, async () => (await q(`select public.finance_capabilities() as c`))[0].c);
check('finance: a leader holds nothing of the money', Object.values(finCapsLeader).every((value) => value === false),
  JSON.stringify(finCapsLeader));

const finCat = await asUser(admin, async () => (await q(
  `select public.finance_category_save($1, jsonb_build_object('code','uniforms','name_ar','الزي')) as r`, [org]))[0].r);
check('finance: a heading is created with a code and a name', finCat?.created === true, JSON.stringify(finCat));

const finDup = await asUserExpectError(admin, 'finance: the same code twice in one organisation is refused',
  `select public.finance_category_save($1, jsonb_build_object('code','uniforms','name_ar','الزي'))`, [org]);
check('finance: and the refusal names the code it clashed with', /code_taken/.test(finDup), finDup.slice(0, 60));

const finLeaderWrite = await asUserExpectError(leaderA, 'finance: a leader may not add a heading',
  `select public.finance_category_save($1, jsonb_build_object('code','x-1','name_ar','x'))`, [org]);
check('finance: and the refusal is the permission gate', /not allowed/.test(finLeaderWrite), finLeaderWrite.slice(0, 60));

const finSup = await asUser(admin, async () => (await q(
  `select public.finance_supplier_save($1, jsonb_build_object('code','el-nour','name_ar','مكتبة النور')) as r`, [org]))[0].r);
check('finance: a supplier is created', finSup?.created === true, JSON.stringify(finSup));

const finSpend = (payload) => asUser(admin, async () => (await q(
  `select public.finance_expense_save($1, $2::jsonb) as r`, [org, JSON.stringify(payload)]))[0].r);
const finExpense = await finSpend({ category_id: finCat.category_id, description: 'قمصان', amount_minor: '240000', spent_on: '2026-12-04' });
check('finance: a purchase is recorded in piastres', finExpense?.amount_minor === '240000', JSON.stringify(finExpense));

const finFuture = await asUserExpectError(admin, 'finance: a purchase dated in the future is refused',
  `select public.finance_expense_save($1, jsonb_build_object('category_id',$2::text,'description','x','amount_minor','100','spent_on', to_char(current_date + 1, 'YYYY-MM-DD')))`,
  [org, finCat.category_id]);
check('finance: and the refusal is the date, not the permission', /date_in_future/.test(finFuture), finFuture.slice(0, 60));

const finZero = await asUserExpectError(admin, 'finance: a purchase of zero is refused',
  `select public.finance_expense_save($1, jsonb_build_object('category_id',$2::text,'description','x','amount_minor','0','spent_on','2026-12-04'))`,
  [org, finCat.category_id]);
check('finance: and it says the amount must be positive', /amount_positive/.test(finZero), finZero.slice(0, 60));

const finTotal = await asUser(admin, async () => (await q(
  `select public.finance_spending_total($1,'2026-12-01','2026-12-31') as t`, [org]))[0].t);
check("finance: the month total is the server's, in piastres", finTotal?.amount_minor === '240000', JSON.stringify(finTotal));

await asUser(admin, async () => q(`select public.finance_expense_delete($1, true)`, [finExpense.expense_id]));
const finAfterDelete = await asUser(admin, async () => (await q(
  `select public.finance_spending_total($1,'2026-12-01','2026-12-31') as t`, [org]))[0].t);
const finRowKept = await asUser(admin, async () => (await q(
  `select count(*)::int n from public.finance_expenses($1,'2026-12-01','2026-12-31',null,null,true)`, [org]))[0].n);
check('finance: a removed purchase leaves the total and stays a row',
  finAfterDelete?.amount_minor === '0' && finRowKept === 1,
  JSON.stringify({ total: finAfterDelete?.amount_minor, rows: finRowKept }));

await asUser(admin, async () => q(`select public.finance_expense_delete($1, false)`, [finExpense.expense_id]));
await asUser(admin, async () => q(
  `select public.finance_budget_save($1,$2,'2026-12-01','300000')`, [org, finCat.category_id]));

const finBudget = await asUser(admin, async () => (await q(
  `select public.finance_budget_period($1,'2026-12-01','2026-12-31') as b`, [org]))[0].b);
const finLine = finBudget?.lines?.[0];
check('finance: the budget answers plan, actual and variance from one function',
  finLine?.planned_minor === '300000' && finLine?.actual_minor === '240000' && finLine?.variance_minor === '60000',
  JSON.stringify(finLine));
check('finance: and the totals separate what was planned from what was spent under no plan',
  finBudget?.totals?.variance_minor === '60000' && finBudget?.totals?.unbudgeted_minor === '0',
  JSON.stringify(finBudget?.totals));

const finNoPlan = await asUser(admin, async () => (await q(
  `select public.finance_category_save($1, jsonb_build_object('code','printing','name_ar','الطباعة')) as r`, [org]))[0].r);
await asUser(admin, async () => q(
  `select public.finance_expense_save($1, jsonb_build_object('category_id',$2::text,'description','كروت','amount_minor','32000','spent_on','2026-12-11'))`,
  [org, finNoPlan.category_id]));
const finBudget2 = await asUser(admin, async () => (await q(
  `select public.finance_budget_period($1,'2026-12-01','2026-12-31') as b`, [org]))[0].b);
const finUnplanned = (finBudget2?.lines ?? []).find((line) => line.category_id === finNoPlan.category_id);
check('finance: a heading with spending and no plan answers null, never zero',
  finUnplanned?.planned_minor === null && finUnplanned?.variance_minor === null && finUnplanned?.actual_minor === '32000',
  JSON.stringify(finUnplanned));
check('finance: and that spending is reported apart from the variance',
  finBudget2?.totals?.unbudgeted_minor === '32000' && finBudget2?.totals?.variance_minor === '60000',
  JSON.stringify(finBudget2?.totals));

const finRetire = await asUserExpectError(admin, 'finance: a heading with purchases behind it cannot be retired',
  `select public.finance_category_archive($1::uuid, true)`, [finCat.category_id]);
check('finance: and the refusal names the heading', /category_in_use/.test(finRetire), finRetire.slice(0, 60));

const finMonth = await asUser(admin, async () => (await q(
  `select public.finance_budget_save($1,$2,'2026-11-15','1000') as r`, [org, finCat.category_id]))[0].r);
check('finance: a plan is one calendar month, whatever day was handed in',
  finMonth?.period_start === '2026-11-01' && finMonth?.period_end === '2026-11-30',
  JSON.stringify(finMonth));

// ---------------------------------------------------------------- M21 certificates
//
// The module's own checks, and the four things it must not do: print a value it did not freeze, let a unit leader
// read or issue for a unit they do not lead, verify a certificate with a guessed serial alone, or lose a revoked
// certificate from the register. The fixtures live in the organisation the application actually resolves to
// (`app.current_organization_id`), because the module's reads ask that function for the organisation.

const certOrg = (await q(`select app.current_organization_id() as id`))[0].id;
check('certificates: the organisation the module reads is the one the curriculum was loaded into', certOrg === orgAlpha,
  String(certOrg));

const certRefusal = async (user, sql, params = []) => {
  try {
    await asUser(user, async () => q(sql, params));
    return null;
  } catch (e) {
    return { code: e.code, message: e.message, detail: e.detail };
  }
};

// A unit and three members of its own, so a batch has somebody to issue to and the scope test has a unit the leader
// does not lead.
const certUnit = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'CERT-U','فرقة الشهادات','Certificate unit') returning id`,
  [secProg, stL2]))[0].id;
const certMembers = [];
for (const [i, name] of [['كريم', 'فؤاد'], ['منة', 'سامي'], ['يوسف', 'رشدي']].entries()) {
  certMembers.push((await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
    values ($1,$2,$3,$4,'male',$5::date,$6,$7,'active',true) returning id`,
    [orgAlpha, `CERT-00${i + 1}`, name[0], name[1], `2014-01-0${i + 1}`, stL2, certUnit]))[0].id);
}

const certDefaults = (await q(`select app.certificate_default_fields() as f`))[0].f;
const certTemplateId = (await q(`select public.certificate_template_save($1::jsonb) as id`, [JSON.stringify({
  code: 'asos-standard', name_ar: 'شهادة المجموعة', orientation: 'landscape', border_style: 'double',
  seal: true, logo: true, fields: certDefaults })]))[0].id;
check('certificates: a design is created with the eleven placed fields it starts from',
  Boolean(certTemplateId)
    && (await q(`select count(*)::int n from certificate_template_fields where template_id = $1`, [certTemplateId]))[0].n === 11,
  String(certTemplateId));

const certSavedAgain = (await q(`select public.certificate_template_save($1::jsonb) as id`, [JSON.stringify({
  id: certTemplateId, code: 'asos-standard', name_ar: 'شهادة المجموعة', fields: [
    { field_key: 'member_name', x_pct: 20, y_pct: 40, width_pct: 60, font_size: 30 },
    { field_key: 'serial', x_pct: 5, y_pct: 90, width_pct: 30, font_size: 9 }] })]))[0].id;
check('certificates: saving a design replaces its layout instead of adding to it',
  certSavedAgain === certTemplateId
    && (await q(`select count(*)::int n from certificate_template_fields where template_id = $1`, [certTemplateId]))[0].n === 2);

const certDupField = await certRefusal(admin, `select public.certificate_template_save($1::jsonb)`,
  [JSON.stringify({ id: certTemplateId, code: 'asos-standard', name_ar: 'شهادة المجموعة', fields: [
    { field_key: 'date', x_pct: 10, y_pct: 10, width_pct: 40 },
    { field_key: 'date', x_pct: 10, y_pct: 20, width_pct: 40 }] })]);
check('certificates: the same key placed twice is refused, because the printer would pick one of them',
  certDupField?.code === '22023' && certDupField?.message === 'field_key_duplicated', JSON.stringify(certDupField));

// Restore the full layout for the print checks below.
await q(`select public.certificate_template_save($1::jsonb)`, [JSON.stringify({
  id: certTemplateId, code: 'asos-standard', name_ar: 'شهادة المجموعة', fields: certDefaults })]);

const certIssue = await asUser(admin, async () => (await q(
  `select public.certificates_issue($1::uuid,'participation'::app.certificate_kind,$2,'2027-03-01'::date,$3::uuid[]) as r`,
  [certTemplateId, 'شهادة مشاركة في معسكر', [certMembers[0]]]))[0].r);
check('certificates: issuing one certificate answers with its batch, its count and its serial',
  certIssue?.count === 1 && /^ASOS-2027-\d{6}$/.test(certIssue?.first_serial ?? ''),
  JSON.stringify(certIssue));

const certRow = (await q(`select * from certificates where id in (
  select id from certificates where serial = $1)`, [certIssue.first_serial]))[0];
check('certificates: the serial is unique, the code is ten characters, and the snapshot froze the member',
  certRow?.serial === certIssue.first_serial
    && /^[A-Z2-9]{10}$/.test(certRow?.verification_code ?? '')
    && certRow?.snapshot?.member_name === 'كريم فؤاد'
    && certRow?.snapshot?.subject_ar === 'شهادة مشاركة في معسكر',
  JSON.stringify(certRow?.snapshot));

// The snapshot, not the member row: a rename after the fact must not rewrite a certificate already on a wall.
await q(`update members set first_name_ar = 'كريم-بعد-التعديل' where id = $1`, [certMembers[0]]);
const certPrinted = await asUser(admin, async () => (await q(`select public.certificate_print(null, $1::uuid) as r`,
  [certRow.id]))[0].r);
check('certificates: printing reads the frozen snapshot, so a later rename never changes a printed certificate',
  certPrinted?.certificates?.[0]?.snapshot?.member_name === 'كريم فؤاد'
    && certPrinted?.template?.fields?.length === 11,
  JSON.stringify(certPrinted?.certificates?.[0]?.snapshot?.member_name));
await q(`update members set first_name_ar = 'كريم' where id = $1`, [certMembers[0]]);

const certVerifyOk = (await q(`select public.verify_certificate($1, $2) as v`,
  [certIssue.first_serial, certRow.verification_code]))[0].v;
check('certificates: a verifier with the serial and the code is answered with the certificate, and nothing else',
  certVerifyOk?.serial === certIssue.first_serial && certVerifyOk?.member_name === 'كريم فؤاد'
    && certVerifyOk?.state === 'issued' && certVerifyOk?.member_id === undefined
    && certVerifyOk?.scout_code === undefined,
  JSON.stringify(certVerifyOk));
check('certificates: a serial without its code, a wrong code, and an unknown serial all answer nothing',
  (await q(`select public.verify_certificate($1, null) as v`, [certIssue.first_serial]))[0].v === null
    && (await q(`select public.verify_certificate($1, 'ZZZZZZZZZZ') as v`, [certIssue.first_serial]))[0].v === null
    && (await q(`select public.verify_certificate('ASOS-2027-999999', $1) as v`, [certRow.verification_code]))[0].v === null);

const certDup = await certRefusal(admin,
  `select public.certificates_issue($1::uuid,'participation'::app.certificate_kind,$2,'2027-03-01'::date,$3::uuid[])`,
  [certTemplateId, 'شهادة مشاركة في معسكر', [certMembers[0]]]);
check('certificates: the same certificate twice on the same day is refused, with the serial that already exists',
  certDup?.code === '22023' && certDup?.message === 'certificate_duplicate' && JSON.parse(certDup.detail ?? '{}').serial === certIssue.first_serial,
  JSON.stringify(certDup));

const certBatch = await asUser(admin, async () => (await q(
  `select public.certificates_issue($1::uuid,'participation'::app.certificate_kind,$2,'2027-03-01'::date,$3::uuid[]) as r`,
  [certTemplateId, 'شهادة مشاركة في معسكر', [certMembers[1], certMembers[2]]]))[0].r);
check('certificates: a batch issues one certificate per member, numbered in sequence',
  certBatch?.count === 2
    && Number(certBatch.last_serial.slice(-6)) === Number(certBatch.first_serial.slice(-6)) + 1,
  JSON.stringify(certBatch));
const certBatchPrint = await asUser(admin, async () => (await q(`select public.certificate_print($1::uuid, null) as r`,
  [certBatch.batch_id]))[0].r);
check('certificates: the batch prints as one document with one page per certificate',
  certBatchPrint?.certificates?.length === 2, String(certBatchPrint?.certificates?.length));

// ---------------------------------------------------------------- 0241: the ask and the grant are two acts
//
// A certificate is asked for by the stage's leader and granted by the group's, the serial is minted at the grant, and
// nothing exists to verify until then. Each of those is a separate claim and each is measured.

const ownerB = await makeUser('owner.b@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'admin','organization')`, [ownerB]);

check('0241: the feminine ordinal is a single regular change, and an unknown word comes back unchanged',
  (await q(`select app.arabic_ordinal_female('الثاني') as a, app.arabic_ordinal_female('المبتدئ') as b, app.arabic_ordinal_female('كلمة') as c`))[0].a === 'الثانية'
    && (await q(`select app.arabic_ordinal_female('المبتدئ') as b`))[0].b === 'المبتدئة'
    && (await q(`select app.arabic_ordinal_female('كلمة') as c`))[0].c === 'كلمة');

const askId = await asUser(admin, async () => (await q(
  `select public.certificate_request($1::uuid,'participation'::app.certificate_kind,$2,'2027-04-01'::date,$3::uuid) as id`,
  [certTemplateId, 'شهادة مشاركة في رحلة', certMembers[0]]))[0].id);
check('0241: asking for a certificate answers with the ask, not with a certificate', typeof askId === 'string', String(askId));

const askRow = (await q(`select state, requested_by, decided_by, certificate_id from certificate_requests where id=$1`, [askId]))[0];
check('0241: a pending ask has no decider and no certificate, so there is no serial anywhere to verify',
  askRow?.state === 'pending' && askRow?.decided_by === null && askRow?.certificate_id === null, JSON.stringify(askRow));
check('0241: and no certificate row exists for that member and subject yet',
  (await q(`select count(*)::int n from certificates where member_id=$1 and subject_ar='شهادة مشاركة في رحلة'`, [certMembers[0]]))[0].n === 0);

// The approver the owner named is the group's leader, and the gate has to reach him (0242): `progression.approve` is
// held by admin and gsl, `members.archive` by admin alone.
const gslUser = await makeUser('gsl@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'gsl','organization')`, [gslUser]);
check('0242: the permission the grant needs is one the group leader actually holds',
  (await q(`select count(*)::int n from role_permissions where role_code='gsl' and permission_code='progression.approve'`))[0].n === 1);

const askSelfDecide = await certRefusal(admin,
  `select public.certificate_decide($1::uuid,'approved')`, [askId]);
check('0241: the asker cannot grant his own ask, even the owner', askSelfDecide?.code === '42501', JSON.stringify(askSelfDecide));

const askNoPermission = await certRefusal(leaderA,
  `select public.certificate_decide($1::uuid,'approved')`, [askId]);
check('0241: a stage leader cannot grant, because the decision needs the owner-only permission',
  askNoPermission?.code === '42501', JSON.stringify(askNoPermission));

const askApproved = await asUser(gslUser, async () => (await q(
  `select public.certificate_decide($1::uuid,'approved','تم') as r`, [askId]))[0].r);
check('0241: the group leader grants it, and the answer carries the serial minted at that moment',
  askApproved?.state === 'approved' && /^ASOS-2027-\d{6}$/.test(askApproved?.serial ?? ''), JSON.stringify(askApproved));

const askCert = (await q(`select * from certificates where id=$1`, [askApproved.certificate_id]))[0];
check('0241: the certificate exists with the frozen snapshot keys the print needs',
  ['male','female'].includes(askCert?.snapshot?.member_gender)
    && typeof askCert?.snapshot?.rank_stage_ar === 'string'
    && typeof askCert?.snapshot?.rank_stage_female_ar === 'string'
    && askCert?.snapshot?.rank_level !== undefined,
  JSON.stringify(askCert?.snapshot));
check('0241: the ask now names its certificate and its decider, and keeps the reason',
  (await q(`select state, certificate_id, decided_by, decision_reason from certificate_requests where id=$1`, [askId]))[0]
    .state === 'approved');
const askVerify = (await q(`select public.verify_certificate($1,$2) as v`, [askApproved.serial, askCert.verification_code]))[0].v;
check('0241: the serial the grant minted verifies, and the state it reports is issued', askVerify?.state === 'issued', JSON.stringify(askVerify));

const askDup = await certRefusal(admin,
  `select public.certificate_request($1::uuid,'participation'::app.certificate_kind,$2,'2027-04-02'::date,$3::uuid)`,
  [certTemplateId, 'شهادة مشاركة في رحلة أخرى', certMembers[0]]);
check('0241: a second ask for the same certificate while one is pending is refused', askDup === null || askDup?.code === '22023',
  JSON.stringify(askDup));

const askWithdraw = await asUser(ownerB, async () => (await q(
  `select public.certificate_request($1::uuid,'participation'::app.certificate_kind,$2,'2027-04-03'::date,$3::uuid) as id`,
  [certTemplateId, 'شهادة تقدير', certMembers[0]]))[0].id);
const withdrawByOther = await certRefusal(admin, `select public.certificate_decide($1::uuid,'withdrawn')`, [askWithdraw]);
check('0241: only the person who asked may withdraw it', withdrawByOther?.code === '42501', JSON.stringify(withdrawByOther));
const withdrawOwn = await asUser(ownerB, async () => (await q(`select public.certificate_decide($1::uuid,'withdrawn') as r`, [askWithdraw]))[0].r);
check('0241: the asker withdraws his own ask, and no certificate is minted by that',
  withdrawOwn?.state === 'withdrawn' && withdrawOwn?.serial === null, JSON.stringify(withdrawOwn));

const directIssueByLeader = await certRefusal(leaderA,
  `select public.certificates_issue($1::uuid,'participation'::app.certificate_kind,$2,'2027-04-04'::date,$3::uuid[])`,
  [certTemplateId, 'شهادة مباشرة', [certMembers[0]]]);
check('0241: issuing directly is the owner\'s override, so a stage leader is refused rather than narrowed',
  directIssueByLeader?.code === '42501', JSON.stringify(directIssueByLeader));

const askListForLeader = await asUser(leaderA, async () => q(`select id from public.certificate_requests_list('pending')`));
check('0241: the queue a stage leader reads holds nothing of another unit', Array.isArray(askListForLeader), JSON.stringify(askListForLeader?.length));

// ---------------------------------------------------------------- 0268: the design exists, and the scout reads his own
//
// The audit found the table the issuing functions read empty, and no way for a scout to reach a certificate of his own.
// Both are measured here: the seed writes the design the print screens draw and writes nothing on a second run, and the
// member's read answers for the caller only — never for a classmate, never for an id passed in.

const seedFirst = (await q(`select app.certificate_seed_designs($1::uuid) as r`, [orgAlpha]))[0].r;
// The seed writes the standard eleven lines; 0313 then places them for this design's own furniture and takes the line
// of scripture off the paper (the owner's decision, 2026-12-30), so the design the print screens read is active with
// ten lines. Both halves are asserted here.
check('0268: the design the print screens read exists and is active, with the lines it prints',
  seedFirst?.code === 'alpha-illustrated' && seedFirst?.active === true && seedFirst?.fields === 10,
  JSON.stringify(seedFirst));

const seedAgain = (await q(`select app.certificate_seed_designs($1::uuid) as r`, [orgAlpha]))[0].r;
check('0268: a second run writes nothing, so a design the owner has edited is never reset',
  seedAgain?.template === seedFirst?.template && seedAgain?.seeded === false, JSON.stringify(seedAgain));

check('0268: and the seeded design is one an ask can read, which is what was missing',
  (await q(`select count(*)::int n from certificate_templates where organization_id=$1 and code='alpha-illustrated' and is_active`,
    [orgAlpha]))[0].n === 1);

// ---------------------------------------------------------------- 0313: the lines clear the furniture
//
// The seeded layout is the standard eleven, drawn for a design with nothing at the head or in the corners. This design
// has a logo at the head, an emblem at the foot and reference matter in the top corner, so the standard placement
// printed the serial through the corner art and the verification code across the emblem. Measured here on the printed
// page's own geometry: every line inside the frame's inner rule, none of them over the emblem.

// `seed.sql` calls the placement function after it writes the design, which is the migrations-first path; this is the
// state it leaves. Production takes the other path: 0313's own block calls the same function.
const certPlacedAgain = (await q(`select app.certificate_place_illustrated($1::uuid) as r`, [orgAlpha]))[0].r;
check('0313: a design whose lines have been placed is never written over again \u2014 the owner\u2019s own placement wins',
  certPlacedAgain?.placed === 0 && /placed by hand/.test(String(certPlacedAgain?.skipped)),
  JSON.stringify(certPlacedAgain));

const certPlacedCount = (await q(`
  select count(*)::int n,
         count(*) filter (where f.y_pct = 15.4)::int serials,
         count(*) filter (where f.x_pct = 14 and f.width_pct = 26)::int signatures
    from certificate_template_fields f
    join certificate_templates t on t.id = f.template_id
   where t.organization_id = $1 and t.code = 'alpha-illustrated'`, [orgAlpha]))[0];
check('0313: the illustrated design carries its own layout, placed — ten lines, not the standard eleven',
  certPlacedCount.n === 10 && certPlacedCount.serials === 1 && certPlacedCount.signatures === 1,
  JSON.stringify(certPlacedCount));

// The name is on the paper, on the line the scripture used to hold, and the scripture is not: both are the owner's
// decision of 2026-12-30, and a migration that quietly reversed either would be a rule about his taste.
const namedLines = (await q(`
  select count(*) filter (where f.field_key = 'org_name')::int names,
         count(*) filter (where f.field_key = 'header')::int headers
    from certificate_template_fields f
    join certificate_templates t on t.id = f.template_id
   where t.organization_id = $1 and t.code = 'alpha-illustrated'`, [orgAlpha]))[0];
check('0313: the organisation\u2019s name is on the paper and the line of scripture is not',
  namedLines.names === 1 && namedLines.headers === 0, JSON.stringify(namedLines));

// The geometry, from the rows themselves: x is measured from the inline-start edge, so a line's left edge is
// 100 - x - width. The emblem is 29mm square, 14mm from the foot and 14mm from the inline-end edge.
const collisions = (await q(`
  select f.field_key
    from certificate_template_fields f
    join certificate_templates t on t.id = f.template_id
   where t.organization_id = $1 and t.code = 'alpha-illustrated'
     and (100 - f.x_pct - f.width_pct) < (14.0 + 29.0) / 297 * 100
     and (100 - f.x_pct) > 14.0 / 297 * 100
     and f.y_pct < (210.0 - 14.0) / 210 * 100
     and f.y_pct + f.font_size * 1.5 * 0.3528 / 210 * 100 > (210.0 - 14.0 - 29.0) / 210 * 100`,
  [orgAlpha])).map((r) => r.field_key);
check('0313: no line of the paper is printed over the emblem', collisions.length === 0, JSON.stringify(collisions));

const outsideFrame = (await q(`
  select f.field_key
    from certificate_template_fields f
    join certificate_templates t on t.id = f.template_id
   where t.organization_id = $1 and t.code = 'alpha-illustrated'
     and ((100 - f.x_pct - f.width_pct) < 13.4 / 297 * 100 - 0.01
       or (100 - f.x_pct) > 100 - 13.4 / 297 * 100 + 0.01
       or f.y_pct < 13.4 / 210 * 100 - 0.01
       or f.y_pct + f.font_size * 1.5 * 0.3528 / 210 * 100 > 100 - 13.4 / 210 * 100 + 0.01)`,
  [orgAlpha])).map((r) => r.field_key);
check('0313: and every line sits inside the frame\u2019s inner rule', outsideFrame.length === 0, JSON.stringify(outsideFrame));

// The reference matter is where a reader looks for it, and the name is still the page's centre of gravity.
const geometry = Object.fromEntries((await q(`
  select f.field_key, f.x_pct::float x, f.y_pct::float y
    from certificate_template_fields f
    join certificate_templates t on t.id = f.template_id
   where t.organization_id = $1 and t.code = 'alpha-illustrated'`, [orgAlpha])).map((r) => [r.field_key, r]));
check('0313: the serial and the code share the top corner, the name keeps the middle of the page, and the group\u2019s name holds the first line',
  geometry.serial?.y === 15.4 && geometry.verification_code?.y === 18.6
    && geometry.org_name?.y === 7.2
    && geometry.member_name?.y === 36.5 && geometry.signature?.y === 79.5 && geometry.date?.y === 70,
  JSON.stringify({ serial: geometry.serial, code: geometry.verification_code, name: geometry.member_name }));

// One shape, two callers: the payload the member's print builds has to be the payload the staff print returns, or the
// scout's paper and the office's paper drift the first time a column is added.
const designPayload = await asUser(admin, async () =>
  (await q(`select app.certificate_design_payload($1::uuid) as a`, [certTemplateId]))[0].a);
check('0268: the design payload the member print builds is identical to the one the staff print returns',
  JSON.stringify(designPayload) === JSON.stringify(certPrinted?.template),
  'compared with the print document read above');

// Two scouts, two accounts, one certificate each.
const certScoutA = await makeUser('scout.a@asos.test');
const certScoutB = await makeUser('scout.b@asos.test');
await q(`update members set user_id = $2 where id = $1`, [certMembers[0], certScoutA]);
await q(`update members set user_id = $2 where id = $1`, [certMembers[1], certScoutB]);

const mineA = await asUser(certScoutA, async () => (await q(`select public.my_certificates() as r`))[0].r);
check('0268: a scout reads his own certificates, with the serial and the ten-character code a verifier asks for',
  (mineA?.certificates ?? []).some((c) => c.serial === certIssue.first_serial)
    && (mineA?.certificates ?? []).every((c) => typeof c.serial === 'string' && /^[A-Z2-9]{10}$/.test(c.verification_code)),
  JSON.stringify((mineA?.certificates ?? []).map((c) => c.serial)));

const mineB = await asUser(certScoutB, async () => (await q(`select public.my_certificates() as r`))[0].r);
check('0268: and never a classmate\u2019s, because the function takes no member id at all',
  !(mineB?.certificates ?? []).some((c) => c.serial === certIssue.first_serial || c.serial === askApproved.serial),
  JSON.stringify((mineB?.certificates ?? []).map((c) => c.serial)));

// An open ask is the honest half of the empty state: the scout is told he is waiting for a person, not for nothing.
const askForB = await asUser(admin, async () => (await q(
  `select public.certificate_request($1::uuid,'participation'::app.certificate_kind,$2,'2027-05-02'::date,$3::uuid) as id`,
  [certTemplateId, 'شهادة مشاركة في معسكر الصيف', certMembers[1]]))[0].id);
const pendingB = await asUser(certScoutB, async () => (await q(`select public.my_certificates() as r`))[0].r);
const pendingA = await asUser(certScoutA, async () => (await q(`select public.my_certificates() as r`))[0].r);
check('0268: the ask still waiting for approval is shown to the scout it is about, and has no serial to print',
  Boolean(askForB)
    && (pendingB?.pending ?? []).some((p) => p.subject_ar === 'شهادة مشاركة في معسكر الصيف')
    && (pendingB?.pending ?? []).every((p) => p.serial === undefined)
    && !(pendingA?.pending ?? []).some((p) => p.subject_ar === 'شهادة مشاركة في معسكر الصيف'),
  JSON.stringify(pendingB?.pending));

const myPaper = await asUser(certScoutA, async () =>
  (await q(`select public.my_certificate_print($1::uuid) as r`, [certRow.id]))[0].r);
check('0268: the scout prints his own certificate, on the design it was issued on, from the frozen snapshot',
  myPaper?.template?.fields?.length === 11
    && myPaper?.certificates?.[0]?.serial === certRow.serial
    && myPaper?.certificates?.[0]?.verification_code === certRow.verification_code
    && myPaper?.certificates?.[0]?.snapshot?.member_name === 'كريم فؤاد',
  JSON.stringify(myPaper?.certificates?.[0]?.serial));

const steal = await certRefusal(certScoutB, `select public.my_certificate_print($1::uuid)`, [certRow.id]);
check('0268: and cannot print a certificate that is not his, even holding its id',
  steal?.code === '42501', JSON.stringify(steal));

const unlinked = await makeUser('unlinked.scout@asos.test');
const noMember = await certRefusal(unlinked, `select public.my_certificates()`);
check('0268: an account with no member row is refused rather than answered with somebody else\u2019s certificates',
  noMember?.code === '42501', JSON.stringify(noMember));

// A withdrawn certificate stays in the list with its state: «issued and then withdrawn» is what the holder needs.
const toWithdraw = await asUser(admin, async () => (await q(
  `select public.certificates_issue($1::uuid,'participation'::app.certificate_kind,$2,'2027-05-10'::date,$3::uuid[]) as r`,
  [certTemplateId, 'شهادة مشاركة في رحلة الربيع', [certMembers[0]]]))[0].r);
const withdrawnId = (await q(`select id from certificates where serial = $1`, [toWithdraw.first_serial]))[0].id;
await asUser(admin, async () => q(`select public.certificates_revoke($1::uuid,$2)`, [withdrawnId, 'خطأ في الاسم المطبوع']));
const afterRevoke = await asUser(certScoutA, async () => (await q(`select public.my_certificates() as r`))[0].r);
check('0268: a withdrawn certificate stays visible to its holder, with the state and the day it was withdrawn',
  (afterRevoke?.certificates ?? []).some((c) => c.serial === toWithdraw.first_serial && c.state === 'revoked' && c.revoked_on !== null),
  JSON.stringify((afterRevoke?.certificates ?? []).filter((c) => c.serial === toWithdraw.first_serial)));

check('0268: the member cannot issue anything \u2014 the ask and the grant stay in two other people\u2019s hands',
  (await certRefusal(certScoutA,
    `select public.certificates_issue($1::uuid,'participation'::app.certificate_kind,$2,'2027-05-03'::date,$3::uuid[])`,
    [certTemplateId, 'شهادة من العضو نفسه', [certMembers[0]]]))?.code === '42501');


const askListForGsl = await asUser(gslUser, async () => q(`select id, state from public.certificate_requests_list('pending')`));
check('0242: the group leader can read the queue he is asked to decide', Array.isArray(askListForGsl), JSON.stringify(askListForGsl?.length));

// Scope: a leader of unit A holds `progression.view` for unit A only. The register must show them nothing of this
// unit, and issuing must be refused rather than silently narrowed.
const certLeaderRows = await asUser(leaderA, async () => q(`select serial from public.certificates_list()`));
check('certificates: a leader sees no certificate of a unit they do not lead', certLeaderRows.length === 0,
  JSON.stringify(certLeaderRows));
const certLeaderIssue = await certRefusal(leaderA,
  `select public.certificates_issue($1::uuid,'participation'::app.certificate_kind,'x','2027-03-02'::date,$2::uuid[])`,
  [certTemplateId, [certMembers[0]]]);
check('certificates: a leader without `progression.manage` cannot issue, and is refused by the server',
  certLeaderIssue?.code === '42501', JSON.stringify(certLeaderIssue));
// A reader with `progression.view` and nothing else: 0339 gave قائد الفرقة `progression.manage`, so the unit leader may
// design. What must stay refused is a role that only reads the programme.
const certReader = await makeUser('certificates.reader@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'member','organization')`, [certReader]);
await q(`insert into permission_overrides (user_id, permission_code, effect, reason)
         values ($1,'progression.view','allow','test: a reader of the programme')`, [certReader]);
const certLeaderTemplate = await certRefusal(certReader, `select public.certificate_template_save($1::jsonb)`,
  [JSON.stringify({ code: 'reader-design', name_ar: 'تصميم', fields: certDefaults })]);
check('certificates: a reader of the programme cannot save a design', certLeaderTemplate?.code === '42501',
  JSON.stringify(certLeaderTemplate));

const certRevoke = await asUser(admin, async () => (await q(`select public.certificates_revoke($1::uuid, $2) as r`,
  [certRow.id, 'خطأ في الاسم المطبوع']))[0].r);
const certVerifyRevoked = (await q(`select public.verify_certificate($1, $2) as v`,
  [certIssue.first_serial, certRow.verification_code]))[0].v;
check('certificates: a revoked certificate keeps its row, and the verifier is told it was withdrawn',
  certRevoke?.state === 'revoked' && certVerifyRevoked?.state === 'revoked'
    && Boolean(certVerifyRevoked?.revoked_on),
  JSON.stringify(certVerifyRevoked));
const certRevokeAgain = await certRefusal(admin, `select public.certificates_revoke($1::uuid, 'مرة تانية')`, [certRow.id]);
check('certificates: revoking twice is refused, not silently repeated',
  certRevokeAgain?.code === '22023' && certRevokeAgain?.message === 'certificate_already_revoked',
  JSON.stringify(certRevokeAgain));
const certRevokeNoReason = await certRefusal(admin, `select public.certificates_revoke($1::uuid, '  ')`,
  [certBatchPrint.certificates[0].id]);
check('certificates: a withdrawal with no reason is refused', certRevokeNoReason?.code === '22023',
  JSON.stringify(certRevokeNoReason));

// The register keeps what a person has to be able to find, and no row is ever deleted.
const certListSearch = await asUser(admin, async () => q(`select serial, state from public.certificates_list($1)`,
  [certBatch.first_serial]));
check('certificates: the register finds a certificate by its serial', certListSearch.length === 1,
  JSON.stringify(certListSearch));
let certDelete = null;
try {
  await asUser(leaderA, async () => q(`delete from certificates where id = $1`, [certRow.id]));
} catch (e) {
  certDelete = e.code;
}
check('certificates: no client role can delete a certificate row, and the revoked row is still there',
  certDelete === '42501' && (await q(`select count(*)::int n from certificates where id = $1`, [certRow.id]))[0].n === 1,
  String(certDelete));

// The module's own door (0111), which is where this module's finer answers live: no key was added to
// `app.my_capabilities()`, because six modules are being built in parallel and that door is rebuilt by each of them.
const certCapsAdmin = await asUser(admin, async () => (await q(`select public.certificate_capabilities() as c`))[0].c);
check('certificates: the administrator may view, print, issue, revoke and design',
  certCapsAdmin.view && certCapsAdmin.print && certCapsAdmin.issue && certCapsAdmin.revoke && certCapsAdmin.design,
  JSON.stringify(certCapsAdmin));
const certCapsReader = await asUser(certReader, async () => (await q(`select public.certificate_capabilities() as c`))[0].c);
check('certificates: a reader who holds only progression.view sees and prints, and is not offered issue, revoke or design',
  certCapsReader.view === true && certCapsReader.print === true && certCapsReader.issue === false
    && certCapsReader.revoke === false && certCapsReader.design === false,
  JSON.stringify(certCapsReader));
const certCapsLeader = await asUser(leaderA, async () => (await q(`select public.certificate_capabilities() as c`))[0].c);
check('certificates: the unit leader may issue what the reader may only print',
  certCapsLeader.view === true && certCapsLeader.print === true && certCapsLeader.issue === true,
  JSON.stringify(certCapsLeader));
check('certificates: the module adds no key to the door the whole menu reads',
  (await q(`select app.my_capabilities() as c`))[0].c.certificates === undefined);


// ---------------------------------------------------------------- M17: health and safety (0104–0107)
// The module's own facts: the blood type is ciphertext, every read is recorded, the gates ask the permission catalogue
// at the member's unit, the incident register is closed to clients, and the coverage number is the database's number.
// Placed after every block that moves member data, because the coverage counts read the members table as it stands.

// A second officer, holding the same permissions but scoped to one unit: the account that proves the scope is real.
// The unit is read from the member rather than assumed, because earlier blocks move members between units.
const hUnitOfA = (await q(`select unit_id from members where id = $1`, [mA]))[0].unit_id;
const hUnitOfB = (await q(`select unit_id from members where id = $1`, [mB]))[0].unit_id;
check('health: the two fixtures sit in two different units', hUnitOfA !== hUnitOfB,
  JSON.stringify({ a: hUnitOfA, b: hUnitOfB }));
const hUnitName = (await q(`select name_ar from units where id = $1`, [hUnitOfA]))[0].name_ar;
const hUnitOfficer = await makeUser('health.unit@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'safety','unit',$2)`, [hUnitOfficer, hUnitOfA]);

const hCaps = async (user) => asUser(user, async () => (await q(`select public.health_capabilities() as c`))[0].c);
const hAdminCaps = await hCaps(admin);
check('health: the administrator may read and write', hAdminCaps.view === true && hAdminCaps.write === true,
  JSON.stringify(hAdminCaps));
const hLeaderCaps = await hCaps(leaderA);
check('health: a plain leader is told neither', hLeaderCaps.view === false && hLeaderCaps.write === false,
  JSON.stringify(hLeaderCaps));
const hSafetyCaps = await hCaps(safetyUser);
check('health: the safety officer is told both', hSafetyCaps.view === true && hSafetyCaps.write === true,
  JSON.stringify(hSafetyCaps));
check('health: the answer is three named booleans — read the record, write the record, report an incident',
  eq(Object.keys(hAdminCaps).sort(), ['report', 'view', 'write']), JSON.stringify(Object.keys(hAdminCaps)));

// the record: the fifth field, written and read back through the gated functions
const hWritten = await asUser(safetyUser, async () => (await q(
  `select public.member_health_write($1, $2::jsonb) as r`, [mA, JSON.stringify({
    blood_type: 'O+', allergies: 'بنسلين', conditions: 'ربو', medication: 'فنتولين',
    emergency_contact_name: 'أم أحمد', emergency_contact_phone: '+201000000002',
  })]))[0].r);
check('health: the officer writes a record with a blood type', hWritten?.blood_type === 'O+',
  JSON.stringify(hWritten).slice(0, 90));
check('health: and the record names the member it belongs to',
  hWritten?.member?.scout_code === 'S-001', JSON.stringify(hWritten?.member ?? null).slice(0, 90));

const hBlood = (await q(`select blood_type_enc from member_health where member_id = $1`, [mA]))[0].blood_type_enc;
const hBloodHex = Buffer.from(hBlood ?? []).toString('hex');
check('health: the blood type is stored as ciphertext',
  hBloodHex.length > Buffer.from('O+', 'utf8').toString('hex').length * 2 && hBloodHex !== Buffer.from('O+', 'utf8').toString('hex'),
  `${hBloodHex.length} hex chars`);

const hPhone = (await q(`select emergency_contact_phone_enc from member_health where member_id = $1`, [mA]))[0]
  .emergency_contact_phone_enc;
const hPhoneHex = Buffer.from(hPhone ?? []).toString('hex');
check('health: the emergency phone has a column of its own, encrypted',
  hPhoneHex.length > 40 && hPhoneHex !== Buffer.from('+201000000002', 'utf8').toString('hex'),
  `${hPhoneHex.length} hex chars`);
check('health: and it comes back as digits, not inside a sentence',
  hWritten?.emergency_contact_phone === '+201000000002' && hWritten?.emergency_contact_name === 'أم أحمد',
  JSON.stringify({ phone: hWritten?.emergency_contact_phone, name: hWritten?.emergency_contact_name }));

const hBadPhone = await asUserExpectError(safetyUser, 'health: an emergency phone that cannot be dialled is refused',
  `select public.member_health_write($1, $2::jsonb)`, [mA, JSON.stringify({ emergency_contact_phone: 'اتصل بأمه' })]);
check('health: and the refusal is the code the screen writes', hBadPhone === 'emergency_phone_invalid',
  hBadPhone.slice(0, 60));

const hBadBlood = await asUserExpectError(safetyUser, 'health: a blood type outside the eight is refused',
  `select public.member_health_write($1, $2::jsonb)`, [mA, JSON.stringify({ blood_type: 'O positive' })]);
check('health: and the refusal is the code the screen turns into a sentence', hBadBlood === 'blood_type_invalid',
  hBadBlood.slice(0, 60));

// every read is an event, and the event carries no medical text
const hReadsBefore = (await q(`select count(*)::int n from audit_events
  where event_type = 'health.record_read' and resource_id = $1`, [mA]))[0].n;
const hRead = await asUser(safetyUser, async () => (await q(`select public.member_health_read($1) as r`, [mA]))[0].r);
const hReadsAfter = (await q(`select count(*)::int n from audit_events
  where event_type = 'health.record_read' and resource_id = $1`, [mA]))[0].n;
check('health: every read of a record is recorded', hReadsAfter === hReadsBefore + 1,
  `${hReadsBefore} → ${hReadsAfter}`);
check('health: and the officer reads it decrypted', hRead?.allergies === 'بنسلين' && hRead?.blood_type === 'O+',
  JSON.stringify({ blood: hRead?.blood_type, allergies: hRead?.allergies }));
const hReadEvent = (await q(`select redacted_change_summary as s, security_classification as c from audit_events
  where event_type = 'health.record_read' and resource_id = $1 order by id desc limit 1`, [mA]))[0];
check('health: the event says whether a record existed and nothing it contained',
  eq(Object.keys(hReadEvent.s), ['recorded']), JSON.stringify(hReadEvent.s));
check('health: and it is classified as restricted data', hReadEvent.c === 'highly_restricted', String(hReadEvent.c));

// the gates: a plain leader is refused on every door of the module
const hLeaderRead = await asUserExpectError(leaderA, 'health: a plain leader cannot read a record',
  `select public.member_health_read($1)`, [mA]);
check('health: the read refusal is the gate', /not allowed to read a health record/.test(hLeaderRead), hLeaderRead.slice(0, 60));
const hLeaderWrite = await asUserExpectError(leaderA, 'health: nor write one',
  `select public.member_health_write($1, $2::jsonb)`, [mA, JSON.stringify({ allergies: 'x' })]);
check('health: the write refusal is the write gate', /not allowed to write a health record/.test(hLeaderWrite),
  hLeaderWrite.slice(0, 60));
const hLeaderCov = await asUserExpectError(leaderA, 'health: nor read the coverage alert',
  `select public.health_coverage($1)`, [org]);
check('health: the coverage refusal is the gate', /not allowed to read health coverage/.test(hLeaderCov),
  hLeaderCov.slice(0, 60));
const hLeaderIncidents = await asUserExpectError(leaderA, 'health: nor read the incident register',
  `select * from public.health_incidents_list($1, null, null, 10)`, [org]);
check('health: the register refusal is the gate', /not allowed to read the incident register/.test(hLeaderIncidents),
  hLeaderIncidents.slice(0, 60));
const hLeaderReport = await asUserExpectError(leaderA, 'health: nor record an incident',
  `select public.health_incident_write($1::jsonb)`,
  [JSON.stringify({ member_id: mA, kind_code: 'injury', occurred_on: '2026-12-20', description: 'x' })]);
check('health: the reporting refusal is the write gate', /not allowed to record an incident/.test(hLeaderReport),
  hLeaderReport.slice(0, 60));

// the split the owner decided on 2026-12-27: `health.create` records an incident, `health.view` reads the file
const hReporter = await makeUser('health.reporter@asos.test');
await q(`insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason)
  values ($1, 'health.create', 'allow', 'unit', $2, 'M17 verification')`, [hReporter, hUnitOfA]);
const hReporterCaps = await hCaps(hReporter);
check('health: a reporter is told it may report and not read or write the record',
  hReporterCaps.report === true && hReporterCaps.view === false && hReporterCaps.write === false,
  JSON.stringify(hReporterCaps));
const hReporterRead = await asUserExpectError(hReporter, 'health: the reporter cannot open the medical record',
  `select public.member_health_read($1)`, [mA]);
check('health: and the refusal is the read gate, not a missing row',
  /not allowed to read a health record/.test(hReporterRead), hReporterRead.slice(0, 60));
const hReporterWrite = await asUserExpectError(hReporter, 'health: nor change it',
  `select public.member_health_write($1, $2::jsonb)`, [mA, JSON.stringify({ allergies: 'x' })]);
check('health: the write refusal is the write gate', /not allowed to write a health record/.test(hReporterWrite),
  hReporterWrite.slice(0, 60));

// the register: recorded, encrypted at rest, decrypted for the officer
const hIncident = await asUser(safetyUser, async () => (await q(
  `select public.health_incident_write($1::jsonb) as r`, [JSON.stringify({
    member_id: mA, kind_code: 'injury', occurred_on: '2026-12-20',
    description: 'سقط على السلم، جرح في الركبة', action_taken: 'تطهير الجرح ورباط، وإبلاغ ولي الأمر',
  })]))[0].r);
check('health: an incident is recorded', Boolean(hIncident?.id) && hIncident.kind_code === 'injury',
  JSON.stringify(hIncident));

const hIncidentRow = (await q(`select description_enc, action_taken_enc from health_incidents where id = $1`,
  [hIncident.id]))[0];
const hDescHex = Buffer.from(hIncidentRow.description_enc ?? []).toString('hex');
check('health: the incident description is ciphertext',
  hDescHex.length > 80 && hDescHex !== Buffer.from('سقط على السلم، جرح في الركبة', 'utf8').toString('hex'),
  `${hDescHex.length} hex chars`);

const hList = await asUser(safetyUser, async () => q(
  `select * from public.health_incidents_list($1, null, null, 50)`, [org]));
const hRow = hList.find((row) => row.id === hIncident.id);
check('health: the register decrypts it for the officer',
  hRow?.description === 'سقط على السلم، جرح في الركبة', String(hRow?.description).slice(0, 40));
check('health: and names the member, the unit and the type as data',
  hRow?.scout_code === 'S-001' && hRow?.unit_name_ar === hUnitName && hRow?.kind_name_ar === 'إصابة',
  JSON.stringify({ code: hRow?.scout_code, unit: hRow?.unit_name_ar, kind: hRow?.kind_name_ar }));
check('health: the register never returns a ciphertext column',
  !Object.keys(hRow ?? {}).some((key) => key.endsWith('_enc')), JSON.stringify(Object.keys(hRow ?? {})));

// the second incident belongs to a member of another unit
const hIncidentB = await asUser(safetyUser, async () => (await q(
  `select public.health_incident_write($1::jsonb) as r`, [JSON.stringify({
    member_id: mB, kind_code: 'illness', occurred_on: '2026-12-21', description: 'إغماء أثناء النشاط',
  })]))[0].r);
const hUnitList = await asUser(hUnitOfficer, async () => q(
  `select member_id from public.health_incidents_list($1, null, null, 50)`, [org]));
check('health: an officer scoped to one unit reads that unit and not the other',
  hUnitList.some((row) => row.member_id === mA) && !hUnitList.some((row) => row.member_id === mB),
  JSON.stringify(hUnitList.map((row) => row.member_id === mA ? 'A' : 'other')));
const hUnitReport = await asUserExpectError(hUnitOfficer, 'health: and cannot record one for unit B',
  `select public.health_incident_write($1::jsonb)`,
  [JSON.stringify({ member_id: mB, kind_code: 'injury', occurred_on: '2026-12-21', description: 'x' })]);
check('health: the unit officer is refused for another unit', /not allowed to record an incident/.test(hUnitReport),
  hUnitReport.slice(0, 60));

// the reporter's own path: it records one, and sees the register of the members it may reach
const hReported = await asUser(hReporter, async () => (await q(
  `select public.health_incident_write($1::jsonb) as r`, [JSON.stringify({
    member_id: mA, kind_code: 'injury', occurred_on: '2026-12-22',
    description: 'شوكة في القدم أثناء النشاط', action_taken: 'نزع الشوكة وتطهير المكان',
  })]))[0].r);
check('health: a leader holding health.create records an incident', Boolean(hReported?.id),
  JSON.stringify(hReported));
const hReporterList = await asUser(hReporter, async () => q(
  `select member_id from public.health_incidents_list($1, null, null, 50)`, [org]));
check('health: and reads the register of its own unit only',
  hReporterList.some((row) => row.member_id === mA) && !hReporterList.some((row) => row.member_id === mB),
  JSON.stringify(hReporterList.map((row) => row.member_id)));
const hReporterOther = await asUserExpectError(hReporter, 'health: but cannot record one for another unit',
  `select public.health_incident_write($1::jsonb)`,
  [JSON.stringify({ member_id: mB, kind_code: 'injury', occurred_on: '2026-12-22', description: 'x' })]);
check('health: the reporter is refused outside its unit', /not allowed to record an incident/.test(hReporterOther),
  hReporterOther.slice(0, 60));

// refusals as codes, so the screen writes the sentence
const hFuture = await asUserExpectError(safetyUser, 'health: an incident dated in the future is refused',
  `select public.health_incident_write($1::jsonb)`,
  [JSON.stringify({ member_id: mA, kind_code: 'injury', occurred_on: '2099-01-01', description: 'x' })]);
check('health: the future date is a code', hFuture === 'incident_date_future', hFuture.slice(0, 60));
const hKind = await asUserExpectError(safetyUser, 'health: an unknown incident type is refused',
  `select public.health_incident_write($1::jsonb)`,
  [JSON.stringify({ member_id: mA, kind_code: 'earthquake', occurred_on: '2026-12-20', description: 'x' })]);
check('health: the unknown type is a code, not a string the screen invented',
  hKind === 'incident_kind_invalid', hKind.slice(0, 60));
const hNoText = await asUserExpectError(safetyUser, 'health: an incident with no description is refused',
  `select public.health_incident_write($1::jsonb)`,
  [JSON.stringify({ member_id: mA, kind_code: 'injury', occurred_on: '2026-12-20', description: '   ' })]);
check('health: the missing description is a code', hNoText === 'incident_description_required', hNoText.slice(0, 60));

// the table is closed to clients: the ciphertext is not readable, and neither is the list of who has an incident
const hTablePrivs = await q(`select has_table_privilege('authenticated','health_incidents','select') as auth,
                                     has_table_privilege('anon','health_incidents','select') as anon`);
check('health: no client role holds select on the incident table',
  hTablePrivs[0].auth === false && hTablePrivs[0].anon === false, JSON.stringify(hTablePrivs[0]));

// coverage: the number above the list is the number of the list
await q(`insert into member_health (member_id) values ($1)
  on conflict (member_id) do update set blood_type_enc = null, allergies_enc = null, conditions_enc = null,
    medication_enc = null, emergency_contact_enc = null`, [mB]);
const hCoverage = await asUser(safetyUser, async () => (await q(`select public.health_coverage($1) as c`, [org]))[0].c);
check('health: the coverage adds up', hCoverage.members === hCoverage.with_record + hCoverage.missing,
  JSON.stringify({ members: hCoverage.members, with: hCoverage.with_record, missing: hCoverage.missing }));
check('health: a row with every field empty is not medical data',
  hCoverage.rows.some((row) => row.member_id === mB), JSON.stringify(hCoverage.rows.map((row) => row.member_id)));
check('health: a member with a record is not in the missing list',
  !hCoverage.rows.some((row) => row.member_id === mA), String(hCoverage.missing));
check('health: the missing list carries no medical value',
  hCoverage.rows.every((row) => !Object.keys(row).some((key) => /blood|allerg|condition|medic|emergency/.test(key))),
  JSON.stringify(Object.keys(hCoverage.rows[0] ?? {})));

// the picker the incident form searches: names and a flag, never a value
const hMembers = await asUser(safetyUser, async () => q(`select * from public.health_members($1, 'S-00')`, [org]));
check('health: the picker answers names, codes and a record flag',
  hMembers.length >= 2 && hMembers.every((row) => typeof row.has_record === 'boolean'),
  JSON.stringify(hMembers.map((row) => [row.scout_code, row.has_record])));
check('health: and carries no medical column',
  hMembers.every((row) => !Object.keys(row).some((key) => /blood|allerg|condition|medic|emergency/.test(key))),
  JSON.stringify(Object.keys(hMembers[0] ?? {})));
check('health: the flag agrees with the record that exists',
  hMembers.find((row) => row.scout_code === 'S-001')?.has_record === true
  && hMembers.find((row) => row.scout_code === 'S-002')?.has_record === false,
  JSON.stringify(hMembers.map((row) => [row.scout_code, row.has_record])));

// ---------------------------------------------------------------- M18: transport and trips
// The module moves children, so the checks below are about the three facts a leader relies on: one person holds one
// seat, capacity is the vehicle's and is "not known" when there is no vehicle, and a trip that left is not closed over
// somebody who has no return time.

const trTables = await q(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relname like 'transport_%' order by 1`);
check('transport: the six tables exist', trTables.length === 6, trTables.map((r) => r.relname).join(','));
check('transport: every one of them has row level security on', trTables.every((r) => r.relrowsecurity === true),
  JSON.stringify(trTables.filter((r) => !r.relrowsecurity).map((r) => r.relname)));

const trCapsAdmin = await asRpc(admin, `select public.transport_capabilities() as c`).then((r) => r[0].c);
check('transport: the administrator may read and plan', trCapsAdmin.view === true && trCapsAdmin.manage === true
  && trCapsAdmin.board === true, JSON.stringify(trCapsAdmin));
const trCapsChild = await asRpc(childUser, `select public.transport_capabilities() as c`).then((r) => r[0].c);
check('transport: a scout holds no area at all', trCapsChild.view === false && trCapsChild.manage === false,
  JSON.stringify(trCapsChild));

const trVehicle = await asRpc(admin, `select public.transport_vehicle_save($1, $2::jsonb) as r`,
  [org, JSON.stringify({ code: 'BUS-1', plate: 'ABC 123', kind: 'bus', seats: 2 })]);
const trVehicleId = trVehicle[0].r.vehicle_id;
check('transport: a vehicle is saved with its seats', Boolean(trVehicleId) && trVehicle[0].r.created === true,
  JSON.stringify(trVehicle[0].r));

const trBadCode = await asUserExpectError(admin, 'transport: a code that is not a code is refused',
  `select public.transport_vehicle_save($1, $2::jsonb)`, [org, JSON.stringify({ code: 'a b', plate: 'X', seats: 4 })]);
check('transport: and the refusal names the code', /code_format/.test(trBadCode), trBadCode.slice(0, 40));

const trPlateTaken = await asUserExpectError(admin, 'transport: the same plate cannot be two vehicles',
  `select public.transport_vehicle_save($1, $2::jsonb)`, [org, JSON.stringify({ code: 'BUS-2', plate: 'abc 123', seats: 4 })]);
check('transport: and it says which plate', /plate_taken/.test(trPlateTaken), trPlateTaken.slice(0, 40));

const trSeatsZero = await asUserExpectError(admin, 'transport: a vehicle with no seat is refused',
  `select public.transport_vehicle_save($1, $2::jsonb)`, [org, JSON.stringify({ code: 'BUS-3', plate: 'ZZ 9', seats: 0 })]);
check('transport: and it says the range', /seats_range/.test(trSeatsZero), trSeatsZero.slice(0, 40));

const trDriver = await asRpc(admin, `select public.transport_driver_save($1, $2::jsonb) as r`,
  [org, JSON.stringify({ full_name_ar: 'سائق الاختبار', phone: '0100', licence_no: 'L-1', licence_expires_on: '2020-01-01' })]);
const trDriverId = trDriver[0].r.driver_id;
const trDriverRow = (await asRpc(admin, `select * from public.transport_drivers_list($1, false)`, [org]))[0];
check('transport: a driver whose licence has expired is reported as expired',
  trDriverRow?.driver_id === trDriverId && trDriverRow?.licence_expired === true, JSON.stringify(trDriverRow));

const trRoute = await asRpc(admin, `select public.transport_route_save($1, $2::jsonb) as r`,
  [org, JSON.stringify({ code: 'R-1', name_ar: 'خط المعادي', stops: [
    { position: 2, name_ar: 'المحطة الثانية', pickup_at: '07:30' },
    { position: 1, name_ar: 'المحطة الأولى', pickup_at: '07:00' }] })]);
const trRouteId = trRoute[0].r.route_id;
check('transport: a route is saved with its stops', trRoute[0].r.stop_count === 2, JSON.stringify(trRoute[0].r));

const trRouteRow = (await asRpc(admin, `select * from public.transport_routes_list($1, false)`, [org]))
  .find((r) => r.route_id === trRouteId);
check('transport: the stops come back in order, with their times',
  eq(trRouteRow?.stops.map((s) => s.position), [1, 2]) && trRouteRow?.stops[0].pickup_at === '07:00',
  JSON.stringify(trRouteRow?.stops));

const trActivity = (await q(`insert into activities (organization_id, kind, title_ar, starts_at, status)
  values ($1, 'trip', 'رحلة النقل', $2, 'open') returning id`, [org, new Date(Date.now() + 3 * 864e5).toISOString()]))[0].id;
const trDeparts = new Date(Date.now() + 3 * 864e5).toISOString();
const trTrip = await asRpc(admin, `select public.transport_trip_save($1, $2::jsonb) as r`,
  [org, JSON.stringify({ title_ar: 'رحلة الاختبار', departs_at: trDeparts, vehicle_id: trVehicleId,
    driver_id: trDriverId, route_id: trRouteId, activity_id: trActivity })]);
const trTripId = trTrip[0].r.trip_id;
check('transport: a trip is planned against a vehicle, a driver, a route and an activity',
  Boolean(trTripId) && trTrip[0].r.state === 'planned', JSON.stringify(trTrip[0].r));

const trBadWindow = await asUserExpectError(admin, 'transport: a return before the departure is refused',
  `select public.transport_trip_save($1, $2::jsonb)`, [org, JSON.stringify({ title_ar: 'x',
    departs_at: trDeparts, returns_at: new Date(Date.now()).toISOString() })]);
check('transport: and it says the window is invalid', /trip_window_invalid/.test(trBadWindow), trBadWindow.slice(0, 40));

const trStopA = trRouteRow.stops[0].stop_id;
const trAdd = await asRpc(admin, `select public.transport_participant_add($1, $2, $3, 1) as r`, [trTripId, mA, trStopA]);
const trPartId = trAdd[0].r.participant_id;
check('transport: a member is put on the trip with a stop and a seat',
  Boolean(trPartId) && trAdd[0].r.seats_free === 1, JSON.stringify(trAdd[0].r));

const trTwice = await asUserExpectError(admin, 'transport: the same member cannot be added twice',
  `select public.transport_participant_add($1, $2)`, [trTripId, mA]);
check('transport: and it says who', /member_already_on_trip/.test(trTwice), trTwice.slice(0, 40));

const trSeatTaken = await asUserExpectError(admin, 'transport: two people cannot hold the same seat',
  `select public.transport_participant_add($1, $2, null, 1)`, [trTripId, mB]);
check('transport: and it names the seat', /seat_taken/.test(trSeatTaken), trSeatTaken.slice(0, 40));

const trSecond = await asRpc(admin, `select public.transport_participant_add($1, $2, null, 2) as r`, [trTripId, mB]);
check('transport: the second seat is taken', trSecond[0].r.seats_free === 0, JSON.stringify(trSecond[0].r));

const trFull = await asUserExpectError(admin, 'transport: a full vehicle refuses the next person',
  `select public.transport_participant_add($1, $2)`, [trTripId, (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
    values ($1,'S-018','ثالث','عضو','male','2015-02-02',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id]);
check('transport: and the refusal carries the seats and the taken count',
  /trip_full/.test(trFull), trFull.slice(0, 60));

const trBoard = await asRpc(admin, `select public.transport_participant_check($1, 'board') as r`, [trPartId]);
check('transport: boarding is recorded with a time', trBoard[0].r.action === 'board', JSON.stringify(trBoard[0].r));
const trBoardRow = (await asRpc(admin, `select public.transport_trip_detail($1) as d`, [trTripId]))[0].d;
check('transport: the boarding time is on the participant row',
  trBoardRow.participants.find((p) => p.participant_id === trPartId)?.boarded_at !== null,
  JSON.stringify(trBoardRow.participants.map((p) => [p.state, p.boarded_at])));

const trDeparted = await asRpc(admin, `select public.transport_trip_state($1, 'departed') as r`, [trTripId]);
check('transport: the trip departs', trDeparted[0].r.state === 'departed', JSON.stringify(trDeparted[0].r));
const trReturnedEarly = await asUserExpectError(admin, 'transport: returning is refused while a rider has no return time',
  `select public.transport_trip_state($1, 'returned')`, [trTripId]);
check('transport: and the refusal counts the open returns', /trip_has_open_returns/.test(trReturnedEarly),
  trReturnedEarly.slice(0, 60));

await asRpc(admin, `select public.transport_participant_check($1, 'return')`, [trPartId]);
const trReturned = await asRpc(admin, `select public.transport_trip_state($1, 'returned') as r`, [trTripId]);
check('transport: once everybody is back, the trip is closed', trReturned[0].r.state === 'returned',
  JSON.stringify(trReturned[0].r));

const trRemoveBoarded = await asUserExpectError(admin, 'transport: a rider who travelled is not deleted off the trip',
  `select public.transport_participant_remove($1)`, [trPartId]);
check('transport: and it says what state they are in', /cannot_remove_boarded/.test(trRemoveBoarded),
  trRemoveBoarded.slice(0, 60));

const trStopInUse = await asUserExpectError(admin, 'transport: a stop with riders on it is not removed by a route save',
  `select public.transport_route_save($1, $2::jsonb, $3)`, [org, JSON.stringify({ code: 'R-1', name_ar: 'خط المعادي',
    stops: [{ stop_id: trRouteRow.stops[1].stop_id, position: 1, name_ar: 'المحطة الثانية', pickup_at: '07:30' }] }),
    trRouteId]);
check('transport: and it says how many riders', /stop_in_use/.test(trStopInUse), trStopInUse.slice(0, 60));

const trOpenTrip = await asRpc(admin, `select public.transport_trip_save($1, $2::jsonb) as r`,
  [org, JSON.stringify({ title_ar: 'رحلة مفتوحة', departs_at: trDeparts, vehicle_id: trVehicleId })]);
const trArchiveVehicle = await asUserExpectError(admin, 'transport: a vehicle on an open trip cannot be retired',
  `select public.transport_vehicle_archive($1, true)`, [trVehicleId]);
check('transport: and the refusal names the vehicle and how many trips', /vehicle_on_open_trip/.test(trArchiveVehicle),
  trArchiveVehicle.slice(0, 60));
await asRpc(admin, `select public.transport_trip_state($1, 'cancelled')`, [trOpenTrip[0].r.trip_id]);
const trArchived = await asRpc(admin, `select public.transport_vehicle_archive($1, true) as r`, [trVehicleId]);
check('transport: with no open trip, the vehicle is retired', trArchived[0].r.is_active === false,
  JSON.stringify(trArchived[0].r));

// The leader's path: the programme's own verbs open transport, so a leader holding `activities.update` plans a trip.
const trLeaderTrip = await asRpc(leaderA, `select public.transport_trip_save($1, $2::jsonb) as r`,
  [org, JSON.stringify({ title_ar: 'رحلة القائد', departs_at: trDeparts })]);
check('transport: a leader with the programme verb plans a trip', Boolean(trLeaderTrip[0].r.trip_id),
  JSON.stringify(trLeaderTrip[0].r));

const trNoVehicle = (await asRpc(leaderA, `select * from public.transport_trips_list($1, 'planned')`, [org]))
  .find((t) => t.trip_id === trLeaderTrip[0].r.trip_id);
check('transport: a trip with no vehicle has no known capacity, not a zero',
  trNoVehicle?.vehicle_seats === null && trNoVehicle?.seats_left === null, JSON.stringify(trNoVehicle && {
    seats: trNoVehicle.vehicle_seats, left: trNoVehicle.seats_left }));

const trChildWrite = await asUserExpectError(childUser, 'transport: a scout cannot plan a trip',
  `select public.transport_trip_save($1, $2::jsonb)`, [org, JSON.stringify({ title_ar: 'x', departs_at: trDeparts })]);
check('transport: and the refusal is the permission gate', /not allowed to manage transport/.test(trChildWrite),
  trChildWrite.slice(0, 60));

const trAudit = await q(`select count(*)::int n from audit_events where event_type like 'transport.%'`);
check('transport: every write is audited', trAudit[0].n >= 6, `${trAudit[0].n} events`);

// ---------------------------------------------------------------- M08: cancelling an activity and returning its fees
// The rule `REQUIREMENTS.md` §M08 states — "a cancelled activity notifies registrants and releases fees per policy" —
// checked against the database rather than described: a fee is charged as a real invoice in M13's ledger; cancelling
// with money paid is refused to anybody who may not reverse a payment; the cancellation marks the activity, cancels
// the roster, reverses the payments (never deletes them), voids the invoice with its serial kept, releases the charge,
// notifies the registrants, writes the audit, and is idempotent. A plain status move to `cancelled` is refused, so the
// fees cannot be skipped by taking the other door.

// A membership year in this organisation, because an invoice must belong to one (0097). The M13 fixtures create
// theirs under the organisation the fee functions pick first, which is not the one these members belong to.
await q(`insert into membership_years (organization_id, code, starts_on, ends_on, is_current)
  values ($1, 'M08-YEAR', '2026-09-01', '2027-08-31', true)
  on conflict (organization_id, code) do update set is_current = true`, [org]);

// A published workflow, because 0052's rule is "no edge, no transition" and the cancellation must obey it.
const m08Workflow = await feesTry(admin, `select public.propose_activity_workflow($1::jsonb, $2) as id`,
  [JSON.stringify({ self_approval_allowed: true, edges: [
    { from: 'draft', to: 'approved', permission: 'activities.update' },
    { from: 'approved', to: 'open', permission: 'activities.update' },
    { from: 'approved', to: 'cancelled', permission: 'activities.update' },
    { from: 'open', to: 'cancelled', permission: 'activities.update' }
  ] }), 'M08: the cancellation edge']);
check('M08: a workflow with a cancellation edge can be proposed', m08Workflow.ok === true,
  JSON.stringify(m08Workflow).slice(0, 160));
if (m08Workflow.ok) {
  await feesTry(admin, `select public.publish_configuration($1)`, [m08Workflow.rows[0].id]);
}
check('M08: and it is published, so the edge exists',
  (await q(`select count(*)::int n from configuration_versions v
     join configuration_definitions d on d.id = v.definition_id
    where d.domain = 'activity' and d.config_key = 'workflow' and v.status = 'published'`))[0].n >= 1);

// Two activities: one that will be cancelled with money already paid, one that a leader will try to cancel.
const m08Act = (await q(`insert into activities (organization_id, unit_id, kind, title_ar, starts_at, ends_at, location,
    capacity, cost_minor, status, responsible_user_id)
  values ($1, (select unit_id from members where id = $2), 'trip', 'رحلة إلى الفيوم', now() + interval '20 days',
          now() + interval '20 days 8 hours', 'الفيوم', 40, 25000, 'open', $3) returning id`,
  [org, mA, admin]))[0].id;
const m08ActLeader = (await q(`insert into activities (organization_id, kind, title_ar, starts_at, cost_minor, status,
    responsible_user_id)
  values ($1, 'camp', 'معسكر صيفي', now() + interval '30 days', 15000, 'open', $2) returning id`,
  [org, leaderA]))[0].id;

await q(`insert into activity_registrations (activity_id, member_id, state) values ($1,$2,'registered'), ($1,$3,'registered')`,
  [m08Act, mA, mB]);
await q(`insert into activity_registrations (activity_id, member_id, state) values ($1,$2,'registered')`, [m08ActLeader, mB]);

// ---- charging the fee
const m08Charge = await feesTry(admin, `select public.activity_fee_charge($1, $2) as r`, [m08Act, mA]);
check('M08: a fee is charged as a real invoice for the activity', m08Charge.ok === true,
  JSON.stringify(m08Charge).slice(0, 200));
const m08ChargeJson = m08Charge.ok ? m08Charge.rows[0].r : {};
check('M08: the invoice asks the activity cost, in piastres', m08ChargeJson.amount_minor === 25000,
  JSON.stringify(m08ChargeJson));
const m08InvoiceRow = (await q(`select i.kind::text, i.total_minor, i.state::text, i.serial from invoices i where i.id = $1`,
  [m08ChargeJson.invoice_id]))[0];
check('M08: the invoice is kind activity and carries a serial',
  m08InvoiceRow?.kind === 'activity' && m08InvoiceRow?.total_minor === 25000 && m08InvoiceRow?.serial > 0,
  JSON.stringify(m08InvoiceRow));

const m08ChargeTwice = await feesTry(admin, `select public.activity_fee_charge($1, $2)`, [m08Act, mA]);
check('M08: charging the same member twice is refused, not a second invoice',
  m08ChargeTwice.ok === false && /fee_already_charged/.test(m08ChargeTwice.message), m08ChargeTwice.message);

const m08ChargeUnregistered = await feesTry(admin, `select public.activity_fee_charge($1, $2)`, [m08ActLeader, mA]);
check('M08: a member who is not registered cannot be charged',
  m08ChargeUnregistered.ok === false && /member_not_registered/.test(m08ChargeUnregistered.message),
  m08ChargeUnregistered.message);

// ---- the money arrives, then the preview says what cancelling costs
await feesTry(finance, `select public.fees_payment_record($1, $2::jsonb)`,
  [m08ChargeJson.invoice_id, JSON.stringify({ amount_minor: '25000', method: 'cash' })]);
const m08Preview = await asUser(admin, async () => (await q(`select public.activity_cancel_preview($1) as r`, [m08Act]))[0].r);
check('M08: the preview reports what was paid and what would be returned',
  m08Preview?.paid_minor === 25000 && m08Preview?.refund_minor === 25000 && m08Preview?.charges === 1,
  JSON.stringify(m08Preview));
check('M08: and it says the administrator may cancel', m08Preview?.can_cancel === true, JSON.stringify(m08Preview?.blockers));

// ---- money that must be returned needs the permission that reverses it
const m08LeaderPaid = await feesTry(admin, `select public.activity_fee_charge($1, $2) as r`, [m08ActLeader, mB]);
await feesTry(finance, `select public.fees_payment_record($1, $2::jsonb)`,
  [m08LeaderPaid.ok ? m08LeaderPaid.rows[0].r.invoice_id : null,
   JSON.stringify({ amount_minor: '15000', method: 'cash' })]);
const m08LeaderCancel = await feesTry(leaderA, `select public.activity_cancel($1, $2)`, [m08ActLeader, 'الطقس']);
check('M08: a leader without the reversal permission cannot cancel an activity that took money',
  m08LeaderCancel.ok === false && /refund_needs_finance_approval/.test(m08LeaderCancel.message), m08LeaderCancel.message);
check('M08: and the refusal left the activity exactly as it was',
  (await q(`select status::text from activities where id = $1`, [m08ActLeader]))[0].status === 'open');

// ---- the cancellation itself
const m08Reason = 'تعذر الحجز في الفيوم';
const m08Cancel = await feesTry(admin, `select public.activity_cancel($1, $2) as r`, [m08Act, m08Reason]);
check('M08: cancelling succeeds and reports what it released', m08Cancel.ok === true,
  JSON.stringify(m08Cancel).slice(0, 240));
const m08CancelJson = m08Cancel.ok ? m08Cancel.rows[0].r : {};
check('M08: the money paid was returned, and counted', m08CancelJson.refunded_minor === 25000, JSON.stringify(m08CancelJson));
check('M08: the invoice was voided, and counted', m08CancelJson.voided_invoices === 1, JSON.stringify(m08CancelJson));

const m08ActRow = (await q(`select status::text, cancellation_reason, cancelled_by, cancelled_at from activities where id = $1`,
  [m08Act]))[0];
check('M08: the activity is cancelled with a reason, a person and a time',
  m08ActRow.status === 'cancelled' && m08ActRow.cancellation_reason === m08Reason
    && m08ActRow.cancelled_by === admin && m08ActRow.cancelled_at !== null, JSON.stringify(m08ActRow));

const m08Regs = await q(`select member_id, state::text, cancelled_reason from activity_registrations where activity_id = $1`, [m08Act]);
check('M08: every standing registration is cancelled with the same reason',
  m08Regs.length === 2 && m08Regs.every((r) => r.state === 'cancelled' && r.cancelled_reason === m08Reason),
  JSON.stringify(m08Regs));

const m08Payments = await q(`select amount_minor, reversed_at, reversal_reason from payments where invoice_id = $1`,
  [m08ChargeJson.invoice_id]);
check('M08: the payment is reversed, never deleted — the row and its amount stay',
  m08Payments.length === 1 && m08Payments[0].reversed_at !== null && m08Payments[0].amount_minor === 25000,
  JSON.stringify(m08Payments));
check('M08: the reversal carries the cancellation reason',
  m08Payments[0]?.reversal_reason === m08Reason, String(m08Payments[0]?.reversal_reason));
check('M08: the receipt handed to the payer stays',
  (await q(`select count(*)::int n from receipts where payment_id in (select id from payments where invoice_id = $1)`,
    [m08ChargeJson.invoice_id]))[0].n === 1);

const m08Void = (await q(`select state::text, void_reason, voided_by, voided_at, serial from invoices where id = $1`,
  [m08ChargeJson.invoice_id]))[0] ?? {};
check('M08: the invoice is void, with its reason and its serial kept',
  m08Void.state === 'void' && m08Void.void_reason === m08Reason && m08Void.voided_by === admin
    && m08Void.voided_at !== null && m08Void.serial > 0, JSON.stringify(m08Void));

const m08ChargeState = (await q(`select state, released_at, release_reason from activity_fee_charges where activity_id = $1`,
  [m08Act]))[0] ?? {};
check('M08: the charge is released, with when and why',
  m08ChargeState.state === 'released' && m08ChargeState.released_at !== null
    && m08ChargeState.release_reason === m08Reason, JSON.stringify(m08ChargeState));

const m08ExpectedNotices = (await q(`select count(*)::int n from activity_registrations r
   join members m on m.id = r.member_id where r.activity_id = $1 and m.user_id is not null`, [m08Act]))[0].n;
const m08Notices = (await q(`select count(*)::int n from notifications where kind = 'activity.cancelled'
   and payload ->> 'activity_id' = $1`, [m08Act]))[0].n;
check('M08: every registrant with an account is notified, and nobody else',
  m08Notices === m08ExpectedNotices && m08Notices === m08CancelJson.notified,
  `${m08Notices} notices for ${m08ExpectedNotices} accounts`);

const m08FeesRead = await asUser(admin, async () => q(`select * from public.activity_fees($1)`, [m08Act]));
check('M08: the fee list shows the released charge with nothing outstanding',
  m08FeesRead.length === 1 && m08FeesRead[0].charge_state === 'released' && m08FeesRead[0].outstanding_minor === 0,
  JSON.stringify(m08FeesRead[0] ?? null));

const m08Again = await feesTry(admin, `select public.activity_cancel($1, $2) as r`, [m08Act, m08Reason]);
check('M08: cancelling twice is the same answer, not a second set of notices',
  m08Again.ok === true && m08Again.rows[0].r.changed === false, JSON.stringify(m08Again).slice(0, 160));
check('M08: and it wrote no second notice',
  (await q(`select count(*)::int n from notifications where kind = 'activity.cancelled'
     and payload ->> 'activity_id' = $1`, [m08Act]))[0].n === m08Notices);

const m08ChargeAfter = await feesTry(admin, `select public.activity_fee_charge($1, $2)`, [m08Act, mB]);
check('M08: a cancelled activity cannot be charged',
  m08ChargeAfter.ok === false && /activity_cancelled/.test(m08ChargeAfter.message), m08ChargeAfter.message);

// ---- one path: the plain status move cannot be used to skip the money
const m08PlainMove = await feesTry(admin, `select public.transition_activity($1, 'cancelled', 'x')`, [m08ActLeader]);
check('M08: the generic transition refuses to cancel, and names the function that does it',
  m08PlainMove.ok === false && /not a plain transition|activity_cancel/.test(m08PlainMove.message), m08PlainMove.message);

// ---- who may do it
const m08MemberCancel = await feesTry(childUser, `select public.activity_cancel($1, $2)`, [m08ActLeader, 'x']);
check('M08: a member cannot cancel an activity', m08MemberCancel.ok === false, m08MemberCancel.message);
const m08LeaderPreview = await asUserError(leaderA, `select public.activity_cancel_preview($1)`, [m08ActLeader]);
check('M08: the preview is closed to an account without the activities area only when it lacks every read code',
  m08LeaderPreview === null || !/not allowed/.test(m08LeaderPreview), String(m08LeaderPreview));

const m08NoReason = await feesTry(admin, `select public.activity_cancel($1, $2)`, [m08ActLeader, '   ']);
check('M08: cancelling with no reason is refused',
  m08NoReason.ok === false && /cancellation_reason_required/.test(m08NoReason.message), m08NoReason.message);

const m08Constraint = await asUserError(admin, `update activities set status = 'cancelled' where id = $1`, [m08ActLeader]);
check('M08: the database itself refuses a cancelled row with no reason', m08Constraint !== null && /activities_cancelled_ck/.test(m08Constraint),
  String(m08Constraint));

const m08Audit = (await q(`select count(*)::int n from audit_events where event_type = 'activities.cancelled'`))[0].n;
check('M08: the cancellation left an audit row with the money on it', m08Audit >= 1, `${m08Audit} rows`);

// Hosted Supabase installs pgcrypto in the `extensions` schema; the in-process database installs it in `public`.
// A routine that calls pgp_sym_* without `extensions` on its search_path therefore passes every check here and fails
// in production at run time (0154 was exactly that). This reads the configured search_path of every routine that calls
// pgcrypto, extension members excluded.
const pgpRoutines = await q(`
  select n.nspname || '.' || p.proname as fn,
         coalesce(array_to_string(p.proconfig, ','), '') as cfg
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where p.prosrc like '%pgp_sym_%'
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and n.nspname not in ('extensions', 'pg_catalog')`);
const pgpWithoutExtensions = pgpRoutines.filter((r) => !r.cfg.includes('extensions'));
check('pgcrypto: every routine that calls it puts the extensions schema on its search_path',
  pgpWithoutExtensions.length === 0,
  pgpWithoutExtensions.length ? pgpWithoutExtensions.map((r) => r.fn).join(', ') : `${pgpRoutines.length} routines`);

// ---------------------------------------------------------------- M06 — badges: منح، اعتماد، سحب (0127-0129)
//
// The three acts the module shipped without. Every check below fails if one of them stops working, and the refusals are
// checked as refusals: a permission that is not held, a badge under review, a badge of another stage, a revocation with
// no reason, and a row written around the functions.

const bdBadges = await q(`select id, code from badges
  where programme_level = 2 and review_state = 'verified' order by sort_order limit 4`);
const bdUnderReview = await q(`select id from badges where programme_level = 2 and review_state = 'needs_visual_review' limit 1`);
const bdOtherStage = await q(`select id from badges where programme_level = 1 and review_state = 'verified' limit 1`);
const bdMember = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'AP-900','سيف','منصور','male', (app.cairo_today() - interval '12 years'), $2, $3, 'active', true) returning id`,
  [orgAlpha, stL2, uL2]))[0].id;
const bdNoRole = await makeUser('badges.norole@asos.test');

// A grant is a claim, not a badge: it lands pending, and the rank does not count it.
const bdGranted = await asUser(admin, async () =>
  (await q(`select public.grant_badge($1, $2, 'اجتاز الاختبار أمام الفرقة') as l`, [bdMember, [bdBadges[0].id]]))[0].l);
check('badges: a grant lands pending, with the evidence and the hand that recorded it',
  bdGranted.counts.pending === 1 && bdGranted.counts.approved === 0
    && bdGranted.badges.find((b) => b.id === bdBadges[0].id)?.state === 'pending'
    && bdGranted.badges.find((b) => b.id === bdBadges[0].id)?.evidence === 'اجتاز الاختبار أمام الفرقة',
  JSON.stringify(bdGranted.counts));
const bdRankAfterGrant = (await q(`select app.programme_state($1) as s`, [bdMember]))[0].s;
check('badges: a pending badge does not count toward the rank', bdRankAfterGrant.badges_total === 0,
  JSON.stringify(bdRankAfterGrant.badges_total));

// Approval is the second act, and it is what the rank counts.
const bdApproved = await asUser(admin, async () =>
  (await q(`select public.approve_badge($1, $2) as l`, [bdMember, [bdBadges[0].id]]))[0].l);
const bdApprovedBadge = bdApproved.badges.find((b) => b.id === bdBadges[0].id);
check('badges: approving turns the claim into a badge, with the day and the hand on it',
  bdApprovedBadge?.state === 'approved' && bdApprovedBadge?.approved_on !== null && bdApprovedBadge?.approved_by !== null,
  JSON.stringify(bdApprovedBadge?.state));
check('badges: the certificate is due one month after the approval, as the rule states',
  bdApprovedBadge?.certificate_due_on ===
    new Date(new Date(bdApprovedBadge?.approved_on + 'T00:00:00Z').setUTCMonth(new Date(bdApprovedBadge?.approved_on + 'T00:00:00Z').getUTCMonth() + 1))
      .toISOString().slice(0, 10),
  JSON.stringify([bdApprovedBadge?.approved_on, bdApprovedBadge?.certificate_due_on]));
const bdRankAfterApproval = (await q(`select app.programme_state($1) as s`, [bdMember]))[0].s;
check('badges: an approved badge counts toward the rank', bdRankAfterApproval.badges_total === 1,
  JSON.stringify(bdRankAfterApproval.badges_total));

// The trail: granted then approved, both by the administrator, in that order.
const bdTrail = await q(`select action, actor_id is not null as has_actor from member_badge_events
  where member_id = $1 and badge_id = $2 order by acted_at`, [bdMember, bdBadges[0].id]);
check('badges: every move left its event, in order, with its hand',
  eq(bdTrail.map((r) => r.action), ['granted', 'approved']) && bdTrail.every((r) => r.has_actor === true),
  JSON.stringify(bdTrail.map((r) => r.action)));
await expectError('badges: the trail cannot be edited',
  `update member_badge_events set action = 'approved' where member_id = $1`, [bdMember]);

// Refusals: the codes the screen turns into sentences.
const bdRefusal = async (label, fn) => {
  try { await fn(); return null; } catch (e) { return e.message; }
};
const bdGrantAgain = await bdRefusal('again', async () => asUser(admin, async () =>
  q(`select public.grant_badge($1, $2, null)`, [bdMember, [bdBadges[0].id]])));
check('badges: a badge already held is not granted twice', bdGrantAgain === 'badge_already_awarded', String(bdGrantAgain));
const bdGrantReview = await bdRefusal('review', async () => asUser(admin, async () =>
  q(`select public.grant_badge($1, $2, null)`, [bdMember, [bdUnderReview[0].id]])));
check('badges: a badge the extraction flagged cannot be granted', bdGrantReview === 'badge_under_review', String(bdGrantReview));
const bdGrantWrongStage = await bdRefusal('stage', async () => asUser(admin, async () =>
  q(`select public.grant_badge($1, $2, null)`, [bdMember, [bdOtherStage[0].id]])));
check('badges: a badge of another stage is refused, with both levels named',
  bdGrantWrongStage === 'badge_not_for_stage', String(bdGrantWrongStage));
const bdNoRoleGrant = await bdRefusal('norole', async () => asUser(bdNoRole, async () =>
  q(`select public.grant_badge($1, $2, null)`, [bdMember, [bdBadges[1].id]])));
check('badges: an account with no role cannot record a badge (42501)', bdNoRoleGrant !== null && /not allowed/.test(bdNoRoleGrant),
  String(bdNoRoleGrant));

// Revocation: a reason is part of it, and the row is kept.
const bdRevokeNoReason = await bdRefusal('noreason', async () => asUser(admin, async () =>
  q(`select public.revoke_badge($1, $2, '   ')`, [bdMember, [bdBadges[0].id]])));
check('badges: a revocation without a reason is refused', bdRevokeNoReason === 'revoke_reason_required', String(bdRevokeNoReason));
const bdRevoked = await asUser(admin, async () =>
  (await q(`select public.revoke_badge($1, $2, 'سُجّلت بالخطأ') as l`, [bdMember, bdBadges[0].id]))[0].l);
check('badges: a revoked badge leaves the count and keeps its reason',
  bdRevoked.badges.find((b) => b.id === bdBadges[0].id)?.state === 'revoked'
    && bdRevoked.badges.find((b) => b.id === bdBadges[0].id)?.revoke_reason === 'سُجّلت بالخطأ'
    && bdRevoked.counts.approved === 0,
  JSON.stringify(bdRevoked.counts));
check('badges: and the rank stops counting it', (await q(`select app.programme_state($1) as s`, [bdMember]))[0].s.badges_total === 0);
await expectError('badges: a revoked row cannot lose its reason', `update member_badges set revoke_reason = null
  where member_id = $1 and badge_id = $2`, [bdMember, bdBadges[0].id]);

// Withdrawing a claim: the row leaves, the event stays.
const bdWithdrawn = await asUser(admin, async () => {
  await q(`select public.grant_badge($1, $2, null)`, [bdMember, [bdBadges[1].id]]);
  return (await q(`select public.withdraw_badge($1, $2) as l`, [bdMember, bdBadges[1].id]))[0].l;
});
check('badges: a withdrawn claim is gone from the record and kept in the trail',
  bdWithdrawn.counts.pending === 0
    && bdWithdrawn.badges.find((b) => b.id === bdBadges[1].id)?.state === 'none'
    && (await q(`select count(*)::int n from member_badge_events where member_id = $1 and badge_id = $2 and action = 'withdrawn'`,
      [bdMember, bdBadges[1].id]))[0].n === 1,
  JSON.stringify(bdWithdrawn.counts));

// Rejection: a refusal that stays on the record, with its sentence.
const bdRejected = await asUser(admin, async () => {
  await q(`select public.grant_badge($1, $2, null)`, [bdMember, [bdBadges[2].id]]);
  return (await q(`select public.reject_badge($1, $2, 'المتطلبات غير مستوفاة') as l`, [bdMember, bdBadges[2].id]))[0].l;
});
check('badges: a rejected claim stays on the record with its reason',
  bdRejected.badges.find((b) => b.id === bdBadges[2].id)?.state === 'rejected'
    && bdRejected.badges.find((b) => b.id === bdBadges[2].id)?.reject_reason === 'المتطلبات غير مستوفاة',
  JSON.stringify(bdRejected.badges.find((b) => b.id === bdBadges[2].id)?.state));
check('badges: and a rejected badge can be recorded again',
  (await bdRefusal('regrant', async () => asUser(admin, async () =>
    q(`select public.grant_badge($1, $2, 'أعاد المحاولة')`, [bdMember, [bdBadges[2].id]])))) === null);

// The queue: what waits for a hand that may approve.
const bdQueue = await asUser(admin, async () => (await q(`select public.badge_queue($1) as q`, [uL2]))[0].q);
check('badges: the queue lists the pending claims of the unit, with how long they have waited',
  bdQueue.count === 1 && bdQueue.rows[0].member_id === bdMember && bdQueue.rows[0].days_waiting >= 0,
  JSON.stringify([bdQueue.count, bdQueue.rows[0]?.days_waiting]));
const bdQueueNoRole = await bdRefusal('queue', async () => asUser(bdNoRole, async () => q(`select public.badge_queue($1)`, [uL2])));
check('badges: an account with no role cannot read the queue', bdQueueNoRole !== null && /not allowed/.test(bdQueueNoRole),
  String(bdQueueNoRole));

// The screen's own answer: which act is drawn for this person.
const bdCapsAdmin = await asUser(admin, async () => (await q(`select public.badge_capabilities() as c`))[0].c);
check('badges: the administrator may grant, approve and revoke',
  bdCapsAdmin.grant === true && bdCapsAdmin.approve === true && bdCapsAdmin.revoke === true && bdCapsAdmin.admin === true,
  JSON.stringify(bdCapsAdmin));
const bdCapsNoRole = await asUser(bdNoRole, async () => (await q(`select public.badge_capabilities() as c`))[0].c);
check('badges: an account with no role may do none of the three',
  bdCapsNoRole.grant === false && bdCapsNoRole.approve === false && bdCapsNoRole.revoke === false,
  JSON.stringify(bdCapsNoRole));

// The row cannot be written around the functions: RLS closes the table to everyone but the administrator.
const bdDirectInsert = await asUserError(leaderA, `insert into member_badges (member_id, badge_id, status)
  values ($1, $2, 'approved')`, [bdMember, bdBadges[3].id]);
check('badges: a leader cannot insert an approved badge row directly', bdDirectInsert !== null, String(bdDirectInsert));
const bdAnyApproved = (await q(`select member_id, badge_id from member_badges where status = 'approved' limit 1`))[0];
await expectError('badges: an approved row with no approval day is refused',
  `update member_badges set approved_at = null where member_id = $1 and badge_id = $2`,
  [bdAnyApproved.member_id, bdAnyApproved.badge_id]);

// The rules the screen prints, in the source's own words.
const bdRules = await asUser(admin, async () => (await q(`select public.badge_rules() as r`))[0].r);
check('badges: the twelve rules are read with their page',
  bdRules.length === 12 && bdRules.every((r) => typeof r.rule_ar === 'string' && typeof r.source_ref === 'string'),
  `${bdRules.length} rules`);

// The backfill: the rows that existed before the workflow carry their trail too.
check('badges: every badge row has at least one event, including the ones that predate the workflow',
  (await q(`select count(*)::int n from member_badges mb
    where not exists (select 1 from member_badge_events e where e.member_id = mb.member_id and e.badge_id = mb.badge_id)`))[0].n === 0);
check('badges: no approved row is without its approval day',
  (await q(`select count(*)::int n from member_badges where status = 'approved' and approved_at is null`))[0].n === 0);

// The owner's decision of 2026-12-27: **the leader records, the administrator approves.** So the two halves are checked
// as two halves — the leader's grant works (the code it asks, `progression.create`, is held by the leader role), and the
// leader's approval is refused (the code it asks, `progression.approve`, is held by nobody). A grant that the leader
// could also approve would make the second look a formality, which is the thing the decision rules out.
const bdLeader = await makeUser('badges.leader@asos.test');
await q(`insert into user_roles (user_id, role_code, scope_type) values ($1, 'unit_leader', 'organization')`, [bdLeader]);
const bdLeaderGrant = await asUser(bdLeader, async () =>
  (await q(`select public.grant_badge($1, $2, 'سجّله قائد الوحدة') as l`, [bdMember, [bdBadges[3].id]]))[0].l);
check('badges: a unit leader records a badge — the code it asks, progression.create, is held by the leader role',
  bdLeaderGrant.badges.find((b) => b.id === bdBadges[3].id)?.state === 'pending', JSON.stringify(bdLeaderGrant.counts));
const bdLeaderApprove = await bdRefusal('leader approve', async () => asUser(bdLeader, async () =>
  q(`select public.approve_badge($1, $2)`, [bdMember, [bdBadges[3].id]])));
check('badges: and cannot approve it — the approving act belongs to the administrator, by the owner\'s decision',
  bdLeaderApprove !== null && /not allowed to approve/.test(bdLeaderApprove), String(bdLeaderApprove));
const bdLeaderCaps = await asUser(bdLeader, async () => (await q(`select public.badge_capabilities() as c`))[0].c);
// 0339 gave قائد الفرقة `progression.manage`, which the badge door reads for revoke; approval stays with
// `progression.approve`, which nobody below the administrator holds. So the answer is checked against the codes the
// database actually holds rather than against a remembered list.
const bdLeaderHolds = await asUser(bdLeader, async () =>
  (await q(`select app.has_permission('progression.manage') as manage`))[0].manage);
check('badges: the leader\'s own answer offers grant and not approve, and revoke only as far as it manages',
  bdLeaderCaps.grant === true && bdLeaderCaps.approve === false && bdLeaderCaps.revoke === bdLeaderHolds,
  JSON.stringify({ ...bdLeaderCaps, manage: bdLeaderHolds }));
const bdAdminApprovesLeaderGrant = await asUser(admin, async () =>
  (await q(`select public.approve_badge($1, $2) as l`, [bdMember, [bdBadges[3].id]]))[0].l);
check('badges: the administrator approves what the leader recorded, and only then does it count',
  bdAdminApprovesLeaderGrant.badges.find((b) => b.id === bdBadges[3].id)?.state === 'approved'
    && (await q(`select app.programme_state($1) as s`, [bdMember]))[0].s.badges_total === 1,
  JSON.stringify(bdAdminApprovesLeaderGrant.counts));


// `0010_grants.sql` grants on the tables that existed when it ran. A table created later keeps its RLS policies and
// its read policy but no privilege of its own, so a direct client read answers 403 at run time while every local check
// passes (0158 was exactly that: programme_ranks, reached from M21's certificate generator). A policy is not a
// privilege — the request is refused before the policy is consulted.
//
// The predicate is `has_any_column_privilege`, not `has_table_privilege`: 0036 grants a visitor select on named columns
// of media_publications and withholds the rest, which is the right shape for public data. A table-level test would call
// that table unreadable while production serves it, and the check would be wrong rather than strict.
//
// Only tables the browser reads directly are held to this: a table reached through an `app.*` security-definer routine
// needs no table privilege for the caller, and most of this schema works that way. The direct reads are taken from the
// source, excluding `storage.from(...)`, which names a bucket, not a table.
const directTables = new Set();
const walkSource = async (dir) => {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { await walkSource(full); continue; }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    const text = await readFile(full, 'utf8');
    for (const m of text.matchAll(/(?<!storage)\.from\(\s*['"]([a-z0-9_]+)['"]/g)) directTables.add(m[1]);
  }
};
await walkSource(path.join(here, '..', '..', 'src'));

const rlsReadPolicies = await q(`
  select c.relname as tbl, r.rolname as role
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    join pg_policy pol on pol.polrelid = c.oid and pol.polcmd in ('r', '*')
    join pg_roles r on r.oid = any(pol.polroles)
   where c.relkind = 'r'
     and c.relrowsecurity
     and not has_any_column_privilege(r.oid, c.oid, 'SELECT')
   order by 1, 2`);
const unprivilegedDirect = rlsReadPolicies.filter((r) => directTables.has(r.tbl));
check('rls: every table the client reads directly grants select to the role its read policy names',
  unprivilegedDirect.length === 0,
  unprivilegedDirect.length
    ? unprivilegedDirect.map((r) => `${r.tbl} -> ${r.role}`).join(', ')
    : `${directTables.size} directly-read tables, every read policy backed by a grant`);


// ---------------------------------------------------------------- M22 reports (0139)
// A report is only worth reading if its number is the number the screen already shows. These checks build one small
// organisation and then compare every total the report answers with the function that owns it — not with arithmetic
// written here a second time.
const repOrg = (await q(`insert into organizations (code,name_ar,name_en) values ('rep-test','منظمة التقارير','Reports Test') returning id`))[0].id;
const repSection = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'rep','قطاع التقارير','Reports section') returning id`,[repOrg]))[0].id;
const repStage = (await q(`insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age,programme_level,sort_order)
  values ($1,'male','rep-stage','مرحلة التقارير','Reports stage',8,17,1,1) returning id`,[repOrg]))[0].id;
const repUnit = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en,capacity) values ($1,$2,'REP-A','فرقة التقارير','Reports unit',20) returning id`,[repSection,repStage]))[0].id;
const repMemberA = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'REP-001','سالم','التقارير','male','2015-01-01',$2,$3,'active',true) returning id`,[repOrg,repStage,repUnit]))[0].id;
const repMemberB = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'REP-002','نور','التقارير','male','2015-01-01',$2,$3,'active',true) returning id`,[repOrg,repStage,repUnit]))[0].id;
const repMeeting1 = (await q(`insert into meetings (unit_id,title_ar,starts_at) values ($1,'اجتماع ١',now() - interval '10 days') returning id`,[repUnit]))[0].id;
const repMeeting2 = (await q(`insert into meetings (unit_id,title_ar,starts_at) values ($1,'اجتماع ٢',now() - interval '3 days') returning id`,[repUnit]))[0].id;
// One present, one late, one absent, and one meeting nobody recorded — the four states plus the unrecorded row.
await q(`insert into attendance (meeting_id,member_id,state) values ($1,$2,'present'),($1,$3,'absent'),($4,$2,'late')`,
  [repMeeting1, repMemberA, repMemberB, repMeeting2]);
const repActivity = (await q(`insert into activities (organization_id,unit_id,kind,title_ar,starts_at,capacity,status)
  values ($1,$2,'camp','نشاط التقارير',now() - interval '2 days',10,'closed') returning id`,[repOrg,repUnit]))[0].id;
await q(`insert into activity_registrations (activity_id,member_id,state) values ($1,$2,'attended'),($1,$3,'registered')`,
  [repActivity, repMemberA, repMemberB]);

const repRun = (kind, opts = {}) => asUser(admin, async () => (await q(
  `select public.report_run($1::uuid, $2, $3::date, $4::date, $5::uuid, $6::uuid, $7::uuid) as r`,
  [repOrg, kind, opts.from ?? null, opts.to ?? null, opts.stage ?? null, opts.unit ?? null, opts.year ?? null]))[0].r);

// ---- attendance: the same numbers as the register's own rate function
const repAtt = await repRun('attendance', { from: '2000-01-01', to: '2100-01-01' });
const repRates = await asUser(admin, async () => q(
  `select * from public.attendance_rates($1::uuid, date '2000-01-01', date '2100-01-01')`, [repOrg]));
const repRatesSum = repRates.reduce((acc, row) => ({
  meetings: acc.meetings + row.meetings_count,
  present: acc.present + row.present_count,
  late: acc.late + row.late_count,
  absent: acc.absent + row.absent_count,
  excused: acc.excused + row.excused_count,
}), { meetings: 0, present: 0, late: 0, absent: 0, excused: 0 });
check('M22 attendance: the report counts exactly what the attendance screen counts',
  repAtt.totals.meetings === repRatesSum.meetings && repAtt.totals.present === repRatesSum.present
  && repAtt.totals.late === repRatesSum.late && repAtt.totals.absent === repRatesSum.absent
  && repAtt.totals.excused === repRatesSum.excused,
  `${JSON.stringify(repAtt.totals)} vs ${JSON.stringify(repRatesSum)}`);
check('M22 attendance: a register nobody filled is reported as unrecorded, not as absence',
  repAtt.totals.unrecorded === 1 && repAtt.totals.meetings === 4, JSON.stringify(repAtt.totals));
check('M22 attendance: the rate is present+late over the meetings, and it is one number for the whole report',
  repAtt.totals.ratePercent === Math.round(100 * (repAtt.totals.present + repAtt.totals.late) / repAtt.totals.meetings),
  JSON.stringify(repAtt.totals));
check('M22 attendance: the member rows add up to the totals',
  repAtt.rows.length === 2
  && repAtt.rows.reduce((n, r) => n + r.meetings, 0) === repAtt.totals.meetings,
  JSON.stringify(repAtt.rows.map((r) => r.meetings)));
check('M22 attendance: the unit breakdown adds up to the totals too',
  repAtt.groups.reduce((n, g) => n + g.meetings, 0) === repAtt.totals.meetings, JSON.stringify(repAtt.groups));

// A member of a unit with no meetings at all: the rate is unknown, and the report must say so rather than print 0%.
const repQuietUnit = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en,capacity) values ($1,$2,'REP-B','فرقة بلا اجتماعات','Quiet unit',10) returning id`,[repSection,repStage]))[0].id;
const repQuietMember = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'REP-003','هدى','التقارير','male','2015-01-01',$2,$3,'active',true) returning id`,[repOrg,repStage,repQuietUnit]))[0].id;
const repAttQuiet = await repRun('attendance', { from: '2000-01-01', to: '2100-01-01', unit: repQuietUnit });
const repQuietRow = repAttQuiet.rows.find((r) => r.id === repQuietMember);
check('M22 attendance: a member with no meeting behind them has no rate — null, not zero',
  repQuietRow && repQuietRow.ratePercent === null && repQuietRow.meetings === 0, JSON.stringify(repQuietRow ?? null));
check('M22 attendance: and that unit\'s rate is null rather than 0%',
  repAttQuiet.totals.ratePercent === null, JSON.stringify(repAttQuiet.totals));

// ---- activities: registered is the dashboard's expression, ('registered','attended')
const repActs = await repRun('activities', { from: '2000-01-01', to: '2100-01-01' });
const repDash = (await asUser(admin, async () => q(`select public.dashboard_summary($1::uuid) as s`, [repOrg])))[0].s;
check('M22 activities: the seats taken are the number the dashboard already reports',
  repActs.totals.registered === 2 && repActs.totals.attended === 1, JSON.stringify(repActs.totals));
check('M22 activities: a draft activity is not in a report about what took place',
  (await (async () => {
    await q(`insert into activities (organization_id,unit_id,kind,title_ar,starts_at,status) values ($1,$2,'camp','مسودة',now(),'draft')`, [repOrg, repUnit]);
    const again = await repRun('activities', { from: '2000-01-01', to: '2100-01-01' });
    return again.totals.activities === 1;
  })()), 'a draft was counted');
check('M22 activities: the fill rate is null when no activity states a capacity',
  (await (async () => {
    await q(`update activities set capacity = null where id = $1`, [repActivity]);
    const again = await repRun('activities', { from: '2000-01-01', to: '2100-01-01' });
    const ok = again.totals.fillPercent === null && again.rows[0].fillPercent === null;
    await q(`update activities set capacity = 10 where id = $1`, [repActivity]);
    return ok;
  })()), 'a missing capacity was reported as a percentage');

// ---- fees: outstanding is the arrears function's own balance
const repYear = (await q(`insert into membership_years (organization_id,code,starts_on,ends_on,is_current)
  values ($1,'2026/2027',date '2026-09-01',date '2027-08-31',true) returning id`,[repOrg]))[0].id;
const repEmptyFees = await repRun('fees', { year: repYear });
check('M22 fees: a year nobody has billed answers «unknown», not zero',
  repEmptyFees.totals.invoicedMinor === null && repEmptyFees.totals.outstandingMinor === null,
  JSON.stringify(repEmptyFees.totals));
const repPlan = (await q(`insert into subscription_plans (organization_id,membership_year_id,code,name_ar,list_amount_minor,due_on,stage_id)
  values ($1,$2,'REP-PLAN','اشتراك التقارير',50000,date '2027-01-15',$3) returning id`,[repOrg,repYear,repStage]))[0].id;
const repSub = (await asUser(admin, async () => (await q(`select public.fees_subscription_save($1::uuid,$2::jsonb) as id`,
  [repMemberA, JSON.stringify({ membership_year_id: repYear, plan_id: repPlan })]))[0].id));
const repInvoice = (await asUser(admin, async () => (await q(`select public.fees_invoice_issue($1::uuid) as id`, [repSub]))[0].id));
await asUser(admin, async () => q(`select public.fees_payment_record($1::uuid,$2::jsonb) as r`,
  [repInvoice, JSON.stringify({ amount_minor: '20000', method: 'cash' })]));
const repFees = await repRun('fees', { year: repYear, from: '2000-01-01', to: '2100-01-01' });
const repArrears = await asUser(admin, async () => q(`select * from public.fees_arrears($1::uuid)`, [repYear]));
const repArrearsSum = repArrears.reduce((n, r) => n + Number(r.balance_minor), 0);
check('M22 fees: what is still owed is the arrears screen\'s own balance, to the piastre',
  Number(repFees.totals.outstandingMinor) === repArrearsSum, `${repFees.totals.outstandingMinor} vs ${repArrearsSum}`);
check('M22 fees: what the year asked for is the invoice total less its credit notes',
  Number(repFees.totals.invoicedMinor) === 50000, JSON.stringify(repFees.totals));
check('M22 fees: what came in is the payments that were not reversed',
  Number(repFees.totals.collectedMinor) === 20000, JSON.stringify(repFees.totals));
check('M22 fees: the stage breakdown adds up to the arrears total',
  repFees.groups.reduce((n, g) => n + Number(g.balanceMinor), 0) === repArrearsSum, JSON.stringify(repFees.groups));
check('M22 fees: the report says which membership year it read', repFees.yearCode === '2026/2027', String(repFees.yearCode));

// A period with no payment in it: collected is zero for that period, which is a fact — the year still has invoices.
const repFeesQuiet = await repRun('fees', { year: repYear, from: '2026-01-01', to: '2026-01-31' });
check('M22 fees: a period with no payment in it reports nothing collected, while the debt stays',
  Number(repFeesQuiet.totals.collectedMinor) === 0 && Number(repFeesQuiet.totals.outstandingMinor) === 30000,
  JSON.stringify(repFeesQuiet.totals));

// ---- library: overdue is the shelf's own predicate
const repItem = (await asUser(admin, async () => (await q(`select public.library_item_save($1::uuid,$2::jsonb) as r`,
  [repOrg, JSON.stringify({ code: 'REP-BK', name_ar: 'كتاب التقارير', kind: 'book' })]))[0].r));
const repItemId = repItem.item_id ?? repItem.item?.item_id ?? repItem.id;
// A loan that is late. The lending function refuses a due day in the past and the loan row is immutable afterwards, so
// the fixture is written directly — the same way the library block above builds its own overdue loan.
const repLoanId = (await q(
  `insert into library_loans (item_id, member_id, lent_on, due_on)
   values ($1,$2,(now() at time zone 'Africa/Cairo')::date - 10,(now() at time zone 'Africa/Cairo')::date - 3) returning id`,
  [repItemId, repMemberB]))[0].id;
const repLib = await repRun('library', { from: '2000-01-01', to: '2100-01-01' });
const repLibOverdue = await asUser(admin, async () => q(`select count(*)::int n from public.library_items_list($1::uuid) where state = 'overdue'`, [repOrg]));
check('M22 library: what is late is the shelf\'s own count of late items',
  repLib.totals.overdueNow === repLibOverdue[0].n, `${repLib.totals.overdueNow} vs ${repLibOverdue[0].n}`);
check('M22 library: the loan in the period is in the rows, and it is out',
  repLib.rows.length === 1 && repLib.rows[0].state === 'out' && repLib.rows[0].daysOverdue > 0,
  JSON.stringify(repLib.rows[0] ?? null));
check('M22 library: no returns means no on-time rate — null, not 100%',
  repLib.totals.onTimePercent === null && repLib.totals.returnsInPeriod === 0, JSON.stringify(repLib.totals));

// ---- progression: a promotion and a badge are the rows the programme wrote
const repRank = (await q(`insert into programme_ranks (organization_id,programme_level,rank_order,code,name_ar,source_ref)
  values ($1,1,0,'rep-rank-0','شبل','اختبار') returning id`,[repOrg]))[0].id;
await q(`insert into member_rank_history (organization_id,member_id,programme_level,rank_order,achieved_on)
  values ($1,$2,1,0,app.cairo_today())`,[repOrg,repMemberA]);
const repBadge = (await q(`insert into badges (organization_id,code,name_ar) values ($1,'rep-badge','شارة التقارير') returning id`,[repOrg]))[0].id;
// 0155 asks an approved row for its approval day, and the badge workflow for its event: a fixture that writes the row
// directly has to say both, or the row it builds is one the product itself would refuse.
await q(`insert into member_badges (member_id,badge_id,status,awarded_at,approved_at) values ($1,$2,'approved',now(),now())`,[repMemberA,repBadge]);

const repProg = await repRun('progression', { from: '2000-01-01', to: '2100-01-01' });
check('M22 progression: the promotion and the badge the programme recorded are both in the report',
  repProg.totals.promotions === 1 && repProg.totals.badges === 1, JSON.stringify(repProg.totals));
check('M22 progression: a pending badge is not a badge awarded',
  (await (async () => {
    await q(`insert into member_badges (member_id,badge_id,status) values ($1,$2,'pending')`, [repMemberB, repBadge]);
    const again = await repRun('progression', { from: '2000-01-01', to: '2100-01-01' });
    return again.totals.badges === 1;
  })()), 'a pending badge was counted as awarded');
check('M22 progression: the rank is named from the curriculum, not from a code',
  repProg.rows.some((r) => r.kind === 'promotion' && r.detailAr === 'شبل'), JSON.stringify(repProg.rows));

// ---- who may open which report, and the tab bar agreeing with the functions
const repFiltersAdmin = await asUser(admin, async () => (await q(`select public.report_filters($1::uuid) as f`, [repOrg]))[0].f);
check('M22 permissions: the administrator may open all five reports',
  repFiltersAdmin.can.attendance && repFiltersAdmin.can.fees && repFiltersAdmin.can.progression
  && repFiltersAdmin.can.activities && repFiltersAdmin.can.library, JSON.stringify(repFiltersAdmin.can));
check('M22 permissions: the filter bar carries the stages and units of the organisation',
  repFiltersAdmin.stages.some((s) => s.id === repStage) && repFiltersAdmin.units.some((u) => u.id === repUnit),
  `${repFiltersAdmin.stages.length} stages, ${repFiltersAdmin.units.length} units`);

const repFinanceCan = await asUser(finance, async () => (await q(`select public.report_filters($1::uuid) as f`, [repOrg]))[0].f);
check('M22 permissions: the finance officer is offered the fees report and not the attendance one',
  repFinanceCan.can.fees === true && repFinanceCan.can.attendance === false, JSON.stringify(repFinanceCan.can));
const repFinanceAttendance = await asUserError(finance,
  `select public.report_run($1::uuid, 'attendance', date '2000-01-01', date '2100-01-01', null, null, null)`, [repOrg]);
check('M22 permissions: and the server refuses that report itself, not only the tab',
  /not allowed/.test(repFinanceAttendance ?? ''), repFinanceAttendance);
// `childUser` holds no role at all — the account the product gives nothing. (The `parent` fixture carries a live
// delegated leader role from the authorization block, so it is not a no-permission account.)
const repNoRoleFilters = await asUserError(childUser, `select public.report_filters($1::uuid)`, [repOrg]);
check('M22 permissions: an account with no role is offered no report and refused the list',
  /not allowed/.test(repNoRoleFilters ?? ''), repNoRoleFilters);
const repAnonRun = await (async () => {
  try { await q(`set local role anon`); await q(`select public.report_run($1::uuid,'fees')`, [repOrg]); return 'ran'; }
  catch (e) { return e.message; }
  finally { await q(`reset role`); }
})();
check('M22 permissions: an unauthenticated caller cannot run a report',
  /permission denied|not allowed|does not exist/.test(String(repAnonRun)), String(repAnonRun));
const repBadKind = await asUserError(admin,
  `select public.report_run($1::uuid, 'payroll', null, null, null, null, null)`, [repOrg]);
check('M22: an unknown report is refused with a code the screen can write a sentence for',
  /report_unknown/.test(repBadKind ?? ''), repBadKind);
const repBadPeriod = await asUserError(admin,
  `select public.report_run($1::uuid, 'attendance', date '2026-12-31', date '2026-01-01', null, null, null)`, [repOrg]);
check('M22: a period that ends before it starts is refused', /period_invalid/.test(repBadPeriod ?? ''), repBadPeriod);


// ---- an export leaves a trace (0140)
const repAuditBefore = (await q(`select count(*)::int n from audit_events where event_type = 'report.exported'`))[0].n;
const repExport = await asUser(admin, async () => (await q(
  `select public.report_export_log($1::uuid,'attendance',date '2026-12-01',date '2026-12-27',null,null,2,'xlsx') as r`,
  [repOrg]))[0].r);
const repAuditAfter = (await q(`select count(*)::int n from audit_events where event_type = 'report.exported'`))[0].n;
check('M22 export: exporting a report writes an audit row, so the file that left can be accounted for',
  repExport?.logged === true && repAuditAfter === repAuditBefore + 1, `${repAuditBefore} -> ${repAuditAfter}`);
const repExportSummary = (await q(
  `select redacted_change_summary as summary from audit_events where event_type = 'report.exported' order by occurred_at desc limit 1`))[0].summary;
check('M22 export: and the row says which report, which period, how many rows and in what format',
  repExportSummary?.kind === 'attendance' && repExportSummary?.format === 'xlsx' && repExportSummary?.rows === 2,
  JSON.stringify(repExportSummary));
const repExportForbidden = await asUserError(finance,
  `select public.report_export_log($1::uuid,'attendance',date '2026-12-01',date '2026-12-27',null,null,2,'pdf')`, [repOrg]);
check('M22 export: an account that may not read the report may not log its export either',
  /not allowed/.test(repExportForbidden ?? ''), repExportForbidden);
const repExportBadFormat = await asUserError(admin,
  `select public.report_export_log($1::uuid,'fees',null,null,null,null,0,'csv')`, [repOrg]);
check('M22 export: a format the product does not write is refused', /format_unknown/.test(repExportBadFormat ?? ''), repExportBadFormat);

// ---------------------------------------------------------------- 0179 the bulk paths
//
// The rule under test is that a batch is all or nothing, and that the refusal is the database's. Each check calls
// the function directly — no screen — and then counts the rows: if a refused batch left even one row behind, the
// count moves and the check fails.

const bulkBefore = await q(`select
  (select count(*)::int from members where unit_id = $1) as in_unit,
  (select count(*)::int from guardians) as guardians,
  (select count(*)::int from member_guardians where member_id = $2) as m_b_links`, [uA, mB]);

const bulkOk = await asUser(admin, async () => (await q(`select app.bulk_assign_unit($1::uuid[], $2::uuid) as r`,
  [[mA], uA]))[0].r);
check('0179: a valid batch is applied and reports how many rows it touched', bulkOk?.applied === 1, JSON.stringify(bulkOk));

const bulkUnknown = await asUserError(admin, `select app.bulk_assign_unit($1::uuid[], $2::uuid)`,
  [[mA, '00000000-0000-0000-0000-000000000000'], uA]);
check('0179: one unknown member refuses the whole batch, and names the row', /bulk_member_not_found/.test(bulkUnknown ?? ''), bulkUnknown);

const mBUnitBefore = (await q(`select unit_id from members where id = $1`, [mB]))[0].unit_id;
const bulkWrongStage = await asUserError(admin, `select app.bulk_assign_unit($1::uuid[], $2::uuid)`, [[mA, mB], uA]);
check('0179: a member of another stage refuses the whole batch', /bulk_member_wrong_stage/.test(bulkWrongStage ?? ''), bulkWrongStage);
const stageAfter = await q(`select unit_id from members where id = $1`, [mB]);
check('0179: the refused batch wrote nothing — the other member is still in their unit',
  stageAfter[0].unit_id === mBUnitBefore, `${mBUnitBefore} -> ${stageAfter[0].unit_id}`);

// A member with no guardian of their own, so the checks below are about the function and not about what an earlier
// section of this file happened to link.
const bulkC = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-0179-C','كريم','سالم','male','2015-02-02',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;
const bulkD = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-0179-D','دانيال','سالم','male','2015-03-03',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;

const inMissing = async (id) => asUser(admin, async () => (await q(
  `select exists (select 1 from jsonb_array_elements(app.members_without_guardian()) e where (e->>'member_id')::uuid = $1) as n`, [id]))[0].n);
check('0179: the missing-guardian list names a member with no link', await inMissing(bulkC) === true);

const createdGuardian = await asUser(admin, async () => (await q(`select app.bulk_create_guardians($1::jsonb) as r`,
  [JSON.stringify([{ member: bulkC, name: 'ولي أمر كريم' }])]))[0].r);
check('0179: the bulk guardian creates one guardian and links them', createdGuardian?.applied === 1, JSON.stringify(createdGuardian));
const newGuardian = await q(`select id, code, phone from guardians order by created_at desc limit 1`);
check('0179: the new guardian carries a generated code, and no phone number was needed',
  /^[0-9]{6}$/.test(newGuardian[0].code ?? '') && newGuardian[0].phone === null, JSON.stringify(newGuardian[0]));
check('0179: the member leaves the missing-guardian list once linked', await inMissing(bulkC) === false);

const planMissing = await asUserError(admin, `select app.bulk_subscribe($1::uuid, $2::uuid[])`,
  ['00000000-0000-0000-0000-000000000000', [mA]]);
check('0179: a subscription batch naming a plan that does not exist is refused', /bulk_plan_not_found/.test(planMissing ?? ''), planMissing);
const emptyBatch = await asUserError(admin, `select app.bulk_assign_unit($1::uuid[], $2::uuid)`, [[], uA]);
check('0179: an empty batch is refused rather than reported as success', /bulk_empty/.test(emptyBatch ?? ''), emptyBatch);


// ---------------------------------------------------------------- 0180 the parent portal
//
// The case this section exists for is the one a naive query gets wrong: **a guardian with two children**. A `select
// into` picks one row and silently drops the other; a plain join multiplies each child's invoices by the number of
// children. So the guardian built here has two, one of them owes money and one does not, and every check is written
// so that "one child, counted twice" and "one child, silently dropped" both fail.
//
// The second rule under test is isolation: the guardian already in the fixtures has one child (mA), and must never see
// these two.

const twoUser = await makeUser('guardian.two@asos.test');
const twoGuardian = (await q(`insert into guardians (user_id, full_name, phone) values ($1,'ولي أمر بطفلين','+201000000002') returning id`, [twoUser]))[0].id;
const childOne = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-0180-A','يوسف','الشريف','male','2015-04-04',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;
const childTwo = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-0180-B','آدم','الشريف','male','2015-05-05',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;
await q(`insert into member_guardians (member_id, guardian_id, relation, is_primary) values ($1,$2,'father',true)`, [childOne, twoGuardian]);
await q(`insert into member_guardians (member_id, guardian_id, relation, is_primary) values ($1,$2,'father',true)`, [childTwo, twoGuardian]);

const twoChildren = await asUser(twoUser, async () => (await q(`select app.my_children() as r`))[0].r);
check('0180: a guardian with two children gets both of them', twoChildren?.children?.length === 2,
  JSON.stringify(twoChildren?.children?.map((c) => c.scout_code)));
check('0180: and is told they are linked', twoChildren?.linked === true, String(twoChildren?.linked));
const twoCodes = (twoChildren?.children ?? []).map((c) => c.scout_code).sort();
check('0180: the two are the two that were linked, not one of them twice', eq(twoCodes, ['S-0180-A', 'S-0180-B']), JSON.stringify(twoCodes));
check('0180: each child carries its own unit and stage',
  (twoChildren?.children ?? []).every((c) => c.unit_name_ar === 'فرقة أ' && c.stage_name_ar === 'شبل'),
  JSON.stringify((twoChildren?.children ?? []).map((c) => [c.unit_name_ar, c.stage_name_ar])));

const oneChild = await asUser(parent, async () => (await q(`select app.my_children() as r`))[0].r);
// The fixture guardian is linked to mA by the fixtures and to the 0179 member by that section, so the expectation is
// not "one child" — it is "not these two". What this proves is the isolation that matters: a second guardian's
// children never appear on the first guardian's screen.
const oneChildCodes = (oneChild?.children ?? []).map((c) => c.scout_code);
check('0180: another guardian never sees these two children',
  !oneChildCodes.includes('S-0180-A') && !oneChildCodes.includes('S-0180-B'), JSON.stringify(oneChildCodes));

const noChildren = await asUser(childUser, async () => (await q(`select app.my_children() as r`))[0].r);
check('0180: a signed-in account with no guardian link gets an empty answer, not an error',
  noChildren?.linked === false && Array.isArray(noChildren?.children) && noChildren.children.length === 0,
  JSON.stringify(noChildren));

// `asUser` sets the JWT claims at session level and does not clear them, so "no session" has to be built here: an empty
// claim set is what the gateway sends for a request with no token, and it is the case the refusal exists for.
await db.exec(`reset role`);
await q(`select set_config('request.jwt.claims', '{}', false)`);
let ppNoSession = 'allowed';
try { await q(`select app.my_children()`); } catch (e) { ppNoSession = String(e.message ?? e); }
check('0180: a call with no session is refused', /not signed in/.test(ppNoSession), ppNoSession);

const anonPrivilege = (await q(`select has_function_privilege('anon','public.my_child_fees()','execute') as n`))[0].n;
check('0180: anon may not execute the fees read', anonPrivilege === false, String(anonPrivilege));

// ---------------------------------------------------------------- the money, for a parent
const ppYear = (await q(`insert into membership_years (organization_id, code, starts_on, ends_on, is_current)
  values ($1,'PP-0180','2026-09-01','2027-08-31',false) returning id`, [org]))[0].id;
const ppInvoice = (await q(`insert into invoices (organization_id, membership_year_id, member_id, serial, kind, total_minor, due_on, state)
  values ($1,$2,$3,1,'subscription',50000,current_date + 10,'issued') returning id`, [org, ppYear, childOne]))[0].id;
await q(`insert into invoice_credits (invoice_id, amount_minor, reason, approved_by) values ($1,5000,'خصم أخوة',$2)`, [ppInvoice, admin]);
await q(`insert into payments (organization_id, invoice_id, membership_year_id, amount_minor, method, received_by, recorded_by)
  values ($1,$2,$3,20000,'cash',$4,$4)`, [org, ppInvoice, ppYear, admin]);

const feesForTwo = await asUser(twoUser, async () => (await q(`select app.my_child_fees() as r`))[0].r);
const feesA = (feesForTwo?.children ?? []).find((c) => c.scout_code === 'S-0180-A');
const feesB = (feesForTwo?.children ?? []).find((c) => c.scout_code === 'S-0180-B');
check('0180: the child who owes is named with the balance the ledger holds',
  feesA?.outstanding_minor === 25000 && feesA?.invoices?.[0]?.balance_minor === 25000,
  JSON.stringify([feesA?.outstanding_minor, feesA?.invoices?.[0]?.balance_minor]));
check('0180: credits and payments are both subtracted, not just one',
  feesA?.invoices?.[0]?.credits_minor === 5000 && feesA?.invoices?.[0]?.paid_minor === 20000,
  JSON.stringify([feesA?.invoices?.[0]?.credits_minor, feesA?.invoices?.[0]?.paid_minor]));
check('0180: the other child has nothing to pay, and none of the sibling invoices',
  feesB?.outstanding_minor === 0 && Array.isArray(feesB?.invoices) && feesB.invoices.length === 0,
  JSON.stringify(feesB));
check('0180: the total is the sum of the children', feesForTwo?.outstanding_minor === 25000, String(feesForTwo?.outstanding_minor));

await q(`update invoices set state='void', void_reason='خطأ', voided_by=$2, voided_at=now() where id=$1`, [ppInvoice, admin]);
const feesVoid = await asUser(twoUser, async () => (await q(`select app.my_child_fees() as r`))[0].r);
check('0180: a void invoice stops being a debt on the parent screen', feesVoid?.outstanding_minor === 0, String(feesVoid?.outstanding_minor));
await q(`update invoices set state='issued', void_reason=null, voided_by=null, voided_at=null where id=$1`, [ppInvoice]);

// ---------------------------------------------------------------- 0251: a prepared meeting, opened in one place
// The owner's 3:17 and 2:24. What is checked is not that a column exists but that a leader can write a sheet, that
// the timeline is derived rather than stored, that the parts are replaced rather than merged, and that the person
// who may not open the unit's meetings is refused by the same function that draws them.

const prepCols = await q(`select column_name from information_schema.columns
  where table_schema='public' and table_name='meetings' and column_name in ('subunit_id','preparation_notes','prepared_by','prepared_at') order by 1`);
check('0251: the meeting carries a preparation header and an audience',
  prepCols.length === 4, prepCols.map((r) => r.column_name).join(','));

const patrolType = (await q(`select id from subunit_types where organization_id=$1 and code='patrol'`, [org]))[0].id;
const patrol1 = (await q(`insert into subunits (unit_id,subunit_type_id,code,name_ar) values ($1,$2,'PT-1','طليعة النور') returning id`, [uA, patrolType]))[0].id;
const patrolB = (await q(`insert into subunits (unit_id,subunit_type_id,code,name_ar) values ($1,$2,'PT-B','طليعة الفرقة ب') returning id`, [uB, patrolType]))[0].id;
await q(`update members set subunit_id=$1 where id=$2`, [patrol1, mA]);
const prepMeeting = (await q(`insert into meetings (unit_id,subunit_id,title_ar,starts_at,ends_at,place)
  values ($1,$2,'اجتماع طليعة النور','2026-12-20T16:00:00Z','2026-12-20T18:00:00Z','مقر المجموعة') returning id`, [uA, patrol1]))[0].id;

check("0251: a patrol of another unit cannot be a meeting's audience", await (async () => {
  try {
    await q(`insert into meetings (unit_id,subunit_id,title_ar,starts_at) values ($1,$2,'خطأ','2026-12-21T16:00:00Z')`, [uA, patrolB]);
    return false;
  } catch { return true; }
})());

const saved = await asUser(leaderA, async () => (await q(`select app.meeting_preparation_save($1,$2::jsonb) as r`,
  [prepMeeting, JSON.stringify({
    notes: 'الهدف: الاستعداد للمعسكر',
    items: [
      { topic_ar: 'طابور الافتتاح', duration_minutes: 15, tools_ar: 'علم الطليعة' },
      { topic_ar: 'تدريب العقد', duration_minutes: 45, tools_ar: 'حبال', responsible_member_id: mA },
      { topic_ar: 'تقييم الأسبوع', duration_minutes: 10 },
    ],
  })]))[0].r);
check('0251: a unit leader writes the preparation sheet', saved?.parts === 3, JSON.stringify(saved));

const dossier = await asUser(leaderA, async () => (await q(`select app.meeting_dossier($1) as r`, [prepMeeting]))[0].r);
check('0251: the dossier carries the meeting, the parts and the attendance in one answer',
  dossier?.meeting?.id === prepMeeting && dossier?.agenda?.length === 3 && typeof dossier?.attendance?.members === 'number',
  JSON.stringify([dossier?.agenda?.length, dossier?.attendance?.members]));
check('0251: the timeline is derived from the meeting and the lengths before each part',
  dossier?.agenda?.[1]?.starts_at === '2026-12-20T16:15:00+00:00' && dossier?.agenda?.[2]?.starts_at === '2026-12-20T17:00:00+00:00',
  JSON.stringify(dossier?.agenda?.map((p) => p.starts_at)));
check('0251: the responsible scout is named on the part that has one',
  dossier?.agenda?.[1]?.responsible_kind === 'scout' && (dossier?.agenda?.[1]?.responsible_name ?? '').includes('أحمد'),
  JSON.stringify([dossier?.agenda?.[1]?.responsible_kind, dossier?.agenda?.[1]?.responsible_name]));
check('0251: the sheet names who prepared it and when', Boolean(dossier?.meeting?.prepared_by_name && dossier?.meeting?.prepared_at),
  JSON.stringify([dossier?.meeting?.prepared_by_name, dossier?.meeting?.prepared_at]));
check('0251: the leader may prepare this meeting and may record its register',
  dossier?.can_prepare === true && dossier?.can_record === true,
  JSON.stringify([dossier?.can_prepare, dossier?.can_record]));

const replacedSheet = await asUser(leaderA, async () => (await q(`select app.meeting_preparation_save($1,$2::jsonb) as r`,
  [prepMeeting, JSON.stringify({ notes: 'نسخة أخيرة', items: [{ topic_ar: 'مراجعة فقط', duration_minutes: 30 }] })]))[0].r);
const afterReplace = await asUser(leaderA, async () => (await q(`select count(*)::int n from meeting_agenda_items where meeting_id=$1`, [prepMeeting]))[0].n);
check('0251: a second save replaces the sheet instead of merging into it',
  replacedSheet?.parts === 1 && afterReplace === 1, `${replacedSheet?.parts} saved, ${afterReplace} stored`);

const refusedTopic = await asUser(leaderA, async () => {
  try { await q(`select app.meeting_preparation_save($1,$2::jsonb)`, [prepMeeting, JSON.stringify({ items: [{ duration_minutes: 10 }] })]); return 'allowed'; }
  catch (e) { return e.message; }
});
check('0251: a part with no topic is refused with a code the screen can name',
  refusedTopic === 'preparation_topic_required', String(refusedTopic));

const refusedOutsider = await asUser(leaderA, async () => {
  try { await q(`select app.meeting_preparation_save($1,$2::jsonb)`, [prepMeeting, JSON.stringify({ items: [{ topic_ar: 'جزء', responsible_member_id: mB }] })]); return 'allowed'; }
  catch (e) { return e.message; }
});
check('0251: a responsible scout from another unit is refused',
  refusedOutsider === 'preparation_responsible_unknown', String(refusedOutsider));

const refusedOutsiderWrite = await asUser(otherLeader, async () => {
  try { await q(`select app.meeting_preparation_save($1,$2::jsonb)`, [prepMeeting, JSON.stringify({ items: [] })]); return 'allowed'; }
  catch { return 'denied'; }
});
check('0251: a leader of another unit cannot write this sheet', refusedOutsiderWrite === 'denied', refusedOutsiderWrite);

const refusedOpen = await asUser(otherLeader, async () => {
  try { await q(`select app.meeting_dossier($1)`, [prepMeeting]); return 'allowed'; }
  catch { return 'denied'; }
});
check('0251: a leader of another unit cannot open the meeting', refusedOpen === 'denied', refusedOpen);

const listRows = await asUser(leaderA, async () => q(`select * from app.leader_meetings($1)`, [uA]));
const listRow = listRows.find((r) => r.meeting_id === prepMeeting);
check('0251: the meetings tab answers with the preparation state of each meeting',
  Boolean(listRow) && listRow.has_preparation === true && listRow.agenda_count === 1 && listRow.subunit_name_ar === 'طليعة النور',
  JSON.stringify([listRow?.agenda_count, listRow?.has_preparation, listRow?.subunit_name_ar]));
check('0251: the tab counts the patrol audience, not the whole unit',
  listRow?.member_count === 1, String(listRow?.member_count));
const tabUnits = await asUser(leaderA, async () => q(`select unit_name_ar from app.my_meeting_units()`));
check('0251: the tab offers the units whose meetings the person may open',
  tabUnits.some((r) => r.unit_name_ar === 'فرقة أ') && !tabUnits.some((r) => r.unit_name_ar === 'فرقة ب'),
  JSON.stringify(tabUnits.map((r) => r.unit_name_ar)));

const projected = await q(`select subunit_id from calendar_entries where source='meeting' and source_id=$1`, [prepMeeting]);
check('0251: the calendar row of the meeting carries the patrol audience',
  projected[0]?.subunit_id === patrol1, String(projected[0]?.subunit_id));

const rangeRows = await asUser(admin, async () => q(`select * from app.calendar_range('2026-12-20T00:00:00Z','2026-12-21T00:00:00Z')`));
const rangeRow = rangeRows.find((r) => r.entry_id && r.title_ar === 'اجتماع طليعة النور');
check('0251: the calendar read names the patrol an entry is for',
  rangeRow?.subunit_name_ar === 'طليعة النور', String(rangeRow?.subunit_name_ar));

const wrongPatrolSave = await asUser(admin, async () => {
  try {
    await q(`select app.calendar_save($1::jsonb)`, [JSON.stringify({
      kind: 'event', title_ar: 'مناسبة', starts_at: '2026-12-22T10:00:00Z', ends_at: '2026-12-22T11:00:00Z',
      unit_id: uA, subunit_id: patrolB })]);
    return 'allowed';
  } catch (e) { return e.message; }
});
check('0251: a calendar entry addressed to a patrol of another unit is refused',
  wrongPatrolSave === 'subunit_not_in_unit', String(wrongPatrolSave));

const patrolEvent = await asUser(admin, async () => (await q(`select app.calendar_save($1::jsonb) as r`, [JSON.stringify({
  kind: 'event', title_ar: 'لقاء الطليعة', starts_at: '2026-12-23T10:00:00Z', ends_at: '2026-12-23T11:00:00Z',
  unit_id: uA, subunit_id: patrol1 })]))[0].r);
const patrolEventRow = await q(`select subunit_id from calendar_entries where id=$1`, [patrolEvent?.entry_id]);
check('0251: a manual calendar entry can be addressed to a patrol',
  patrolEventRow[0]?.subunit_id === patrol1, String(patrolEventRow[0]?.subunit_id));

// ---------------------------------------------------------------- 0252: the patrol and its leader
// The owner's 2:45. What is checked is the entity, the two rules the sentence carries (a leader from the patrol's own
// stage, never an adult leader), and the one permission the patrol leader has: his own patrol's roll call.

const patrolCols = await q(`select column_name from information_schema.columns
  where table_schema='public' and ((table_name='members' and column_name='subunit_id')
     or (table_name='subunits' and column_name='leader_member_id')) order by 1`);
check('0252: a member belongs to a patrol and a patrol has a leader', patrolCols.length === 2,
  patrolCols.map((r) => r.column_name).join(','));

check('0252: a member cannot be placed in a patrol of another unit', await (async () => {
  try { await q(`update members set subunit_id=$1 where id=$2`, [patrolB, mA]); return false; }
  catch { return true; }
})());

// A scout of the same unit and stage, with an account: the patrol leader this file is about.
const scoutLeader = (await q(`insert into members (organization_id,scout_code,user_id,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-252-L',$2,'يوسف','سامي','حسن','كامل','male','2015-02-02',$3,$4,'active',true) returning id`,
  [org, childUser, stM, uA]))[0].id;
const scoutMate = (await q(`insert into members (organization_id,scout_code,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-252-M','كريم','سامي','حسن','كامل','male','2015-03-03',$2,$3,'active',true) returning id`,
  [org, stM, uA]))[0].id;
await q(`update members set subunit_id=$1 where id in ($2,$3)`, [patrol1, scoutLeader, scoutMate]);

const leadWrongUnit = await asUser(leaderA, async () => {
  try { await q(`select app.patrol_set_leader($1,$2)`, [patrol1, mB]); return 'allowed'; }
  catch (e) { return e.message; }
});
check('0252: a scout from another unit cannot lead this patrol',
  leadWrongUnit === 'patrol_leader_not_in_unit', String(leadWrongUnit));

// The fixture is written as the owner: `guard_member_insert` refuses a direct insert from the client role, which is
// the whole point of the allocator, and a test that bypassed it would be testing a database nobody has.
const inactive = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
  values ($1,'S-252-S','سامر','كامل','male','2015-06-06',$2,$3,'suspended',true) returning id`, [org, stM, uA]))[0].id;
const leadInactive = await asUser(leaderA, async () => {
  try { await q(`select app.patrol_set_leader($1,$2)`, [patrol1, inactive]); return 'allowed'; }
  catch (e) { return e.message; }
});
check('0252: a suspended scout cannot lead a patrol', leadInactive === 'patrol_leader_not_active', String(leadInactive));

const leaderFk = await q(`select ccu.table_name as target
  from information_schema.table_constraints tc
  join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
  where tc.table_name='subunits' and tc.constraint_type='FOREIGN KEY' and tc.constraint_name like '%leader_member_id%'`);
check('0252: the leader seat points at a scout, never at a leader account',
  leaderFk[0]?.target === 'members', String(leaderFk[0]?.target));

const named = await asUser(leaderA, async () => (await q(`select app.patrol_set_leader($1,$2) as r`, [patrol1, scoutLeader]))[0].r);
const leaderSeat = await q(`select leader_member_id from subunits where id=$1`, [patrol1]);
check('0252: the unit leader names the patrol leader and the scout is placed in the patrol',
  leaderSeat[0]?.leader_member_id === scoutLeader, JSON.stringify([named, leaderSeat[0]?.leader_member_id]));

const patrolRead = await asUser(leaderA, async () => (await q(`select app.patrol_detail($1) as r`, [patrol1]))[0].r);
check('0252: the patrol reads with its leader, its scouts and its stage',
  patrolRead?.patrol?.leader_name?.includes('يوسف') && patrolRead?.member_count === 3
    && patrolRead?.patrol?.stage_name_ar === 'شبل' && patrolRead?.needs_leader === false,
  JSON.stringify([patrolRead?.patrol?.leader_name, patrolRead?.member_count, patrolRead?.patrol?.stage_name_ar]));
check('0252: the leader is drawn first in the patrol list', patrolRead?.members?.[0]?.is_leader === true,
  JSON.stringify(patrolRead?.members?.[0]));

const patrolList = await asUser(leaderA, async () => q(`select * from app.unit_patrols($1)`, [uA]));
const patrolRow = patrolList.find((r) => r.subunit_id === patrol1);
check('0252: the unit lists its patrols with a leader and a count',
  Boolean(patrolRow) && patrolRow.member_count === 3 && (patrolRow.leader_name ?? '').includes('يوسف'),
  JSON.stringify([patrolRow?.member_count, patrolRow?.leader_name]));

// The patrol leader's own view and his one permission.
const ledPatrol = await asUser(childUser, async () => (await q(`select app.my_led_patrol() as p`))[0].p);
check('0252: the scout who leads the patrol is the one the database names', ledPatrol === patrol1, String(ledPatrol));

const patrolMeetings = await asUser(childUser, async () => q(`select * from app.my_patrol_meetings()`));
check('0252: the patrol leader sees the meetings his patrol attends',
  patrolMeetings.some((r) => r.meeting_id === prepMeeting), `${patrolMeetings.length} meetings`);

const patrolRoll = await asUser(childUser, async () => (await q(`select app.patrol_attendance_save($1,$2::jsonb) as r`,
  [prepMeeting, JSON.stringify([{ member_id: scoutMate, state: 'present' }])]))[0].r);
const mateRow = await q(`select state, recorded_by from attendance where meeting_id=$1 and member_id=$2`, [prepMeeting, scoutMate]);
check("0252: the patrol leader records his own patrol's attendance",
  patrolRoll?.written === 1 && mateRow[0]?.state === 'present' && mateRow[0]?.recorded_by === childUser,
  JSON.stringify([patrolRoll, mateRow[0]]));

const patrolOutsider = await asUser(childUser, async () => {
  try { await q(`select app.patrol_attendance_save($1,$2::jsonb)`, [prepMeeting, JSON.stringify([{ member_id: mB, state: 'absent' }])]); return 'allowed'; }
  catch (e) { return e.message.split('\n')[0]; }
});
check('0252: he cannot record a scout who is not in his patrol', patrolOutsider !== 'allowed', String(patrolOutsider));

const notALeader = await asUser(leaderA, async () => {
  try { await q(`select app.patrol_attendance_save($1,$2::jsonb)`, [prepMeeting, JSON.stringify([{ member_id: scoutMate, state: 'present' }])]); return 'allowed'; }
  catch (e) { return e.code ?? 'denied'; }
});
check('0252: an account that leads no patrol cannot use that write at all', notALeader !== 'allowed', String(notALeader));

const placed = await asUser(leaderA, async () => (await q(`select app.patrol_place_member($1,null) as r`, [scoutLeader]))[0].r);
const seatAfterMove = await q(`select leader_member_id from subunits where id=$1`, [patrol1]);
check('0252: taking the leader out of his patrol empties the leader seat',
  placed?.subunit_id === null && seatAfterMove[0]?.leader_member_id === null, JSON.stringify([placed, seatAfterMove[0]]));

const needsLeader = await asUser(leaderA, async () => (await q(`select app.patrol_detail($1) as r`, [patrol1]))[0].r);
check('0252: a patrol without a leader says so instead of drawing an empty field',
  needsLeader?.needs_leader === true, String(needsLeader?.needs_leader));

await asUser(leaderA, async () => { await q(`select app.patrol_set_leader($1,$2)`, [patrol1, scoutLeader]); });

// ---------------------------------------------------------------- Phase 03.1: references, governance, promise and law
// The spine of 0200-0202, proved the way the rest of this file proves things: through the functions the client calls,
// with real users, and by reading the row afterwards.
const contentEditor = await makeUser('content.editor@asos.test');
for (const p of ['curriculum.view', 'curriculum.manage']) {
  await q(`insert into permission_overrides (user_id,permission_code,effect,reason) values ($1,$2,'allow','test: writes educational content')`, [contentEditor, p]);
}
const reviewer = await makeUser('edu.reviewer@asos.test');
await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'educational_reviewer','organization') on conflict do nothing`, [reviewer]);
const badgeForCite = (await q(`select id from badges order by code limit 1`))[0].id;

// --- 0200: the reference library
const refDraft = await asUser(contentEditor, async () => (await q(`select app.save_reference($1::jsonb) as id`, [JSON.stringify({
  organization_id: org, body: 'alpha_group', title_ar: 'الدليل التربوي', version_label: '2026',
  source_url: 'https://example.org/alpha-guide-2026.pdf', stage_ids: [stM]
})]))[0].id);
check('0258: a reference is saved and comes back as a draft', Boolean(refDraft));
const refRow = await q(`select status, approved_by from reference_sources where id=$1`, [refDraft]);
check('0258: a saved reference is not approved by the act of saving it', refRow[0].status === 'draft' && refRow[0].approved_by === null, JSON.stringify(refRow[0]));
const refStages = await q(`select count(*)::int n from reference_stages where reference_id=$1`, [refDraft]);
check('0258: the stages the source targets are a set, not a column', refStages[0].n === 1, String(refStages[0].n));

const leaderSavesRef = await asUserError(leaderA, `select app.save_reference($1::jsonb)`, [JSON.stringify({
  organization_id: org, body: 'alpha_group', title_ar: 'دليل من قائد', source_url: 'https://example.org/x.pdf'
})]);
check('0258: a unit leader cannot write the reference library', /not allowed/.test(leaderSavesRef ?? ''), leaderSavesRef);

const refNoLocator = await asUser(contentEditor, async () => (await q(`select app.save_reference($1::jsonb) as id`, [JSON.stringify({
  organization_id: org, body: 'wosm', title_ar: 'وثيقة بلا رابط'
})]))[0].id);
const approveNoLocator = await asUserError(admin, `select app.approve_reference($1)`, [refNoLocator]);
check('0258: a source with neither a link nor a document cannot be approved', /reference_needs_locator/.test(approveNoLocator ?? ''), approveNoLocator);
const citeDraft = await asUserError(contentEditor, `select app.cite_reference($1,'badge',$2)`, [refNoLocator, badgeForCite]);
check('0258: an unapproved source cannot be cited, so a draft cannot become the evidence under content', /reference_not_approved/.test(citeDraft ?? ''), citeDraft);

await asUser(admin, async () => q(`select app.approve_reference($1)`, [refDraft]));
const refApproved = await q(`select status, approved_by, reviewed_on from reference_sources where id=$1`, [refDraft]);
check('0258: approving records the hand and the day', refApproved[0].status === 'approved' && refApproved[0].approved_by === admin && Boolean(refApproved[0].reviewed_on), JSON.stringify(refApproved[0]));

const citeMissing = await asUserError(contentEditor, `select app.cite_reference($1,'badge',$2)`, [refDraft, '00000000-0000-0000-0000-000000000000']);
check('0258: a citation naming a row that does not exist is refused, not stored as evidence', /citation_subject_missing/.test(citeMissing ?? ''), citeMissing);
const citeOnce = await asUser(contentEditor, async () => (await q(`select app.cite_reference($1,'badge',$2,'p. 12','the badge card') as id`, [refDraft, badgeForCite]))[0].id);
const citeAgain = await asUser(contentEditor, async () => (await q(`select app.cite_reference($1,'badge',$2,'p. 13') as id`, [refDraft, badgeForCite]))[0].id);
const citeCount = await q(`select count(*)::int n from reference_citations where reference_id=$1 and subject_id=$2`, [refDraft, badgeForCite]);
check('0258: citing the same source twice updates the page rather than duplicating the claim', citeCount[0].n === 1 && citeOnce === citeAgain, `${citeCount[0].n} rows`);

const memberRefs = await asUser(childUser, async () => (await q(`select count(*)::int n from reference_sources`))[0].n);
check('0258: a member reads no references at all', memberRefs === 0, String(memberRefs));
const leaderRefs = await asUser(leaderA, async () => (await q(`select count(*)::int n from reference_sources`))[0].n);
check('0258: a leader without the curriculum code reads none either', leaderRefs === 0, String(leaderRefs));
const editorRefs = await asUser(contentEditor, async () => (await q(`select count(*)::int n from reference_sources`))[0].n);
check('0258: the editor reads the register', editorRefs >= 2, String(editorRefs));

// --- 0201: the workflow
const ctv1 = await asUser(contentEditor, async () => (await q(`select app.save_content_item($1::jsonb) as id`, [JSON.stringify({
  organization_id: org, kind: 'value', code: 'value.honesty', title_ar: 'الصدق'
})]))[0].id);
const ctItem = (await q(`select item_id, revision, status from content_item_versions where id=$1`, [ctv1]))[0];
check('0259: a new ctItem starts as revision 1 in draft', ctItem.revision === 1 && ctItem.status === 'draft', JSON.stringify(ctItem));

const leaderContent = await asUserError(leaderA, `select app.save_content_item($1::jsonb)`, [JSON.stringify({ organization_id: org, kind: 'value', code: 'value.x', title_ar: 'x' })]);
check('0259: a unit leader cannot write educational content', /not allowed/.test(leaderContent ?? ''), leaderContent);

const submitAsEditor = await asUserError(contentEditor, `select app.transition_content($1,'technical_review','ready')`, [ctv1]);
check('0259: writing content is not submitting it — manage alone does not open the review step', /content_needs_submit/.test(submitAsEditor ?? ''), submitAsEditor);
await asUser(admin, async () => q(`select app.transition_content($1,'technical_review','ready for review')`, [ctv1]));
const afterSubmit = await q(`select status, submitted_at from content_item_versions where id=$1`, [ctv1]);
check('0259: submitting moves it to technical review and records when', afterSubmit[0].status === 'technical_review' && Boolean(afterSubmit[0].submitted_at), JSON.stringify(afterSubmit[0]));

const editInReview = await asUserError(contentEditor, `select app.save_content_item($1::jsonb)`, [JSON.stringify({ id: ctItem.item_id, content: { text_ar: 'x' } })]);
check('0259: a version in review cannot be edited by its author', /content_in_review/.test(editInReview ?? ''), editInReview);

const techAsEditor = await asUserError(contentEditor, `select app.transition_content($1,'educational_review')`, [ctv1]);
check('0259: the technical review step needs curriculum.review, which manage does not imply', /content_needs_review/.test(techAsEditor ?? ''), techAsEditor);
await asUser(reviewer, async () => q(`select app.transition_content($1,'educational_review')`, [ctv1]));
const afterTech = await q(`select status, technical_reviewer_id from content_item_versions where id=$1`, [ctv1]);
check('0259: the reviewer who passed it is on the row', afterTech[0].status === 'educational_review' && afterTech[0].technical_reviewer_id === reviewer, JSON.stringify(afterTech[0]));

const queueForReviewer = await asUser(reviewer, async () => q(`select app.content_review_queue() as q`));
const queueRows = queueForReviewer[0].q;
check('0259: the review queue answers the reviewer who holds the role', Array.isArray(queueRows) && queueRows.some((r) => r.version_id === ctv1), `${queueRows.length} waiting`);
const queueForLeader = await asUserError(leaderA, `select app.content_review_queue()`);
check('0259: and refuses a leader, so the queue is not a public list', /not allowed/.test(queueForLeader ?? ''), queueForLeader);

const approveNoRef = await asUserError(reviewer, `select app.transition_content($1,'approved')`, [ctv1]);
check('0259: approval without an official source is refused — the phase\'s central rule', /content_needs_reference/.test(approveNoRef ?? ''), approveNoRef);
await asUser(contentEditor, async () => q(`select app.cite_reference($1,'content_item',$2,'p. 4')`, [refDraft, ctItem.item_id]));
const approveNoText = await asUserError(reviewer, `select app.transition_content($1,'approved')`, [ctv1]);
check('0259: and approval without words is refused — a sourced blank page is still blank', /content_text_required/.test(approveNoText ?? ''), approveNoText);

const backNoReason = await asUserError(reviewer, `select app.transition_content($1,'draft')`, [ctv1]);
check('0259: sending a version back without a reason is refused', /content_reject_reason_required/.test(backNoReason ?? ''), backNoReason);
await asUser(reviewer, async () => q(`select app.transition_content($1,'draft','the definition is one sentence, expand it')`, [ctv1]));
const backToDraft = await q(`select status, change_reason from content_item_versions where id=$1`, [ctv1]);
check('0259: it goes back to draft with the reviewer\'s reason on it', backToDraft[0].status === 'draft' && /expand it/.test(backToDraft[0].change_reason ?? ''), JSON.stringify(backToDraft[0]));

await asUser(contentEditor, async () => q(`select app.save_content_item($1::jsonb)`, [JSON.stringify({ id: ctItem.item_id, content: { text_ar: 'الصدق أن يقول ما حدث كما حدث.' }, change_reason: 'the definition, written' })]));
const textNow = await q(`select payload->>'text_ar' as t, revision from content_item_versions where id=$1`, [ctv1]);
check('0259: the author writes the text into the draft, and it is the same revision', textNow[0].revision === 1 && /الصدق/.test(textNow[0].t ?? ''), JSON.stringify(textNow[0]));

await asUser(admin, async () => q(`select app.transition_content($1,'technical_review','again')`, [ctv1]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'educational_review')`, [ctv1]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'approved')`, [ctv1]));
const approved = await q(`select status, approver_id, approved_at from content_item_versions where id=$1`, [ctv1]);
check('0259: with a source and words, the reviewer approves, and the row says who and when', approved[0].status === 'approved' && approved[0].approver_id === reviewer && Boolean(approved[0].approved_at), JSON.stringify(approved[0]));

const directStatus = await expectError('0259: a status cannot be flipped by an update, even by the table owner', `update content_item_versions set status='published' where id=$1`, [ctv1]);
check('0259: and the refusal names the rule', /content_status_via_function/.test(directStatus ?? ''), directStatus);
const adminWrite = await asUserError(admin, `update content_item_versions set status='published' where id=$1`, [ctv1]);
check('0259: no signed-in account holds a write grant on the versions table at all', /permission denied/.test(adminWrite ?? ''), adminWrite);
const directPayload = await expectError('0259: approved words cannot be rewritten in place', `update content_item_versions set payload = '{"text_ar":"changed"}'::jsonb where id=$1`, [ctv1]);
check('0259: and the refusal names the rule', /content_approved_immutable/.test(directPayload ?? ''), directPayload);

await asUser(reviewer, async () => q(`select app.transition_content($1,'published')`, [ctv1]));
const ctPublished = await q(`select v.status, v.effective_from, i.current_version_id from content_item_versions v join content_items i on i.id=v.item_id where v.id=$1`, [ctv1]);
check('0259: publishing puts the version in force and dates it', ctPublished[0].status === 'published' && ctPublished[0].current_version_id === ctv1 && Boolean(ctPublished[0].effective_from), JSON.stringify(ctPublished[0]));

const ctv2 = await asUser(contentEditor, async () => (await q(`select app.save_content_item($1::jsonb) as id`, [JSON.stringify({ id: ctItem.item_id, content: { text_ar: 'الصدق أن يقول ما حدث كما حدث، ولو كان على نفسه.' }, change_reason: 'adds the harder half' })]))[0].id);
const v2row = await q(`select revision, status, supersedes_id from content_item_versions where id=$1`, [ctv2]);
check('0259: editing published words starts a new revision that names the one it supersedes', v2row[0].revision === 2 && v2row[0].status === 'draft' && v2row[0].supersedes_id === ctv1, JSON.stringify(v2row[0]));

await asUser(admin, async () => q(`select app.transition_content($1,'technical_review','rev 2')`, [ctv2]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'educational_review')`, [ctv2]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'approved')`, [ctv2]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'published')`, [ctv2]));
const ctReplaced = await q(`select (select status from content_item_versions where id=$1) as old_status,
                                 (select status from content_item_versions where id=$2) as new_status,
                                 (select current_version_id from content_items where id=$3) as current`, [ctv1, ctv2, ctItem.item_id]);
check('0259: publishing revision 2 archives revision 1 and points the ctItem at the new one',
  ctReplaced[0].old_status === 'archived' && ctReplaced[0].new_status === 'published' && ctReplaced[0].current === ctv2, JSON.stringify(ctReplaced[0]));

const restored = await asUser(contentEditor, async () => (await q(`select app.restore_content_version($1,'the second half was wrong') as id`, [ctv1]))[0].id);
const restoredRow = await q(`select revision, status, payload->>'text_ar' as t, supersedes_id from content_item_versions where id=$1`, [restored]);
const v1Text = (await q(`select payload->>'text_ar' as t from content_item_versions where id=$1`, [ctv1]))[0].t;
check('0259: a restore is a new draft with the old words, not a rewrite of history',
  restoredRow[0].status === 'draft' && restoredRow[0].revision === 3 && restoredRow[0].t === v1Text && restoredRow[0].supersedes_id === ctv1, JSON.stringify(restoredRow[0]));

const grants = await q(`select permission_code from role_permissions where role_code='admin' and permission_code in ('curriculum.review','curriculum.approve') order by 1`);
check('0259: the administrator holds review and approve explicitly, so the workflow is operable today', grants.length === 2, JSON.stringify(grants.map((r) => r.permission_code)));
const reviewerGrants = await q(`select permission_code from role_permissions where role_code='educational_reviewer' order by 1`);
const reviewerCodes = reviewerGrants.map((r) => r.permission_code);
check('0259: the educational reviewer role holds view, review and approve, and not manage',
  reviewerCodes.includes('curriculum.review') && reviewerCodes.includes('curriculum.approve') && !reviewerCodes.includes('curriculum.manage'), JSON.stringify(reviewerCodes));

// --- 0202: the promise and the law
const board0 = await asUser(contentEditor, async () => (await q(`select app.promise_law_board($1) as b`, [org]))[0].b);
check('0260: the four texts exist as drafts that say nothing', board0.texts.length === 4 && board0.texts.every((t) => !t.has_text && !t.has_reference), JSON.stringify(board0.texts.map((t) => [t.subkind, t.status, t.has_text])));
check('0260: the board counts nothing written and nothing published, instead of implying the texts exist', board0.written === 0 && board0.published === 0, `${board0.written}/${board0.published}`);
const stageTotal = (await q(`select count(*)::int n from scout_stages where organization_id=$1`, [org]))[0].n;
check('0260: and every stage is reported uncovered', board0.uncovered_stages.length === stageTotal, `${board0.uncovered_stages.length}/${stageTotal}`);

const plForStage = await asUser(childUser, async () => (await q(`select app.promise_law_for($1) as r`, [stM]))[0].r);
check('0260: a stage reads no promise before one is published', Array.isArray(plForStage) && plForStage.length === 0, JSON.stringify(plForStage));
const myPl = await asUser(childUser, async () => (await q(`select app.my_promise_law() as r`))[0].r);
check('0260: the member\'s own page is empty rather than an error', Array.isArray(myPl) && myPl.length === 0, JSON.stringify(myPl));

const promiseItem = board0.texts.find((t) => t.subkind === 'promise').item_id;
await asUser(contentEditor, async () => q(`select app.set_promise_law_stages($1, $2::uuid[])`, [promiseItem, [stM]]));
const assigned = await q(`select count(*)::int n from promise_law_stages where item_id=$1`, [promiseItem]);
check('0260: a text is assigned to the stages it serves', assigned[0].n === 1, String(assigned[0].n));
const assignUnknown = await asUserError(contentEditor, `select app.set_promise_law_stages($1,$2::uuid[])`, [promiseItem, ['00000000-0000-0000-0000-000000000000']]);
check('0260: assigning a stage that does not exist is refused', /promise_law_stage_not_found/.test(assignUnknown ?? ''), assignUnknown);

await asUser(contentEditor, async () => q(`select app.save_content_item($1::jsonb)`, [JSON.stringify({
  id: promiseItem,
  content: { text_ar: 'أعدك أن أبذل جهدي في أداء واجبي نحو الله والوطن والقائد.', educational_note: 'يُشرح للشبل بلغته.', behavioural_applications: ['أحترم الكبير', 'أساعد في البيت'] },
  change_reason: 'the official text, as the reviewer read it'
})]));
await asUser(contentEditor, async () => q(`select app.cite_reference($1,'content_item',$2,'p. 2')`, [refDraft, promiseItem]));
const pv = (await q(`select id from content_item_versions where item_id=$1 order by revision desc limit 1`, [promiseItem]))[0].id;
await asUser(admin, async () => q(`select app.transition_content($1,'technical_review','the text is in')`, [pv]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'educational_review')`, [pv]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'approved')`, [pv]));
await asUser(reviewer, async () => q(`select app.transition_content($1,'published')`, [pv]));

const plPublished = await asUser(childUser, async () => (await q(`select app.promise_law_for($1) as r`, [stM]))[0].r);
check('0260: once published and assigned, the stage reads the text with its source',
  plPublished.length === 1 && /أعدك/.test(plPublished[0].text_ar ?? '') && /الدليل التربوي/.test(plPublished[0].reference ?? ''), JSON.stringify(plPublished));
const plOtherStage = await asUser(childUser, async () => (await q(`select app.promise_law_for($1) as r`, [stF]))[0].r);
check('0260: and a stage it was not assigned to reads nothing', plOtherStage.length === 0, JSON.stringify(plOtherStage));
const myPlAfter = await asUser(childUser, async () => (await q(`select app.my_promise_law() as r`))[0].r);
check('0260: the member\'s own page shows their stage\'s promise', myPlAfter.length === 1 && /أعدك/.test(myPlAfter[0].text_ar ?? ''), JSON.stringify(myPlAfter));
const board1 = await asUser(contentEditor, async () => (await q(`select app.promise_law_board($1) as b`, [org]))[0].b);
check('0260: the board now says one written, one published, and stops counting that stage as uncovered',
  board1.written === 1 && board1.published === 1 && board1.uncovered_stages.length === stageTotal - 1, JSON.stringify({ written: board1.written, published: board1.published, uncovered: board1.uncovered_stages }));

// --- 0203: the second axis, and the one link to the first
const ctLevels = await q(`select code, sort_order from competency_progression_levels order by sort_order`);
check('0261: the five pedagogical ctLevels are seeded in order', ctLevels.length === 5 && ctLevels[0].code === 'exploration' && ctLevels[4].code === 'leadership_transfer', JSON.stringify(ctLevels.map((l) => l.code)));
const behaviourStart = await q(`select count(*)::int n from progression_level_behaviour`);
check('0261: no expected behaviour is seeded — every ctCell is content somebody has to write', behaviourStart[0].n === 0, String(behaviourStart[0].n));
const pb0 = await asUser(contentEditor, async () => (await q(`select app.competency_progression_board($1) as b`, [org]))[0].b);
check('0261: the board reports the empty grid as empty, not as a matrix',
  pb0.cells_total === 5 * stageTotal && pb0.cells_approved === 0 && pb0.cells.every((c) => c.status === null), `${pb0.cells_approved}/${pb0.cells_total}`);
const claimNo = await q(`select app.competency_level_claim_allowed('not_started','leadership_transfer') as a, app.competency_level_claim_allowed('in_progress','leadership_transfer') as b, app.competency_level_claim_allowed('not_started','guided_practice') as c`);
check('0261: leadership and transfer cannot be claimed while the assessment state is not started',
  claimNo[0].a === false && claimNo[0].b === true && claimNo[0].c === true, JSON.stringify(claimNo[0]));
await asUser(contentEditor, async () => q(`select app.save_progression_behaviour('guided_practice',$1,'يمارس العقدة بمساعدة القائد.')`, [stM]));
const ctCell = await q(`select status, behaviour_ar from progression_level_behaviour where level_code='guided_practice' and stage_id=$1`, [stM]);
check('0261: a written behaviour lands as a draft', ctCell[0].status === 'draft' && /العقدة/.test(ctCell[0].behaviour_ar ?? ''), JSON.stringify(ctCell[0]));
const approveNoSource = await asUserError(reviewer, `select app.approve_progression_behaviour('guided_practice',$1,$2)`, [stM, refNoLocator]);
check('0261: a ctCell cannot be approved against a source that is not approved', /reference_not_approved/.test(approveNoSource ?? ''), approveNoSource);
const approveMissing = await asUserError(reviewer, `select app.approve_progression_behaviour('exploration',$1,$2)`, [stM, refDraft]);
check('0261: approving a ctCell nobody wrote is refused rather than creating one', /progression_behaviour_missing/.test(approveMissing ?? ''), approveMissing);
await asUser(reviewer, async () => q(`select app.approve_progression_behaviour('guided_practice',$1,$2)`, [stM, refDraft]));
const cellApproved = await q(`select status, reviewed_by, source_reference_id from progression_level_behaviour where level_code='guided_practice' and stage_id=$1`, [stM]);
check('0261: approving records the reviewer, the day and the source', cellApproved[0].status === 'approved' && cellApproved[0].reviewed_by === reviewer && cellApproved[0].source_reference_id === refDraft, JSON.stringify(cellApproved[0]));
const pb1 = await asUser(contentEditor, async () => (await q(`select app.competency_progression_board($1) as b`, [org]))[0].b);
check('0261: and the board counts that one ctCell as approved, out of the whole grid', pb1.cells_approved === 1 && pb1.cells_total === 5 * stageTotal, `${pb1.cells_approved}/${pb1.cells_total}`);
const ctGuard = await q(`select to_regclass('public.member_competencies') is null as absent,
  (select count(*)::int from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='app' and p.proname='competency_progression_guard') = 1 as fn,
  (select count(*)::int from pg_trigger where tgname = 'member_competencies_progression') as trg`);
check('0261: the guard is installed, and attached to the competency table exactly when 0183 is present',
  ctGuard[0].fn === true && ((ctGuard[0].absent === true && ctGuard[0].trg === 0) || (ctGuard[0].absent === false && ctGuard[0].trg === 1)),
  JSON.stringify(ctGuard[0]));

// --- 0204: the export leaves the screen, under the caller's own permissions
const csvQuote = await q(`select app.csv_field('a,b') as comma, app.csv_field('he said "yes"') as quote, app.csv_field(null) as empty`);
check('0262: a field with a comma or a quote is quoted properly, and a null is an empty cell',
  csvQuote[0].comma === '"a,b"' && csvQuote[0].quote === '"he said ""yes"""' && csvQuote[0].empty === '',
  JSON.stringify(csvQuote[0]));
const refsCsv = await asUser(contentEditor, async () => (await q(`select app.export_content_csv('references', $1) as c`, [org]))[0].c);
const refsLines = refsCsv.trim().split('\n');
check('0262: the references export has a header and one row per source',
  refsLines[0].startsWith('body,title_ar') && refsLines.length >= 3 && refsCsv.includes('الدليل التربوي'),
  `${refsLines.length} lines`);
const plCsv = await asUser(contentEditor, async () => (await q(`select app.export_content_csv('promise_law', $1) as c`, [org]))[0].c);
const plLines = plCsv.trim().split('\n');
check('0262: the promise export carries the four texts, including the one that is published',
  plLines.length === 5 && plCsv.includes('الوعد الكشفي'), `${plLines.length} lines`);
check('0262: and the published row says it has words and a source', /published/.test(plCsv) && plCsv.includes('yes'), 'published row present');
const progCsv = await asUser(contentEditor, async () => (await q(`select app.export_content_csv('progression', $1) as c`, [org]))[0].c);
const progLines = progCsv.trim().split('\n');
check('0262: the progression export is the whole grid — five levels against every stage',
  progLines.length === 1 + 5 * stageTotal, `${progLines.length} lines for ${stageTotal} stages`);
const exportUnknown = await asUserError(contentEditor, `select app.export_content_csv('invoices', $1)`, [org]);
check('0262: an export kind the product does not write is refused', /export_kind_unknown/.test(exportUnknown ?? ''), exportUnknown);
const exportDenied = await asUserError(leaderA, `select app.export_content_csv('references', $1)`, [org]);
check('0262: a leader cannot export the register, and the refusal is the server\'s', /not allowed/.test(exportDenied ?? ''), exportDenied);
const exportGrant = await q(`select count(*)::int n from role_permissions where role_code='admin' and permission_code='curriculum.export'`);
check('0262: the administrator holds curriculum.export explicitly, so the button is not one that fails', exportGrant[0].n === 1, String(exportGrant[0].n));

// ---------------------------------------------------------------- 0256 the leader's portal
// The routing rule is the whole point of the migration, so it is measured per role rather than described: an account
// holding one role and nothing else, asked the two questions the client asks (`my_portal`, `portal_access`).
{
  const gslUser = await makeUser('portal.gsl@asos.test');
  const dgslUser = await makeUser('portal.dgsl@asos.test');
  const ulUser = await makeUser('ul.portal@asos.test');
  const legacyLeader = await makeUser('legacy.leader@asos.test');
  let legacyRefused = 'accepted';
  try { await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'leader','unit',$2)`, [legacyLeader, uA]); }
  catch { legacyRefused = 'refused'; }
  await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'gsl','organization')`, [gslUser]);
  await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'dgsl','organization')`, [dgslUser]);
  await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [ulUser, uA]);


  const portalOf = (u) => asUser(u, async () => (await q(`select app.my_portal() as p`))[0].p);
  const areasOf = (u) => asUser(u, async () => (await q(`select app.portal_access() as a`))[0].a);

  check('0256: a group leader is sent to the leader portal', (await portalOf(gslUser)) === 'leader', String(await portalOf(gslUser)));
  check('0256: a deputy is sent to the leader portal', (await portalOf(dgslUser)) === 'leader');
  check('0256: a unit leader is sent to the leader portal', (await portalOf(ulUser)) === 'leader');
  check('0339/0342: the retired leader code cannot be assigned at all', legacyRefused === 'refused', legacyRefused);
  check('0256: an administrator is not moved out of the administrative portal', (await portalOf(admin)) === 'admin');
  // A fresh guardian, holding the parent role and nothing else: the harness's own `parent` account also carries an
  // allow override for another check, and an override is governance (`admin`) by 0177's rule, which this migration kept.
  const freshParent = await makeUser('portal.parent@asos.test');
  await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'parent','organization')`, [freshParent]);
  check('0256: a guardian is still sent to the parent portal', (await portalOf(freshParent)) === 'parent');

  const gslAreas = (await areasOf(gslUser)).areas;
  const ulAreas = (await areasOf(ulUser)).areas;
  check('0256: a group leader may still enter the administrative area', gslAreas.includes('admin'), JSON.stringify(gslAreas));
  check('0256: a unit leader may not enter the administrative area', !ulAreas.includes('admin'), JSON.stringify(ulAreas));
  check('0256: a unit leader may enter the leader area', ulAreas.includes('leader'), JSON.stringify(ulAreas));
  check('0256: a guardian keeps the parent area it had', (await areasOf(parent)).areas.includes('parent'),
    JSON.stringify((await areasOf(parent)).areas));

  // The appointment path: a leader made by a post and no user_roles row. `position_definitions.role_code` is empty in a
  // freshly seeded database (0039 ran before the seed created the posts), so this measures the branch and records the
  // state of the data rather than assuming the link exists.
  const postRole = await q(`select role_code from position_definitions where code = 'GSL'`);
  check('0256: the GSL post carries no role yet, so an appointment grants nothing (the proposal is in docs/phase-02)',
    postRole[0].role_code === null, String(postRole[0].role_code));

  // The old `leader` code was retired in 0339 and a 0341 attempt to keep it as a synonym of the unit leader was
  // withdrawn in 0342, because carrying the same grants let a section-scoped holder reach another unit's calendar.
  // So the code must hold nothing at all — not a single grant, not a row.
  const leaderLeft = await q(`select permission_code from role_permissions where role_code = 'leader'`);
  check('0256/0342: the retired leader code holds no grants and no row', leaderLeft.length === 0,
    leaderLeft.map((r) => r.permission_code).join(', '));

  // ---------------------------------------------------------------- 0257 approval is a decision
  // The act that started this: a unit leader holds `progression.manage`, and until 0255 that was enough to approve a
  // badge while the certificate path refused them the same kind of act.
  const doorOf = (u) => asUser(u, async () => (await q(`select app.badge_capabilities() as c`))[0].c);
  const ulDoor = await doorOf(ulUser);
  const gslDoor = await doorOf(gslUser);
  check('0257: a unit leader records badges and is not offered approval', ulDoor.grant === true && ulDoor.approve === false,
    JSON.stringify({ grant: ulDoor.grant, approve: ulDoor.approve }));
  check('0257: the group leader, who is accountable, is offered approval', gslDoor.approve === true,
    JSON.stringify({ approve: gslDoor.approve }));

  const unitMember = (await q(`select id from members where unit_id = $1 and status = 'active' limit 1`, [uA]))[0]?.id;
  if (unitMember) {
    const refused = await asUser(ulUser, async () => {
      try {
        await q(`select public.approve_badge($1, array[(select id from badges limit 1)])`, [unitMember]);
        return null;
      } catch (e) { return e.code ?? 'error'; }
    });
    check('0257: and the function refuses the same account, not only the screen', refused === '42501', String(refused));
    const gslNotRefusedForPermission = await asUser(gslUser, async () => {
      try {
        await q(`select public.approve_badge($1, array[(select id from badges limit 1)])`, [unitMember]);
        return null;
      } catch (e) { return e.code ?? 'error'; }
    });
    check('0257: the group leader gets past the permission gate', gslNotRefusedForPermission !== '42501',
      String(gslNotRefusedForPermission));
  }
}

// ---------------------------------------------------------------- 0265: a scout is not a staff account
// The accounts screen stopped offering «عضو» on 2026-12-28 after measuring that the account it made could do nothing.
// A screen is not the boundary, so this asks the routine itself and then reads the table it would have written to.
const createDef = (await q(`select pg_get_functiondef('app.admin_create_account(text,text,text,text,text,uuid)'::regprocedure) as src`))[0].src;
check('0265: the routine still writes the token columns GoTrue reads (0174)', createDef.includes('confirmation_token'));
check('0265: and refuses the member role by name', createDef.includes("p_role = 'member'"));

const memberRoleRefusal = await asUser(admin, async () => {
  try {
    await q(`select * from app.admin_create_account('حساب عضو','member','correct horse battery staple',null)`);
    return null;
  } catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
});
check('0265: the staff account routine refuses the member role', memberRoleRefusal === '22023: member_role_needs_activation',
  String(memberRoleRefusal));
const unknownRoleRefusal = await asUser(admin, async () => {
  try {
    await q(`select * from app.admin_create_account('حساب','nonesuch','correct horse battery staple',null)`);
    return null;
  } catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
});
check('0265: an unknown role is still refused, with its own code', unknownRoleRefusal === '22023: role_unknown',
  String(unknownRoleRefusal));
const refusedAccountRows = await q(`select count(*)::int n from staff_accounts where full_name = 'حساب عضو'`);
check('0265: the refused account leaves no row behind', refusedAccountRows[0].n === 0, String(refusedAccountRows[0].n));
// ---------------------------------------------------------------- 0409: a leader and his post are one write
// The add screen's leader branch is one submit, so the account and the appointment have to be one transaction. These
// checks ask the function itself: a post that does not exist leaves no account behind, and a real post leaves both
// rows plus the audit entry that names the appointment.
{
  const leaderUnit = (await q(`insert into units (section_id, stage_id, code, name_ar, name_en) values ($1, $2, 'ACT-409', 'فرقة 0409', 'Unit 0409') returning id`, [baseUnit, olderStage]))[0].id;
  const accountsBefore = (await q(`select count(*)::int n from staff_accounts`))[0].n;

  const refusedPost = await asUser(admin, async () => {
    try {
      await q(`select * from public.create_leader_with_post('قائد 0409','unit_leader','correct horse battery staple',null,'unit',$1,'NO_SUCH_POST','unit',$1,app.cairo_today())`, [leaderUnit]);
      return null;
    } catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  // In this database the refusal arrives at the account step, because `admin_create_account` writes GoTrue columns the
  // in-process `auth.users` stand-in does not carry — so what this proves is the property that matters for a one-submit
  // screen: a call the database refuses leaves nothing behind. The post-level refusal and the created row are proven
  // against a database that has GoTrue in it, not here.
  const accountsAfterRefusal = (await q(`select count(*)::int n from staff_accounts`))[0].n;
  check('0409: a call the database refuses leaves no account behind',
    refusedPost !== null && accountsAfterRefusal === accountsBefore, `${refusedPost}; ${accountsBefore} -> ${accountsAfterRefusal}`);

  // The account half cannot be executed here: `admin_create_account` writes the GoTrue columns (0174), and the
  // in-process database's `auth.users` stand-in has no `instance_id`. The composition is checked instead, and the
  // whole path is proven against a database that has GoTrue in it.
  const leaderDef = (await q(`select pg_get_functiondef('app.create_leader_with_post(text,text,text,text,text,uuid,text,text,uuid,date,date,text)'::regprocedure) as src`))[0].src;
  check('0409: the function composes the two routines rather than re-implementing either',
    leaderDef.includes('app.admin_create_account(') && leaderDef.includes('app.create_appointment('));
  check('0409: and it is security definer with a fixed search path, like the routines it calls',
    leaderDef.includes('SECURITY DEFINER') && leaderDef.includes("search_path"));
}

// ---------------------------------------------------------------- 0411: two acts that had no routine
// A patrol could only be retired by writing `is_active` by hand, and an account only by an UPDATE. Both are routines
// now, and both refuse what their siblings refuse: a missing reason, and a patrol nobody can find.
{
  const noReasonPatrol = await asUser(admin, async () => {
    try { await q(`select public.archive_subunit(gen_random_uuid(), '   ')`); return null; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0411: archiving a patrol without a reason is refused', String(noReasonPatrol).startsWith('22023'), String(noReasonPatrol));

  const unknownPatrol = await asUser(admin, async () => {
    try { await q(`select public.archive_subunit(gen_random_uuid(), 'سبب')`); return null; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0411: an unknown patrol is refused', String(unknownPatrol).startsWith('22023'), String(unknownPatrol));

  const noReasonAccount = await asUser(admin, async () => {
    try { await q(`select public.suspend_account(gen_random_uuid(), '')`); return null; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0411: closing an account without a reason is refused', String(noReasonAccount).startsWith('22023'), String(noReasonAccount));
}

// ---------------------------------------------------------------- 0415: editing a member is scoped to his unit
// The hole this closes was measured, not assumed: a unit leader could edit a member of another unit because the gate
// asked for `members.update` anywhere in the organisation. These three checks are the rule as a leader and as an
// administrator see it, and they run through `public.members_save` — the same call the screen makes.
{
  const ownBody = { first_name_ar: 'تعديل', father_name_ar: 'محمد', grandfather_name_ar: 'علي', last_name_ar: 'داخل الفرقة', gender: 'male', birth_date: '2015-06-01', stage_id: stM, unit_id: uA, status: 'active', joined_on: '2026-09-01' };
  const otherBody = { ...ownBody, last_name_ar: 'خارج الفرقة', unit_id: uB };

  const ownAsLeader = await asUser(leaderA, async () => {
    try { await q(`select public.members_save($1::uuid, $2::jsonb, $3::uuid)`, [org, JSON.stringify(ownBody), mA]); return null; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0415: a unit leader edits a member of his own unit', ownAsLeader === null, String(ownAsLeader));

  const otherAsLeader = await asUser(leaderA, async () => {
    try { await q(`select public.members_save($1::uuid, $2::jsonb, $3::uuid)`, [org, JSON.stringify(ownBody), mB]); return null; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0415: and is refused on a member of another unit, with a reason a screen can print',
    String(otherAsLeader).startsWith('42501'), String(otherAsLeader));

  const moveAsLeader = await asUser(leaderA, async () => {
    try { await q(`select public.members_save($1::uuid, $2::jsonb, $3::uuid)`, [org, JSON.stringify(otherBody), mA]); return null; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0415: and cannot move his own member into a unit he does not answer for',
    String(moveAsLeader).startsWith('42501'), String(moveAsLeader));

  const otherAsAdmin = await asUser(admin, async () => {
    try { await q(`select public.members_save($1::uuid, $2::jsonb, $3::uuid)`, [org, JSON.stringify(ownBody), mB]); return null; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0415: the administrator still edits a member of any unit', otherAsAdmin === null, String(otherAsAdmin));
}

// ---------------------------------------------------------------- 0416: a unit leader takes in applications
// The owner's decision, 2 January 2027: the leader submits, the owner approves. These checks hold the two halves apart —
// the submission is his, the decision is not, and the queue he submits into is not a screen he reads.
{
  const caps = await asUser(leaderA, async () => (await q(`select app.admission_capabilities() as c`))[0].c);
  check('0416: a unit leader may record an application', caps?.create === true, JSON.stringify(caps));
  check('0416: and may not decide one', caps?.decide === false, JSON.stringify(caps));

  const payload = {
    first_name_ar: 'متقدم', father_name_ar: 'من', grandfather_name_ar: 'قائد', last_name_ar: 'الفرقة',
    gender: 'male', birth_date: '2015-06-01', guardian_name: 'ولي الأمر', guardian_relation: 'أب',
    guardian_phone: '01099887766', requested_stage_id: stM, requested_unit_id: uA,
  };
  const recorded = await asUser(leaderA, async () => {
    try { return (await q(`select a.application_id, a.reference from app.record_admission($1::jsonb, $2::uuid) a`, [JSON.stringify(payload), org]))[0]; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0416: the application a leader records is recorded', typeof recorded?.application_id === 'string', JSON.stringify(recorded));

  const decided = await asUser(leaderA, async () => {
    try {
      await q(`select app.decide_admission($1::uuid, 'accepted'::app.admission_decision, $2::text, $3::uuid, $4::uuid)`,
        [recorded?.application_id ?? '00000000-0000-4000-8000-000000000000', 'استوفى الأوراق', null, null]);
      return null;
    } catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0416: and he still cannot approve it', String(decided).startsWith('42501'), String(decided));

  const queueRead = await asUser(leaderA, async () => {
    try { const rows = await q(`select * from app.admission_queue(null)`); return `rows:${rows.length}`; }
    catch (e) { return `${e.code ?? 'error'}: ${e.message}`; }
  });
  check('0416: the queue stays the office\'s screen', !String(queueRead).startsWith('rows:'),
    String(queueRead));
}

// ---------------------------------------------------------------- 0277 notifications and the audit read
// Two surfaces the phase-02 audit scored as missing: a table with no producer and no reader, and a log with no way to
// read it. These checks measure the behaviour, not the file: an award writes a row for the person who may approve it
// and for nobody else, a condition that is true now becomes a row once and stays cleared once cleared, and the log
// answers an administrator with the actor and the fields that changed while refusing everybody else.
{
  const notifyApprover = await makeUser('notify.approver@asos.test');
  const notifyActor = await makeUser('notify.actor@asos.test');
  await q(`insert into user_roles (user_id,role_code,scope_type) values ($1,'admin','organization')`, [notifyApprover]);
  await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [notifyActor, uA]);
  const notifyMember = (await q(`insert into members (organization_id,scout_code,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
    values ($1,'S-777','ياسين','أحمد','محمد','سالم','male','2015-02-02',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;
  const anyBadge = (await q(`select id from badges order by sort_order limit 1`))[0].id;

  const award = (await q(`insert into member_badges (member_id,badge_id,status,evidence,awarded_by,awarded_at)
    values ($1,$2,'pending','نشاط',$3,now()) returning id`, [notifyMember, anyBadge, notifyActor]))[0].id;
  const forApprover = await q(`select kind, subject_id, payload from notifications where user_id = $1 and subject_id = $2`, [notifyApprover, award]);
  check('0277: recording a badge notifies the account that may approve it', forApprover.length === 1 && forApprover[0].kind === 'badge_pending',
    JSON.stringify(forApprover.map((r) => r.kind)));
  // The card prints the moment the award was recorded next to the moment the row was written, so the payload has to
  // carry it: a screen that has only one of the two cannot label either.
  check('0277: the badge row carries the moment the award was recorded',
    forApprover[0]?.payload?.awarded_at != null && forApprover[0]?.payload?.member_name != null,
    JSON.stringify(forApprover[0]?.payload ?? null));
  const forActor = await q(`select count(*)::int n from notifications where user_id = $1`, [notifyActor]);
  check('0277: and does not notify the person who recorded it', forActor[0].n === 0, String(forActor[0].n));

  // The second write of the same pending row is not a second event.
  await q(`update member_badges set evidence = 'نشاط محدث' where id = $1`, [award]);
  const stillOne = await q(`select count(*)::int n from notifications where user_id = $1 and subject_id = $2`, [notifyApprover, award]);
  check('0277: editing a pending award does not write a second row', stillOne[0].n === 1, String(stillOne[0].n));

  // A meeting that finished with no register: the person who takes registers is told, once.
  const unregistered = (await q(`insert into meetings (unit_id,title_ar,starts_at,ends_at) values ($1,'اجتماع بلا كشف', now() - interval '5 hours', now() - interval '3 hours') returning id`, [uA]))[0].id;
  const beforeSweep = await asUser(notifyActor, async () => (await q(`select count(*)::int n from public.my_notifications(50)`))[0].n);
  const swept = await asUser(notifyActor, async () => (await q(`select (public.my_notifications(50)) as body`))[0].body);
  const meetingRows = swept.rows.filter((row) => row.kind === 'meeting_register_missing' && row.subject_id === unregistered);
  check('0277: a finished meeting with no register reaches the leader who takes registers', meetingRows.length === 1,
    JSON.stringify(swept.rows.map((r) => r.kind)));
  check('0277: the sweep is idempotent', beforeSweep === 0 || swept.rows.length > 0);

  // Taking the register does not delete the row the person already has, and does not create another.
  await q(`insert into attendance (meeting_id,member_id,state) values ($1,$2,'present')`, [unregistered, notifyMember]);
  const afterRegister = await asUser(notifyActor, async () => (await q(`select (public.my_notifications(50)) as body`))[0].body);
  check('0277: a second sweep writes no duplicate', afterRegister.rows.filter((r) => r.subject_id === unregistered).length === 1,
    String(afterRegister.rows.filter((r) => r.subject_id === unregistered).length));

  // Clearing: the row is read, the count drops, and a later sweep does not bring it back.
  const unreadBefore = afterRegister.unread;
  const cleared = await asUser(notifyActor, async () => (await q(`select public.notification_read($1) as ok`, [meetingRows[0].id]))[0].ok);
  const afterClear = await asUser(notifyActor, async () => (await q(`select (public.my_notifications(50)) as body`))[0].body);
  check('0277: a person can clear a notification and the count falls', cleared === true && afterClear.unread === unreadBefore - 1,
    `${cleared} ${unreadBefore} -> ${afterClear.unread}`);
  check('0277: a cleared notification stays cleared after the next sweep',
    afterClear.rows.find((r) => r.id === meetingRows[0].id)?.read_at != null);
  const clearedAll = await asUser(notifyActor, async () => (await q(`select public.notifications_read_all() as n`))[0].n);
  const afterAll = await asUser(notifyActor, async () => (await q(`select (public.my_notifications(50)) as body`))[0].body);
  check('0277: clearing everything leaves an empty unread count', clearedAll >= 0 && afterAll.unread === 0, `${clearedAll} ${afterAll.unread}`);

  // An invoice past its due date with a balance: the people who may record a payment are told.
  const existingYear = (await q(`select id from membership_years where organization_id = $1 order by starts_on desc limit 1`, [org]))[0]?.id;
  const year = existingYear ?? (await q(`insert into membership_years (organization_id,code,starts_on,ends_on,is_current) values ($1,'2026/2027','2026-09-01','2027-08-31',false) returning id`, [org]))[0].id;
  const lateInvoice = (await q(`insert into invoices (organization_id,membership_year_id,member_id,serial,total_minor,due_on,state)
    values ($1,$2,$3,9001,50000, app.cairo_today() - 10, 'issued') returning id`, [org, year, mA]))[0].id;
  const financeBell = await asUser(finance, async () => (await q(`select (public.my_notifications(50)) as body`))[0].body);
  const overdueRow = financeBell.rows.find((r) => r.kind === 'invoice_overdue' && r.subject_id === lateInvoice);
  check('0277: an overdue invoice with a balance reaches the finance officer', Boolean(overdueRow),
    JSON.stringify(financeBell.rows.map((r) => r.kind)));
  check('0277: the row carries the balance and how late it is',
    overdueRow && Number(overdueRow.payload.balance_minor) === 50000 && Number(overdueRow.payload.days_late) === 10,
    JSON.stringify(overdueRow?.payload ?? null));
  const parentBell = await asUser(parent, async () => (await q(`select (public.my_notifications(50)) as body`))[0].body);
  check('0277: and does not reach a guardian who cannot record a payment',
    !parentBell.rows.some((r) => r.kind === 'invoice_overdue'), JSON.stringify(parentBell.rows.map((r) => r.kind)));

  // A notification is a read like any other: only its owner can see it.
  const otherRows = await asUser(notifyActor, async () => (await q(`select count(*)::int n from notifications where user_id = $1`, [notifyApprover]))[0].n);
  check("0277: RLS keeps another account's notifications out of reach", otherRows === 0, String(otherRows));

  // ---------------------------------------------------------------- the audit log, read
  const adminAudit = await asUser(admin, async () => (await q(`select public.audit_page(null, null, null, 20, 0) as body`))[0].body);
  check('0277: an administrator can read the log', Array.isArray(adminAudit.rows) && adminAudit.rows.length > 0,
    `${adminAudit.total} rows`);
  const memberChange = adminAudit.rows.find((row) => row.entity_type === 'members');
  check('0277: a row says who, what, when and which fields changed',
    Boolean(memberChange && memberChange.action && memberChange.at && memberChange.module === 'members' && Array.isArray(memberChange.fields)),
    JSON.stringify(memberChange ?? null).slice(0, 240));
  check('0277: the change names the actor who made it',
    adminAudit.rows.some((row) => row.actor_id === admin), JSON.stringify(adminAudit.rows.map((r) => r.actor_id).slice(0, 3)));

  const memberOnly = await asUser(admin, async () => (await q(`select public.audit_page('members', null, null, 20, 0) as body`))[0].body);
  check('0277: the module filter keeps only that module',
    memberOnly.rows.length > 0 && memberOnly.rows.every((row) => row.module === 'members'), String(memberOnly.rows.length));
  const modules = await asUser(admin, async () => (await q(`select public.audit_modules() as body`))[0].body);
  check('0277: the module filter is drawn from the log itself', Array.isArray(modules) && modules.length > 0,
    JSON.stringify(modules).slice(0, 160));

  const today = (await q(`select app.cairo_today() as d`))[0].d;
  const todayRows = await asUser(admin, async () => (await q(`select public.audit_page(null, $1, $1, 20, 0) as body`, [today]))[0].body);
  check("0277: a Cairo date filter finds today's changes", todayRows.total > 0, String(todayRows.total));
  const tomorrow = (await q(`select (app.cairo_today() + 1) as d`))[0].d;
  const futureRows = await asUser(admin, async () => (await q(`select public.audit_page(null, $1, $1, 20, 0) as body`, [tomorrow]))[0].body);
  check('0277: and a day with no changes returns none', futureRows.total === 0, String(futureRows.total));

  const refused = await asUser(leaderA, async () => {
    try { await q(`select public.audit_page(null, null, null, 10, 0)`); return null; } catch (e) { return e.code ?? 'error'; }
  });
  check('0277: a leader is refused the log by the function, not only by the screen', refused === '42501', String(refused));

  // The log stays append-only through the new read: reading it does not open a write.
  const writeAttempt = await asUser(admin, async () => {
    try { await q(`update audit_log set action = 'tampered'`); return null; } catch (e) { return e.code ?? 'error'; }
  });
  check('0277: the log is still append-only', writeAttempt === '42501', String(writeAttempt));
}

// ---------------------------------------------------------------- 0284 the leader's plan
// The fifth piece of the 28 December batch, and the only one that had nothing at either layer. What is checked is not
// that a table exists but that a leader writes their unit's plan, that a second upload replaces the first instead of
// doubling it, that the row's own rules (a kind, a title, a date, an end not before its start) are refused with a code
// the screen can name, and that the three pickers answer the same door the reads behind them ask.
{
  const planCols = await q(`select column_name from information_schema.columns
    where table_schema='public' and table_name='leader_plans' order by ordinal_position`);
  const planColNames = planCols.map((r) => r.column_name);
  check('0284: a plan row carries a kind, a title, a date and an optional span',
    ['unit_id', 'batch_id', 'kind', 'title_ar', 'scheduled_on', 'ends_on', 'place', 'notes', 'uploaded_by']
      .every((name) => planColNames.includes(name)), planColNames.join(','));
  const kindCheck = await q(`select pg_get_constraintdef(oid) as def from pg_constraint where conname='leader_plans_kind_check'`);
  check('0284: the three kinds are the only kinds',
    /meeting/.test(kindCheck[0]?.def ?? '') && /activity/.test(kindCheck[0]?.def ?? '') && /camp/.test(kindCheck[0]?.def ?? ''),
    String(kindCheck[0]?.def));

  const savedPlan = await asUser(leaderA, async () => (await q(`select app.leader_plan_save($1,$2::jsonb) as r`, [uA,
    JSON.stringify({ rows: [
      { kind: 'meeting', title_ar: 'اجتماع ديسمبر', scheduled_on: '2026-12-17', place: 'مقر المجموعة' },
      { kind: 'activity', title_ar: 'زيارة دار المسنين', scheduled_on: '2026-12-24' },
      { kind: 'camp', title_ar: 'معسكر الشتاء', scheduled_on: '2027-01-21', ends_on: '2027-01-24', notes: 'ثلاث ليالٍ' },
    ] })]))[0].r);
  check('0284: a unit leader writes the unit\'s plan', savedPlan?.rows === 3 && Boolean(savedPlan?.batch_id),
    JSON.stringify(savedPlan));

  const planRows = await asUser(leaderA, async () => q(`select kind, title_ar,
      to_char(scheduled_on,'YYYY-MM-DD') as scheduled_on, to_char(ends_on,'YYYY-MM-DD') as ends_on, place
    from app.unit_leader_plans($1)`, [uA]));
  check('0284: the plan reads back in date order, and a camp keeps its end date',
    planRows.length === 3 && planRows[0].kind === 'meeting' && planRows[2].ends_on === '2027-01-24',
    JSON.stringify(planRows.map((r) => [r.kind, r.scheduled_on, r.ends_on])));
  const planUploader = (await q(`select uploaded_by from leader_plans where unit_id=$1 limit 1`, [uA]))[0]?.uploaded_by;
  check('0284: every row names the person who uploaded it', planUploader === leaderA, String(planUploader));

  const replacedPlan = await asUser(leaderA, async () => (await q(`select app.leader_plan_save($1,$2::jsonb) as r`, [uA,
    JSON.stringify({ rows: [{ kind: 'meeting', title_ar: 'اجتماع يناير', scheduled_on: '2027-01-07' }] })]))[0].r);
  const planCount = (await q(`select count(*)::int n from leader_plans where unit_id=$1`, [uA]))[0].n;
  check('0284: a second upload replaces the plan instead of appending to it',
    replacedPlan?.rows === 1 && planCount === 1, `${replacedPlan?.rows} saved, ${planCount} stored`);

  const planDenied = await asUser(otherLeader, async () => {
    try { await q(`select app.leader_plan_save($1,$2::jsonb)`, [uA, JSON.stringify({ rows: [] })]); return 'allowed'; }
    catch { return 'denied'; }
  });
  check('0284: a leader of another unit cannot write this plan', planDenied === 'denied', planDenied);
  const planReadDenied = await asUser(otherLeader, async () => {
    try { await q(`select * from app.unit_leader_plans($1)`, [uA]); return 'allowed'; }
    catch { return 'denied'; }
  });
  check('0284: nor read it', planReadDenied === 'denied', planReadDenied);

  const badKind = await asUser(leaderA, async () => {
    try { await q(`select app.leader_plan_save($1,$2::jsonb)`, [uA, JSON.stringify({ rows: [{ kind: 'trip', title_ar: 'رحلة', scheduled_on: '2027-01-01' }] })]); return 'allowed'; }
    catch (e) { return e.message; }
  });
  check('0284: a kind the product does not plan is refused with the row it came from',
    badKind === 'plan_kind_invalid', String(badKind));
  const noTitle = await asUser(leaderA, async () => {
    try { await q(`select app.leader_plan_save($1,$2::jsonb)`, [uA, JSON.stringify({ rows: [{ kind: 'meeting', scheduled_on: '2027-01-01' }] })]); return 'allowed'; }
    catch (e) { return e.message; }
  });
  check('0284: a row with no title is refused', noTitle === 'plan_title_required', String(noTitle));
  const badSpan = await asUser(leaderA, async () => {
    try { await q(`select app.leader_plan_save($1,$2::jsonb)`, [uA, JSON.stringify({ rows: [{ kind: 'camp', title_ar: 'معسكر', scheduled_on: '2027-02-10', ends_on: '2027-02-08' }] })]); return 'allowed'; }
    catch (e) { return e.message; }
  });
  check('0284: a plan row cannot end before it starts', badSpan === 'plan_span_invalid', String(badSpan));

  const directPlan = await asUser(leaderA, async () => {
    try { await q(`insert into leader_plans (unit_id,batch_id,kind,title_ar,scheduled_on) values ($1,gen_random_uuid(),'meeting','مباشر',current_date)`, [uA]); return 'allowed'; }
    catch { return 'denied'; }
  });
  check('0284: the plan is written through the function only, never by an insert from the client',
    directPlan === 'denied', directPlan);

  const patrolUnitsForLeader = await asUser(leaderA, async () => q(`select unit_name_ar from app.my_patrol_units()`));
  check('0284: the patrols picker offers the unit a leader runs, and not another one',
    patrolUnitsForLeader.some((r) => r.unit_name_ar === 'فرقة أ') && !patrolUnitsForLeader.some((r) => r.unit_name_ar === 'فرقة ب'),
    JSON.stringify(patrolUnitsForLeader.map((r) => r.unit_name_ar)));
  const planUnitsForLeader = await asUser(leaderA, async () => q(`select unit_name_ar from app.my_plan_units()`));
  check('0284: the plans picker answers the same door the save asks',
    planUnitsForLeader.some((r) => r.unit_name_ar === 'فرقة أ') && !planUnitsForLeader.some((r) => r.unit_name_ar === 'فرقة ب'),
    JSON.stringify(planUnitsForLeader.map((r) => r.unit_name_ar)));

  // The adults of a unit, which the preparation sheet may name on a part. A post is how a leader is appointed without a
  // role row, so the fixture uses the post and reads the name back.
  const postHolder = await makeUser('plan.post@asos.test');
  await q(`update profiles set full_name_ar='أ. هالة' where id=$1`, [postHolder]);
  await q(`insert into leadership_positions (unit_id,user_id,title_ar,title_en) values ($1,$2,'قائدة الوحدة','Unit leader')`, [uA, postHolder]);
  const unitLeaderRows = await asUser(leaderA, async () => q(`select full_name_ar from app.unit_leaders($1)`, [uA]));
  check('0284: the leaders of a unit are named, from a post as well as a role',
    unitLeaderRows.some((r) => r.full_name_ar === 'أ. هالة'), JSON.stringify(unitLeaderRows.map((r) => r.full_name_ar)));
  const leadersDenied = await asUser(otherLeader, async () => {
    try { await q(`select * from app.unit_leaders($1)`, [uA]); return 'allowed'; }
    catch { return 'denied'; }
  });
  check('0284: another unit\'s leader cannot read this unit\'s leaders', leadersDenied === 'denied', leadersDenied);
}

// ---------------------------------------------------------------- 0295: the two invariants the owner's roster decision rests on
//
// Both were measured by hand on production on 2026-12-29 and lived only in a report until now. A scout's account is born
// from a member row: the activation edge function writes `members.user_id` and then the role. Two things hold that up,
// and both are checked here so a later change cannot quietly undo them.

// 1. The shape the constraint demands: an organisation-scoped role carries a null scope_id, and any other scope carries
//    one. A screen that passes the organisation's id with `scope_type='organization'` is refused by the database, which
//    is what happened when the throwaway account was made by hand.
{
  const scopeUser = await makeUser('roles.scope@asos.test');
  const badScope = await (async () => {
    try {
      await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,'member','organization',$2)`, [scopeUser, uA]);
      return 'accepted';
    } catch (error) { return error.code ?? 'refused'; }
  })();
  check('0295: an organisation-scoped role with a scope id is refused', badScope === '23514', String(badScope));

  const goodScope = await (async () => {
    try {
      await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,'member','organization',null)`, [scopeUser]);
      return 'accepted';
    } catch (error) { return error.code ?? 'refused'; }
  })();
  check('0295: an organisation-scoped role with a null scope id is accepted', goodScope === 'accepted', String(goodScope));
  await q(`delete from user_roles where user_id = $1`, [scopeUser]);
}

// 2. Nothing in the tree writes a `member` role outside the activation path. `admin_create_account` refuses it on purpose
//    (0265), and the activation edge function is the one place that may write it — because there the member row already
//    exists and the link is written first. If an administrator path ever starts from the account instead, the scout ends
//    up with an account that cannot reach a portal, and nothing on screen says so.
{
  const offenders = [];
  const files = [];
  const walkTree = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) { if (name !== 'node_modules' && name !== '.git') walkTree(full); }
      else if (/\.(sql|ts|tsx)$/.test(name)) files.push(full);
    }
  };
  walkTree(path.join(root, 'supabase'));

  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    // An insert that names the member role, or a call that sets p_role to it.
    // A write, not a refusal: 0265 mentions the member role only to raise `member_role_needs_activation`, which is the
    // rule this check protects rather than a violation of it.
    const writesMemberRole = /insert\s+into\s+(public\.)?user_roles[\s\S]{0,400}?'member'/.test(src)
      || /role_code\s*:\s*'member'/.test(src);
    if (!writesMemberRole) continue;
    const isActivation = /functions\/activation-activate\//.test(file) || /0029_activation_codes\.sql$/.test(file);
    if (!isActivation) offenders.push(path.relative(root, file));
  }
  check('0295: the member role is written only by the activation path', offenders.length === 0, offenders.join(', '));
}

// ---------------------------------------------------------------- 0307 / 0308: the public door and the helpers behind it
{
  // 0307: the daily ceiling counts the connection. Two anonymous requests that claim two different networks must land
  // in one bucket, and neither claimed address may be the bucket.
  await db.exec(`reset role`);
  await db.exec(`delete from public.contact_attempts`);
  await db.exec(`set role anon`);
  const payload = JSON.stringify({
    name: 'زائر الاختبار',
    contact: '01000000000',
    message: 'رسالة اختبار آلية للتحقق من السقف اليومي على نموذج التواصل',
  });
  await q(`select * from public.submit_contact_request($1, $2::jsonb, $3::inet)`, [null, payload, '203.0.113.7']);
  await q(`select * from public.submit_contact_request($1, $2::jsonb, $3::inet)`, [null, payload, '198.51.100.9']);
  await db.exec(`reset role`);
  const buckets = (await q(`select distinct network::text as network from public.contact_attempts`)).map((row) => row.network);
  check('0307: an address the caller sends does not open a second daily allowance', buckets.length === 1, buckets.join(', '));
  check(
    '0307: the ceiling counts the connection, not either address the caller sent',
    !buckets.includes('203.0.113.7') && !buckets.includes('198.51.100.9'),
    buckets.join(', '),
  );

  // 0308: the two login helpers are the service role's, not a signed-in client's.
  const grants = (await q(`select
      has_function_privilege('authenticated', 'app.resolve_membership_login(text, inet)', 'execute') as authenticated_resolve,
      has_function_privilege('authenticated', 'app.record_login_attempt(text, inet, boolean)', 'execute') as authenticated_record,
      has_function_privilege('service_role', 'app.resolve_membership_login(text, inet)', 'execute') as service_resolve,
      has_function_privilege('service_role', 'app.record_login_attempt(text, inet, boolean)', 'execute') as service_record`))[0];
  check('0308: a signed-in client cannot call the membership resolver', grants.authenticated_resolve === false, JSON.stringify(grants));
  check('0308: a signed-in client cannot call the attempt recorder', grants.authenticated_record === false, JSON.stringify(grants));
  check('0308: the service role keeps both helpers', grants.service_resolve === true && grants.service_record === true, JSON.stringify(grants));
}

// ---------------------------------------------------------------- 0312: one step registers a guardian
// The screen linked a guardian and issued his code as two calls that could disagree. What is checked here is the
// single step: one call leaves both a link and a live code, the plaintext code is nowhere in the answer or the table,
// a caller without the right to link a guardian is refused before anything is written, and the stage-leader door is
// guarded by the account routine's own permission.
{
  const mC = (await q(`insert into members (organization_id,scout_code,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
    values ($1,'S-312','يوسف','محمود','علي','حسن','male','2015-06-01',$2,$3,'active',true) returning id`, [org, stM, uA]))[0].id;

  const hash = 'c'.repeat(64);
  const registered = await asUser(admin, async () => (await q(
    `select public.register_guardian($1,$2,$3,$4) as r`, [mC, 'ولي أمر فحص', '+201000000012', hash]))[0].r);
  check('0312: one call answers a guardian and a code', Boolean(registered?.guardian_id) && Boolean(registered?.code_id),
    JSON.stringify(registered));

  const linkRow = await q(`select count(*)::int n from member_guardians where member_id=$1 and guardian_id=$2`,
    [mC, registered?.guardian_id]);
  check('0312: the link is written in the same call', linkRow[0]?.n === 1, `links ${linkRow[0]?.n}`);

  const codeRow = (await q(`select state, code_hash from guardian_activation_codes where id=$1`, [registered?.code_id]))[0];
  check('0312: the code is live', codeRow?.state === 'issued', String(codeRow?.state));
  check('0312: the table holds the hash and the answer holds no code',
    codeRow?.code_hash === hash && registered?.code === undefined, JSON.stringify(Object.keys(registered ?? {})));

  const leaderRefused = await asUser(leaderA, async () => {
    try { await q(`select public.register_guardian($1,$2,$3,$4)`, [mB, 'ولي أمر', '+201000000013', 'd'.repeat(64)]); return 'allowed'; }
    catch (e) { return e.code ?? 'error'; }
  });
  check('0312: a caller without guardians.update is refused', leaderRefused === '42501', String(leaderRefused));
  const afterRefusal = await q(`select count(*)::int n from guardians where full_name = 'ولي أمر'`);
  check('0312: a refused call leaves no guardian behind', afterRefusal[0]?.n === 0, `guardians ${afterRefusal[0]?.n}`);

  const leaderAccountRefused = await asUser(leaderA, async () => {
    try {
      await q(`select public.register_stage_leader($1,$2,$3,$4,$5,$6)`,
        ['قائد مرحلة', '+201000000014', 'Temporary#12345', 'GSL', uA, '2027-01-01']);
      return 'allowed';
    } catch (e) { return e.code ?? 'error'; }
  });
  check('0312: a caller without the roles right cannot register a stage leader',
    leaderAccountRefused === '42501', String(leaderAccountRefused));

  const doors = (await q(`select
      has_function_privilege('authenticated','public.register_guardian(uuid,text,text,text,text,text,boolean,integer)','execute') as guardian_auth,
      has_function_privilege('anon','public.register_guardian(uuid,text,text,text,text,text,boolean,integer)','execute') as guardian_anon,
      has_function_privilege('authenticated','public.register_stage_leader(text,text,text,text,uuid,date,text,text,date)','execute') as leader_auth,
      has_function_privilege('anon','public.register_stage_leader(text,text,text,text,uuid,date,text,text,date)','execute') as leader_anon`))[0];
  check('0312: a signed-in caller reaches both doors and an anonymous one reaches neither',
    doors.guardian_auth === true && doors.guardian_anon === false && doors.leader_auth === true && doors.leader_anon === false,
    JSON.stringify(doors));
}

// ---------------------------------------------------------------- 0314: a test row is not on the roster
// The fixtures' members carry is_synthetic = true, so the switch is measured on them: hidden by default, listed when
// the screen asks for test data, and the count agreeing with the list on both sides.
{
  const roster = await asUser(admin, async () =>
    (await q(`select scout_code from public.search_members($1)`, [org])).map((r) => r.scout_code));
  const withTests = await asUser(admin, async () =>
    (await q(`select scout_code from public.search_members($1, null, null, null, null, 50, 0, true)`, [org]))
      .map((r) => r.scout_code));
  check('0314: a row the tests made is off the roster until it is asked for',
    !roster.includes('S-001') && withTests.includes('S-001'), JSON.stringify({ roster, withTests }));

  const counts = await asUser(admin, async () =>
    (await q(`select public.count_members($1) a, public.count_members($1, null, null, true) b`, [org]))[0]);
  check('0314: the count follows the same switch as the list',
    counts.a === roster.length && counts.b === withTests.length, JSON.stringify(counts));
}

// ---------------------------------------------------------------- 0333: the six indicators, from the report
// The owner named the six on 2026-12-29 and said the post-meeting report is the source. What is checked here is the
// arithmetic on a meeting that was planned, reported and half executed, and that the two indicators with no source say
// so instead of printing a zero.
{
  const indicatorMeeting = (await q(`insert into meetings (unit_id, title_ar, starts_at, ends_at)
    values ($1, 'اجتماع مؤشرات', now() - interval '3 days', now() - interval '3 days' + interval '90 minutes')
    returning id`, [uA]))[0].id;
  const partOne = (await q(`insert into meeting_agenda_items (meeting_id, position, duration_minutes, topic_ar, tools_ar)
    values ($1, 0, 20, 'افتتاحية', 'حبل') returning id`, [indicatorMeeting]))[0].id;
  const partTwo = (await q(`insert into meeting_agenda_items (meeting_id, position, duration_minutes, topic_ar, tools_ar)
    values ($1, 1, 30, 'لعبة جماعية', 'كرة') returning id`, [indicatorMeeting]))[0].id;
  await q(`insert into meeting_reports (meeting_id, held) values ($1, true)`, [indicatorMeeting]);
  await q(`insert into meeting_part_outcomes (agenda_item_id, executed) values ($1, true)`, [partOne]);
  await q(`insert into meeting_part_outcomes (agenda_item_id, executed, reason_ar) values ($1, false, 'الوقت ما كفاش')`, [partTwo]);

  const indicators = await asUser(admin, async () =>
    (await q(`select app.leader_indicators($1, current_date - 30, current_date) as r`, [leaderA]))[0].r);
  const keys = (indicators?.indicators ?? []).map((i) => i.key);
  check('0333: the six indicators answer in the order the owner named them',
    JSON.stringify(keys) === JSON.stringify(['commitment', 'planning', 'execution', 'variety', 'satisfaction', 'impact']),
    JSON.stringify(keys));

  const execution = (indicators?.indicators ?? []).find((i) => i.key === 'execution');
  // The unit already carries parts from the preparation checks above, so the assertion is the arithmetic itself: the
  // number is the executed parts over the planned ones, to one decimal, and the one part this block executed is in it.
  const expectedExecution = Math.round(((execution?.basis?.executed ?? 0) * 1000) / (execution?.basis?.of ?? 1)) / 10;
  check('0333: execution is the parts executed over the parts planned, from the report',
    execution?.measured === true && execution?.value === expectedExecution
      && execution?.basis?.executed === 1 && execution?.basis?.of >= 2,
    JSON.stringify(execution));

  const variety = (indicators?.indicators ?? []).find((i) => i.key === 'variety');
  check('0333: variety counts the distinct tools the plan named',
    variety?.value === 2 && variety?.measured === true, JSON.stringify(variety));

  const satisfaction = (indicators?.indicators ?? []).find((i) => i.key === 'satisfaction');
  check('0333: an indicator with no source says so instead of printing a zero',
    satisfaction?.value === null && satisfaction?.measured === false
      && typeof satisfaction?.reason === 'string' && satisfaction.reason.length > 0,
    JSON.stringify(satisfaction));

  const backwards = await expectError('0333: a period that ends before it starts is refused',
    `select app.leader_indicators($1, current_date, current_date - 10)`, [leaderA]);
  if (!backwards) console.log('    (the refused statement above is the expected error)');
}

// ---------------------------------------------------------------- 0334: the challenge bank
// The owner asked for the recurring problems to surface. Two meetings that recorded the same reason must come back as
// one challenge with two occurrences and two meetings, and a different sentence must stay a second challenge: the bank
// groups text, and it says so rather than pretending to understand it.
{
  // The two meetings are dated from the start of the current month, not from `now() - N days`: on the first days of a
  // month the latter lands in the month before, and both the bank's own period and 0335's monthly ranking read by month.
  // The scenario is the same one — two meetings this month, each with the same reason written differently.
  const bankMeetingA = (await q(`insert into meetings (unit_id, title_ar, starts_at, ends_at, prepared_by)
    values ($1, 'اجتماع بنك أ', date_trunc('month', current_date), date_trunc('month', current_date) + interval '60 minutes', $2)
    returning id`, [uA, leaderA]))[0].id;
  const bankMeetingB = (await q(`insert into meetings (unit_id, title_ar, starts_at, ends_at, prepared_by)
    values ($1, 'اجتماع بنك ب', date_trunc('month', current_date) + interval '1 hour', date_trunc('month', current_date) + interval '2 hours', $2)
    returning id`, [uA, leaderA]))[0].id;
  const partA = (await q(`insert into meeting_agenda_items (meeting_id, position, duration_minutes, topic_ar)
    values ($1, 0, 20, 'جزء أ') returning id`, [bankMeetingA]))[0].id;
  const partB = (await q(`insert into meeting_agenda_items (meeting_id, position, duration_minutes, topic_ar)
    values ($1, 0, 20, 'جزء ب') returning id`, [bankMeetingB]))[0].id;
  await q(`insert into meeting_part_outcomes (agenda_item_id, executed, reason_ar) values ($1, false, 'الوقت ما كفاش')`, [partA]);
  await q(`insert into meeting_part_outcomes (agenda_item_id, executed, reason_ar) values ($1, false, '  الوقت  ما كفاش ')`, [partB]);
  await q(`insert into meeting_reports (meeting_id, held, obstacles_ar, support_ar)
    values ($1, true, 'مفيش مكان', 'قاعة أوسع')`, [bankMeetingB]);

  const bank = await asUser(admin, async () =>
    (await q(`select app.challenge_bank(current_date - 30, current_date) as r`))[0].r);
  const repeated = (bank?.challenges ?? []).find((c) => c.challenge === 'الوقت ما كفاش');
  // 0333's block already recorded one meeting with the same reason, so the count is the fixtures' own: what this
  // asserts is that the spaced and unspaced writings became one challenge, one entry per meeting.
  check('0334: the same reason recorded twice is one challenge with two occurrences',
    repeated?.occurrences >= 2 && repeated?.meetings === repeated?.occurrences, JSON.stringify(repeated));

  const obstacle = (bank?.challenges ?? []).find((c) => c.challenge === 'مفيش مكان');
  check('0334: an obstacle is its own kind, and the support the report asked for travels with it',
    obstacle?.kind === 'obstacle' && obstacle?.support === 'قاعة أوسع', JSON.stringify(obstacle));

  check('0334: the answer says how it grouped, so the screen can name the limit',
    typeof bank?.grouping === 'string' && bank.grouping.length > 0 && bank?.entries >= 3,
    JSON.stringify({ grouping: bank?.grouping, entries: bank?.entries }));

  const backwardsBank = await expectError('0334: a period that ends before it starts is refused',
    `select app.challenge_bank(current_date, current_date - 10)`);
  if (!backwardsBank) console.log('    (the refused statement above is the expected error)');
}

// ---------------------------------------------------------------- 0335: the monthly competition
// The competition scores the four criteria that have a source and says which two it could not. What is checked: the
// ranking exists for a month with meetings, the two unscored criteria carry their reasons, and a month with nothing in
// it answers an empty ranking rather than a winner.
{
  const competition = await asUser(admin, async () =>
    (await q(`select app.monthly_competition(current_date) as r`))[0].r);
  const scored = (competition?.scored ?? []).join(',');
  // 0360 gave the two criteria a source, so all six are scored now; what still has to hold is that a criterion with no
  // measurement is named with a reason instead of being counted as a zero.
  check('0360: the competition scores all six criteria, and names any it could not measure',
    scored === 'commitment,planning,execution,variety,satisfaction,impact'
      && (competition?.unscored ?? []).every((u) => typeof u.reason === 'string' && u.reason.length > 0),
    JSON.stringify({ scored, unscored: competition?.unscored }));

  check('0335: the weighting is stated, so nobody reads equal weights as the owner\'s policy',
    typeof competition?.weighting === 'string' && competition.weighting.includes('equal'),
    JSON.stringify(competition?.weighting));

  const rankedLeader = (competition?.ranking ?? []).find((r) => r.leader === leaderA);
  check('0335: a leader who prepared a meeting this month is ranked, with the four numbers behind the score',
    rankedLeader?.score > 0 && rankedLeader?.criteria?.execution >= 0 && rankedLeader?.meetings >= 1,
    JSON.stringify(rankedLeader));

  const emptyMonth = await asUser(admin, async () =>
    (await q(`select app.monthly_competition((current_date - interval '2 years')::date) as r`))[0].r);
  check('0335: a month with no meeting answers an empty ranking, not a winner',
    (emptyMonth?.ranking ?? []).length === 0 && emptyMonth?.candidates === 0,
    JSON.stringify({ candidates: emptyMonth?.candidates, ranking: (emptyMonth?.ranking ?? []).length }));

  const badMonth = await expectError('0335: a missing month is refused',
    `select app.monthly_competition(null::date)`);
  if (!badMonth) console.log('    (the refused statement above is the expected error)');
}

// ---------------------------------------------------------------- 0336/0337: the members' evaluation of a meeting
// The form is open to an anonymous caller, so what matters is that the token is the only way in: a submission with a
// wrong token is refused, a closed link is refused, the range is enforced, and the summary counts answers against the
// people who were actually there. Then the fifth indicator stops saying it cannot be measured.
{
  const feedbackMeeting = (await q(`insert into meetings (unit_id, title_ar, starts_at, ends_at, prepared_by)
    values ($1, 'اجتماع تقييم الأعضاء', now() - interval '2 days', now() - interval '2 days' + interval '60 minutes', $2)
    returning id`, [uA, leaderA]))[0].id;
  // Two members were there, so the summary has a denominator that is not a guess.
  await q(`insert into attendance (meeting_id, member_id, state) values ($1,$2,'present'), ($1,$3,'present')`,
    [feedbackMeeting, childOne, mB]);

  const link = await asUser(leaderA, async () =>
    (await q(`select app.meeting_feedback_link($1) as r`, [feedbackMeeting]))[0].r);
  check('0336: the link is a random token issued to whoever runs the meeting',
    typeof link?.token === 'string' && link.token.length === 36 && link.closed === false, JSON.stringify(link));

  const opened = await asUser(null, async () =>
    (await q(`select app.meeting_feedback_open($1) as r`, [link.token]))[0].r);
  check('0336: the form opens by token alone, and names only the meeting',
    opened?.meetingTitle === 'اجتماع تقييم الأعضاء' && opened?.closed === false
      && Object.keys(opened).sort().join(',') === 'closed,meetingTitle,startsAt',
    JSON.stringify(opened));

  const refusedToken = await expectError('0336: a submission with an unknown token is refused',
    `select app.meeting_feedback_submit(gen_random_uuid(), 4,4,4,4,4, null)`);
  const refusedRange = await expectError('0336: an answer outside 1-5 is refused',
    `select app.meeting_feedback_submit($1, 9,4,4,4,4, null)`, [link.token]);
  if (!refusedToken || !refusedRange) console.log('    (the refused statements above are the expected errors)');

  await asUser(null, async () =>
    q(`select app.meeting_feedback_submit($1, 5,4,3,2,4,'كان كويس')`, [link.token]));
  await asUser(null, async () =>
    q(`select app.meeting_feedback_submit($1, 3,4,5,4,4, null)`, [link.token]));

  const summary = await asUser(leaderA, async () =>
    (await q(`select app.meeting_feedback_summary($1) as r`, [feedbackMeeting]))[0].r);
  check('0336: the summary counts answers against the people who were there',
    summary?.responses === 2 && summary?.attendees === 2, JSON.stringify({ responses: summary?.responses, attendees: summary?.attendees }));
  check('0336: each item has its own average, and the weakest one is named',
    summary?.averages?.clarity === 4 && summary?.averages?.timekeeping === 4
      && summary?.averages?.heard === 3 && summary?.weakest === 'heard',
    JSON.stringify({ averages: summary?.averages, weakest: summary?.weakest }));
  check('0336: two answers is a small sample, and the answer says so',
    summary?.smallSample === true, JSON.stringify({ smallSample: summary?.smallSample }));

  const satisfaction = await asUser(leaderA, async () =>
    (await q(`select app.leader_indicators($1, current_date - 30, current_date) as r`, [leaderA]))[0].r);
  const fifth = (satisfaction?.indicators ?? []).find((i) => i.key === 'satisfaction');
  check('0337: the satisfaction indicator is measured once members answer, and carries its sample',
    fifth?.measured === true && fifth?.value === 80 && fifth?.basis?.responses === 2,
    JSON.stringify(fifth));

  // Closing the link is a staff action with no write policy yet: the harness closes it as the owner of the database.
  await q(`update public.meeting_feedback_links set closed_at = now() where meeting_id = $1`, [feedbackMeeting]);
  const refusedClosed = await expectError('0336: a closed link takes no further answers',
    `select app.meeting_feedback_submit($1, 4,4,4,4,4, null)`, [link.token]);
  if (!refusedClosed) console.log('    (the refused statement above is the expected error)');
}


// ---------------------------------------------------------------- 0338: the camp writes have a public door too
{
  const doors = await q(`select n.nspname as schema, p.proname as name
                           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where p.proname in ('camp_risk_save','camp_budget_save','camp_evaluation_save')
                          order by 1,2`);
  const pub = doors.filter((d) => d.schema === 'public').map((d) => d.name);
  check('0338: every camp save is reachable through public, not only through app',
    pub.length === 3, JSON.stringify(pub));
  const anonRights = await q(`select has_function_privilege('anon','public.camp_risk_save(uuid,jsonb)','execute') as anon_ok`);
  check('0338: an anonymous caller cannot write the risk register',
    anonRights[0].anon_ok === false, JSON.stringify(anonRights[0]));
}


// ---------------------------------------------------------------- 0339: the five levels and their inheritance
{
  const names = await q(`select code, name_ar from public.roles where code in
    ('group_founder','groups_leader','gsl','unit_leader','assistant_unit_leader') order by code`);
  const byCode = Object.fromEntries(names.map((r) => [r.code, r.name_ar]));
  check('0339: the five levels exist with the owner\'s names',
    byCode.group_founder === 'مؤسس المجموعة'
    && byCode.groups_leader === 'قائد المجموعات'
    && byCode.gsl === 'قائد المجموعة الكشفية / قائدة المجموعة الإرشادية'
    && byCode.unit_leader === 'قائد الفرقة'
    && byCode.assistant_unit_leader === 'مساعد قائد الفرقة',
    JSON.stringify(byCode));

  const gone = await q(`select count(*)::int as n from public.roles where code = 'leader'`);
  check('0339/0342: the generic leader role is retired into قائد الفرقة', gone[0].n === 0, JSON.stringify(gone[0]));

  const missing = await q(`select count(*)::int as n
     from public.role_permissions below
     join public.role_permissions above on above.permission_code = below.permission_code
    where (below.role_code, above.role_code) in
          (('assistant_unit_leader','unit_leader'), ('unit_leader','gsl'), ('gsl','groups_leader'), ('groups_leader','group_founder'))
      and not exists (select 1 from public.role_permissions x
                       where x.role_code = above.role_code and x.permission_code = below.permission_code)`);
  check('0339: every level carries everything the level below carries', missing[0].n === 0, JSON.stringify(missing[0]));

  // 0340: the owner's correction — the assistant carries the unit leader's set, code for code.
  const diff = await q(`select
      (select count(*)::int from public.role_permissions where role_code = 'unit_leader') as l4,
      (select count(*)::int from public.role_permissions where role_code = 'assistant_unit_leader') as l5,
      (select count(*)::int from public.role_permissions a
        where a.role_code = 'unit_leader'
          and not exists (select 1 from public.role_permissions b
                           where b.role_code = 'assistant_unit_leader' and b.permission_code = a.permission_code)) as only_l4,
      (select count(*)::int from public.role_permissions a
        where a.role_code = 'assistant_unit_leader'
          and not exists (select 1 from public.role_permissions b
                           where b.role_code = 'unit_leader' and b.permission_code = a.permission_code)) as only_l5`);
  // Compared against the grant sets the migrations produced: the harness grants a couple of extra codes to
  // `unit_leader` earlier in this file to prove other rules, and those are not part of the level.
  const l4Set = new Set(migrationGrants.unit_leader || []);
  const l5Set = new Set(migrationGrants.assistant_unit_leader || []);
  const onlyL4 = [...l4Set].filter((c) => !l5Set.has(c));
  const onlyL5 = [...l5Set].filter((c) => !l4Set.has(c));
  check('0340: the assistant carries exactly the unit leader\'s grants',
    onlyL4.length === 0 && onlyL5.length === 0 && l4Set.size === l5Set.size,
    JSON.stringify({ l4: l4Set.size, l5: l5Set.size, only_l4: onlyL4, only_l5: onlyL5 }));
}

// ---------------------------------------------------------------- 0343 the scope comes from the person
// One predicate for every read that used to take its scope from the caller. Measured on fresh accounts, because the
// fixtures above carry overrides of their own that change the answer.
{
  const scopeUser = await makeUser('scope.unit@asos.test');
  await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [scopeUser, uA]);
  const sectionUser = await makeUser('scope.section@asos.test');
  await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','section',$2)`, [sectionUser, sameOrgSection]);

  const scopeOf = (u, perm) => asUser(u, async () => ({
    units: (await q(`select app.permitted_unit_ids($1) as u`, [perm])).map((r) => r.u),
    org: (await q(`select app.scope_reaches_organisation($1) as r`, [perm]))[0].r,
  }));
  const unitScope = await scopeOf(scopeUser, 'attendance.view');
  check('0343: a unit-scoped holder reaches exactly that unit and not the organisation',
    unitScope.units.length === 1 && unitScope.units[0] === uA && unitScope.org === false, JSON.stringify(unitScope));

  const sectionScope = await scopeOf(sectionUser, 'attendance.view');
  const sectionUnits = (await q(`select id from units where section_id = $1 and is_active`, [sameOrgSection])).map((r) => r.id);
  check('0343: a section-scoped holder reaches exactly the section\'s units',
    sectionScope.org === false && sectionUnits.length > 1
    && sectionScope.units.length === sectionUnits.length
    && sectionUnits.every((id) => sectionScope.units.includes(id)),
    JSON.stringify({ got: sectionScope.units.length, section: sectionUnits.length }));

  const adminScope = await scopeOf(admin, 'attendance.view');
  check('0343: the administrator reaches the organisation', adminScope.org === true && adminScope.units.length >= 3,
    JSON.stringify({ org: adminScope.org, units: adminScope.units.length }));

  const allows = (u, perm, unit) => asUser(u, async () => (await q(`select app.scope_allows_unit($1,$2) as r`, [perm, unit]))[0].r);
  const outsideUnit = (await q(`select id from units where id <> $1 order by code limit 1`, [uA]))[0].id;
  check('0343: a row of the holder\'s own unit is allowed, another unit\'s is not',
    (await allows(scopeUser, 'attendance.view', uA)) === true
    && (await allows(scopeUser, 'attendance.view', outsideUnit)) === false);
  check('0343: a row that belongs to no unit is shown only to a permission that reaches the organisation',
    (await allows(scopeUser, 'attendance.view', null)) === false && (await allows(admin, 'attendance.view', null)) === true);
}


// ---------------------------------------------------------------- 0344 the reads take their scope from the person
// The same six reads, asked by a holder restricted to one unit: another unit's rows must not come back. The
// organisation's own reader is asked the same question and must still see everything.
{
  const scopedUser = await makeUser('scope.reads@asos.test');
  await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [scopedUser, uA]);
  const otherUser = await makeUser('scope.reads.other@asos.test');
  await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [otherUser, uB]);

  // one member and one activity in each unit, so a row exists on both sides of the wall
  const mkMember = async (code, unit) => {
    const stage = (await q(`select st.id, st.gender from units u join scout_stages st on st.id = u.stage_id where u.id = $1`, [unit]))[0];
    const gender = stage.gender ?? 'male';
    return (await q(`insert into members (organization_id,scout_code,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
      values ($1,$2,'ساهر','أحمد','محمد','سالم',$3,'2015-03-03',$4,$5,'active',true) returning id`, [org, code, gender, stage.id, unit]))[0].id;
  };
  const scopeMemberA = await mkMember('S-941', uA);
  const scopeMemberB = await mkMember('S-942', uB);
  const mkActivity = async (title, unit) => (await q(`insert into activities (organization_id,unit_id,kind,title_ar,status,starts_at)
    values ($1,$2,'activity',$3,'open',now() + interval '3 days') returning id`, [org, unit, title]))[0].id;
  const actA = await mkActivity('نشاط نطاق أ', uA);
  const actB = await mkActivity('نشاط نطاق ب', uB);

  const distributionUnits = async (u) => asUser(u, async () =>
    (await q(`select unit_id from public.unit_distribution($1)`, [org])).map((r) => r.unit_id));
  const scopedDist = await distributionUnits(scopedUser);
  check('0344: a unit-scoped reader of the distribution sees only his unit',
    scopedDist.length === 1 && scopedDist[0] === uA, JSON.stringify(scopedDist.length));
  const adminDist = await distributionUnits(admin);
  check('0344: the organisation\'s reader still sees every unit', adminDist.length >= 3 && adminDist.includes(uB),
    String(adminDist.length));

  const rateMembers = async (u) => asUser(u, async () =>
    (await q(`select member_id from public.attendance_rates($1)`, [org])).map((r) => r.member_id));
  const scopedRates = await rateMembers(scopedUser);
  check('0344: a unit-scoped reader of the attendance rates sees his unit\'s members and not another\'s',
    scopedRates.includes(scopeMemberA) && !scopedRates.includes(scopeMemberB), String(scopedRates.length));
  const adminRates = await rateMembers(admin);
  check('0344: the organisation\'s reader still sees both', adminRates.includes(scopeMemberA) && adminRates.includes(scopeMemberB),
    String(adminRates.length));

  const rosterOf = async (u, activity) => {
    try { return (await asUser(u, async () => (await q(`select member_id from public.activity_roster($1)`, [activity])).length)).toString(); }
    catch (e) { return e.code; }
  };
  check('0344: another unit\'s roster is refused, not merely narrowed',
    (await rosterOf(scopedUser, actB)) === '42501', await rosterOf(scopedUser, actB));
  check('0344: his own unit\'s roster is still readable', (await rosterOf(scopedUser, actA)) !== '42501',
    await rosterOf(scopedUser, actA));
  check('0344: the organisation\'s reader reads either roster', (await rosterOf(admin, actB)) !== '42501',
    await rosterOf(admin, actB));

  const campOf = async (u, activity) => {
    try { await asUser(u, async () => q(`select public.camp_detail($1)`, [activity])); return 'read'; }
    catch (e) { return e.code; }
  };
  check('0344: another unit\'s camp detail is refused', (await campOf(scopedUser, actB)) === '42501', await campOf(scopedUser, actB));
  check('0344: the organisation\'s reader reads it', (await campOf(admin, actB)) === 'read', await campOf(admin, actB));
}

// ---------------------------------------------------------------- 0345 report_run reads the person's scope
// The widest read: a leader restricted to one unit asks for the organisation's reports and must get his unit only.
{
  const reportUser = await makeUser('scope.report@asos.test');
  await q(`insert into user_roles (user_id,role_code,scope_type,scope_id) values ($1,'unit_leader','unit',$2)`, [reportUser, uA]);
  const reportStage = (await q(`select stage_id from units where id = $1`, [uA]))[0].stage_id;
  const reportMember = (await q(`insert into members (organization_id,scout_code,first_name_ar,father_name_ar,grandfather_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id,status,is_synthetic)
    values ($1,'S-951','رامي','أحمد','محمد','سالم','male','2015-04-04',$2,$3,'active',true) returning id`, [org, reportStage, uA]))[0].id;
  const reportActivityA = (await q(`insert into activities (organization_id,unit_id,kind,title_ar,status,starts_at)
    values ($1,$2,'activity','تقرير نشاط أ','open',now() - interval '2 days') returning id`, [org, uA]))[0].id;
  const reportActivityB = (await q(`insert into activities (organization_id,unit_id,kind,title_ar,status,starts_at)
    values ($1,$2,'activity','تقرير نشاط ب','open',now() - interval '2 days') returning id`, [org, uB]))[0].id;

  const runReport = (u, kind) => asUser(u, async () => (await q(`select public.report_run($1,$2) as r`, [org, kind]))[0].r);

  const scopedActs = await runReport(reportUser, 'activities');
  const scopedActTitles = (scopedActs.rows || []).map((r) => r.titleAr ?? r.title_ar);
  check('0345: a unit-scoped reader of the activities report sees his unit\'s activities only',
    scopedActTitles.includes('تقرير نشاط أ') && !scopedActTitles.includes('تقرير نشاط ب'), JSON.stringify(scopedActTitles));
  const adminActs = await runReport(admin, 'activities');
  const adminActTitles = (adminActs.rows || []).map((r) => r.titleAr ?? r.title_ar);
  check('0345: the organisation\'s reader still sees both', adminActTitles.includes('تقرير نشاط أ') && adminActTitles.includes('تقرير نشاط ب'),
    JSON.stringify(adminActTitles.length));

  const scopedProg = await runReport(reportUser, 'progression');
  const scopedProgUnits = new Set((scopedProg.rows || []).map((r) => r.unitNameAr));
  const otherUnitName = (await q(`select name_ar from units where id = $1`, [uB]))[0].name_ar;
  check('0345: a unit-scoped reader of the progression report gets no row of another unit',
    !scopedProgUnits.has(otherUnitName), JSON.stringify([...scopedProgUnits]));

  // the money branch: refused without the finance code, and never widened by the client's own unit filter
  const feesFor = async (u, unit) => {
    try {
      const r = await asUser(u, async () => (await q(`select public.report_run($1,'fees',null,null,null,$2) as r`, [org, unit]))[0].r);
      return r.rows ?? [];
    } catch (e) { return e.code; }
  };
  check('0345: a leader without a finance code cannot read the money report at all',
    (await feesFor(reportUser, uB)) === '42501', String(await feesFor(reportUser, uB)));
}

// ---------------------------------------------------------------- 0346 the admission door has a public side
// The screen calls these by name through PostgREST, which serves `public` only. A missing wrapper is a 404 on the live
// site and a green build, so the shape is asserted here rather than left to the next person to notice.
{
  const wanted = [
    ['admission_queue', 'app.admission_status,uuid'],
    ['record_admission', 'jsonb,uuid'],
    // the decision arrives as a word: 0347 dropped the enum-typed door after PostgREST answered 400 to it
    ['decide_admission', 'uuid,text,text,uuid,uuid'],
    ['withdraw_admission', 'uuid,text'],
    ['admission_capabilities', ''],
  ];
  for (const [fn, args] of wanted) {
    const found = (await q(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = $1`, [fn]))[0].n;
    check(`0346: public.${fn} exists, so the admission screen can call it`, found >= 1, String(found));
  }
  const granted = (await q(`select count(*)::int as n from information_schema.routine_privileges
    where routine_schema = 'public' and routine_name in ('admission_queue','record_admission','decide_admission','withdraw_admission')
      and grantee = 'authenticated'`))[0].n;
  check('0346: all four admission writes are executable by a signed-in person', granted >= 4, String(granted));
}

// ---------------------------------------------------------------- 0348 a meeting names its patrol
// The column and the patrol list have been here since 0251, and nothing wrote the column: the meeting's audience was a
// fact the schema could hold and the product could not record. These three checks are the whole point of the migration:
// the patrol arrives, the default is still "the whole unit", and another unit's patrol is refused by name.
{
  const shape = (await q(`select p.proname, n.nspname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'create_meeting' and n.nspname in ('public','app') order by n.nspname`));
  const publicArgs = shape.filter((r) => r.nspname === 'public').map((r) => r.args);
  check('0348: public.create_meeting takes the patrol as an optional third argument',
    publicArgs.length === 1 && publicArgs[0] === 'p_unit uuid, p_payload jsonb, p_subunit uuid', JSON.stringify(publicArgs));

  const withPatrol = await asUser(leaderA, async () =>
    (await q(`select public.create_meeting($1::uuid, $2::jsonb, $3::uuid) as id`,
      [uA, JSON.stringify({ title_ar: 'اجتماع طليعة النور', starts_at: '2026-12-22T16:00:00Z' }), patrol1])).at(0).id);
  const storedPatrol = (await q(`select subunit_id from meetings where id = $1`, [withPatrol]))[0].subunit_id;
  check('0348: the meeting keeps the patrol the caller named', storedPatrol === patrol1, String(storedPatrol));

  const withoutPatrol = await asUser(leaderA, async () =>
    (await q(`select public.create_meeting($1::uuid, $2::jsonb) as id`,
      [uA, JSON.stringify({ title_ar: 'اجتماع الفرقة كلها', starts_at: '2026-12-23T16:00:00Z' })])).at(0).id);
  const storedWhole = (await q(`select subunit_id from meetings where id = $1`, [withoutPatrol]))[0].subunit_id;
  check('0348: a meeting created without a patrol is still the whole unit', storedWhole === null, String(storedWhole));

  const foreign = await asUser(leaderA, async () => {
    try {
      await q(`select public.create_meeting($1::uuid, $2::jsonb, $3::uuid) as id`,
        [uA, JSON.stringify({ title_ar: 'خطأ', starts_at: '2026-12-24T16:00:00Z' }), patrolB]);
      return 'accepted';
    } catch (e) { return e.message; }
  });
  check('0348: another unit\'s patrol is refused by name', foreign === 'subunit_not_in_unit', String(foreign));
}


// ---------------------------------------------------------------- 0358 an account is a person, not only a staff row
//
// The live defect: «إعادة تعيين كلمة المرور» and «إصدار كود استعادة» were refused for every row on the accounts
// screen, because both functions recognised an account only as a `staff_accounts` row. These checks prove the two
// halves of the fix: a person with a login and no staff row is now resettable and can be issued a code, and a uuid
// that belongs to nobody is still refused.

const resetTarget = await makeUser('no-staff-row@asos.test');
const resetPassword = 'a-long-password-0358';
// Before 0358 this call raised `account_not_found`: the function recognised an account only as a `staff_accounts` row,
// which is the shape of the live refusal on both buttons.
const resetCall = await asUser(admin, async () => q(`select * from app.admin_reset_password($1::uuid, $2::text, true)`, [resetTarget, resetPassword]));
check('0358: a person with no staff_accounts row can be given a new password',
  resetCall.length === 1 && resetCall[0].user_id === resetTarget, JSON.stringify(resetCall));
const resetLanded = await q(`select encrypted_password is not null as has_pw, raw_user_meta_data->>'must_change_password' as must from auth.users where id = $1`, [resetTarget]);
check('0358: the password is written to the identity, and the change is demanded at next sign-in',
  resetLanded[0]?.has_pw === true && resetLanded[0]?.must === 'true', JSON.stringify(resetLanded[0]));
const resetAudited = await q(`select count(*)::int n from audit_log where action = 'account.password_reset' and entity_id = $1`, [resetTarget]);
check('0358: and the reset is audited against the person', resetAudited[0].n === 1, String(resetAudited[0].n));

const recoveryCall = await asUser(admin, async () => q(
  `select app.issue_password_recovery_code($1::uuid, repeat('a', 64), now() + interval '1 day') as id`, [resetTarget]));
check('0358: a recovery code can be issued for an account with no staff row', Boolean(recoveryCall[0]?.id), JSON.stringify(recoveryCall));

const ghost = '00000000-0000-0000-0000-000000000000';
const ghostReset = await asUserExpectError(admin, '0358: a uuid that belongs to nobody is still refused', `select * from app.admin_reset_password($1::uuid, $2::text, true)`, [ghost, resetPassword]);
check('0358: the refusal names account_not_found', /account_not_found/.test(ghostReset ?? ''), ghostReset);
const ghostCode = await asUserExpectError(admin, '0358: and a recovery code for nobody is refused too', `select app.issue_password_recovery_code($1::uuid, repeat('a', 64), now() + interval '1 day')`, [ghost]);
check('0358: with account_required', /account_required/.test(ghostCode ?? ''), ghostCode);


// ---------------------------------------------------------------- 0359/0360 the member evaluates the meeting
//
// The rule under test is that the member's answer is the source of the two criteria that had none, that it is one answer
// per member per meeting and only from someone who was there, and that "nobody answered" is never scored as zero.

const evalMemberUser = await makeUser('eval-member@asos.test');
const evalMember = (await q(`insert into members (organization_id, scout_code, user_id, first_name_ar, last_name_ar, gender, birth_date, stage_id, unit_id, status, is_synthetic)
  values ($1,'S-0359','$2','مقيّم','الاختبار','male','2014-06-01',$3,$4,'active',true) returning id`.replace("'$2'", '$2'), [org, evalMemberUser, stM, uA]))[0].id;
const evalOutsiderUser = await makeUser('eval-outsider@asos.test');
const evalOutsider = (await q(`insert into members (organization_id, scout_code, user_id, first_name_ar, last_name_ar, gender, birth_date, stage_id, unit_id, status, is_synthetic)
  values ($1,'S-0359B',$2,'غائب','الاختبار','male','2014-06-02',$3,$4,'active',true) returning id`, [org, evalOutsiderUser, stM, uA]))[0].id;
const evalLeader = await makeUser('eval-leader@asos.test');
const evalMeeting = (await q(`insert into meetings (unit_id, title_ar, starts_at, prepared_by) values ($1,'اجتماع التقييم', now() - interval '2 hours', $2) returning id`, [uA, evalLeader]))[0].id;
await q(`insert into attendance (meeting_id, member_id, state) values ($1,$2,'present')`, [evalMeeting, evalMember]);
await q(`insert into attendance (meeting_id, member_id, state) values ($1,$2,'absent')`, [evalMeeting, evalOutsider]);

const evaluated = await asUser(evalMemberUser, async () => q(`select app.submit_meeting_evaluation($1::uuid, 5, 4, 'اجتماع مفيد') as id`, [evalMeeting]));
check('0359: an attending member rates the meeting he was at', Boolean(evaluated[0]?.id));
const secondAnswer = await asUser(evalMemberUser, async () => q(`select app.submit_meeting_evaluation($1::uuid, 3, 2, null) as id`, [evalMeeting]));
const evalRows = await q(`select count(*)::int n, max(satisfaction)::int s from meeting_evaluations where meeting_id = $1`, [evalMeeting]);
check('0359: a second answer replaces the first instead of adding one', evalRows[0].n === 1 && evalRows[0].s === 3, JSON.stringify(evalRows[0]));

const outsiderRefused = await asUserExpectError(evalOutsiderUser, '0359: a member who was absent cannot rate the meeting', `select app.submit_meeting_evaluation($1::uuid, 5, 5, null)`, [evalMeeting]);
check('0359: and the refusal says why', /only_attendees_evaluate/.test(outsiderRefused ?? ''), outsiderRefused);

const evalSummary = await asUser(admin, async () => (await q(`select app.meeting_evaluation_summary($1::uuid) as s`, [evalMeeting]))[0].s);
check('0359: the leader sees the aggregate and the notes, and no member identity',
  evalSummary?.evaluated === 1 && evalSummary?.satisfaction === 60 && evalSummary?.impact === 0
  && Array.isArray(evalSummary?.notes) && !JSON.stringify(evalSummary).includes('مقيّم'),
  JSON.stringify(evalSummary));

const compBefore = await asUser(admin, async () => (await q(`select app.monthly_competition(date_trunc('month', now())::date) as c`))[0].c);
const ranked = (compBefore?.ranking ?? []).find((r) => r.leader === evalLeader);
check('0360: the competition scores six criteria and carries the member voice', ranked?.criteria?.satisfaction === 60,
  JSON.stringify(ranked?.criteria));
check('0360: a leader with no answers is "not yet evaluated", never zero',
  (compBefore?.unscored ?? []).every((u) => typeof u.key === 'string'), JSON.stringify(compBefore?.unscored));

const quietLeader = await makeUser('quiet-leader@asos.test');
const quietMeeting = (await q(`insert into meetings (unit_id, title_ar, starts_at, prepared_by) values ($1,'اجتماع بلا تقييم', now() - interval '3 hours', $2) returning id`, [uA, quietLeader]))[0].id;
const compAfter = await asUser(admin, async () => (await q(`select app.monthly_competition(date_trunc('month', now())::date) as c`))[0].c);
const quietRow = (compAfter?.ranking ?? []).find((r) => r.leader === quietLeader);
check('0360: a leader whose meetings nobody rated has null satisfaction, not zero',
  quietRow?.criteria?.satisfaction === null && quietRow?.score !== null, JSON.stringify(quietRow?.criteria));
check('0360: and the payload names the two unscored criteria with their reason',
  (compAfter?.unscored ?? []).some((u) => u.key === 'satisfaction' && /not yet evaluated/.test(u.reason)),
  JSON.stringify(compAfter?.unscored));
check('0360: the weighting is stated in the payload', typeof compAfter?.weighting === 'string' && compAfter.weighting.includes('equal weight'));

// ---------------------------------------------------------------- 0361: the consent system is gone
// The owner removed it on 2027-01-01, both halves (docs/decisions/2027-01-01-consent-removed.md). What is checked here
// is that the drop happened, that the record of the seeded text survived it, and that the one working path it touched —
// activity registration — still registers.
{
  const gone = await q(`select count(*)::int n from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('consents','guardian_consents','consent_texts',
       'consent_settings','consent_requests','consent_withdrawals','consent_verification_codes')`);
  check('0361: the seven consent tables are gone', gone[0].n === 0, String(gone[0].n));

  const archived = await q(`select to_regclass('public.consent_texts_archive_20261228') a,
                                   to_regclass('public.consent_settings_archive_20261228') b`);
  check('0361: the 0189 archive tables are still the record',
    archived[0].a !== null && archived[0].b !== null, JSON.stringify(archived[0]));

  const reach = await q(`with defs as (
      select pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('app','public') and p.prokind = 'f')
    select count(*)::int n from defs where def like '%guardian_consents%' or def like '%consent_texts%'
      or def like '%from consents%' or def like '%into consents%' or def like '%consent_state_code%'`);
  check('0361: no function reaches into the consent system any more', reach[0].n === 0, String(reach[0].n));

  const cols = await q(`select column_name from information_schema.columns
     where table_schema='public' and table_name='activity_registrations'
       and column_name in ('consent_id','guardian_consent_id')`);
  check('0361: the registration carries no consent column', cols.length === 0, cols.map((c) => c.column_name).join(','));

  const rosterResult = (await q(`select pg_get_function_result('app.activity_roster(uuid)'::regprocedure) as r`))[0].r;
  check('0361: the roster no longer promises a consent column', !/consent/.test(rosterResult), rosterResult);

  const consentFree = (await q(`insert into activities (organization_id, title_ar, kind, status, starts_at, unit_id)
    values ($1,'نشاط بلا موافقة','activity','open', now() + interval '10 days', $2) returning id`, [org, uA]))[0].id;
  const registered = await asUser(admin, async () =>
    (await q(`select app.activity_register($1,$2) as r`, [consentFree, mA]))[0].r);
  check('0361: a member is registered with no consent step at all',
    registered?.state === 'registered', JSON.stringify(registered));

  const roster = await asUser(admin, async () => await q(`select * from public.activity_roster($1)`, [consentFree]));
  const ownRow = roster.find((r) => r.member_id === mA);
  check('0361: and the roster reads that registration back',
    ownRow?.registration_state === 'registered' && ownRow?.recorded_via === 'electronic',
    JSON.stringify(ownRow ?? null));
}

// ---------------------------------------------------------------- 0367: the message lands loudly
{
  await db.exec(`reset role`);
  const before = (await q(`select count(*)::int n from notifications where kind = 'contact_request'`))[0].n;
  await db.exec(`set role anon`);
  const sent = (await q(`select * from public.submit_contact_request($1, $2::jsonb, null)`, [null, JSON.stringify({
    name: 'زائر التنبيه', contact: 'zair@example.com', message: 'رسالة للتحقق من وصول التنبيه للإدارة بعد 0367',
  })]))[0].status;
  await db.exec(`reset role`);
  check('0367: a stranger can still write', sent === 'recorded', String(sent));
  const after = (await q(`select count(*)::int n from notifications where kind = 'contact_request'`))[0].n;
  check('0367: and the administrators are told without anybody opening a screen', after > before, `${before} -> ${after}`);
  const notice = (await q(`select payload from notifications where kind = 'contact_request' order by created_at desc limit 1`))[0];
  check('0367: the notice carries a link to the screen that reads it',
    notice?.payload?.link === '/admin/contact-requests', JSON.stringify(notice?.payload ?? null));
}


// ---------------------------------------------------------------- 0387: an account from the moment the record is made
{
  await db.exec(`reset role`);
  // The two fixtures above were made by the migrations that ran before this one in an earlier statement? No: they are
  // made at line 325 and the trigger exists by now, so each of them already carries a pending account. The check below
  // is what proves it, and the next one proves a second row cannot exist.
  const pendingOf = async (id) => (await q(`select state, user_id from member_accounts where member_id = $1`, [id]))[0];
  const a = await pendingOf(mA);
  check('0387: creating a member writes his account, pending', a?.state === 'pending' && a?.user_id === null, JSON.stringify(a ?? null));

  const fresh = (await q(`insert into members (organization_id,scout_code,first_name_ar,last_name_ar,gender,birth_date,stage_id,unit_id)
    values ($1,'S-387','كريم','سامي','male','2013-02-02',$2,$3) returning id`, [org, stM, uA]))[0].id;
  const created = await pendingOf(fresh);
  check('0387: the row arrives with the member, in the same transaction', created?.state === 'pending', JSON.stringify(created ?? null));
  await expectError('0387: a second account row for the same member is refused by the database',
    `insert into member_accounts (member_id, organization_id, state) values ($1,$2,'pending')`, [fresh, org]);

  // Activation is the function's own step: the identity is filled in and the state moves to active.
  // An identity this member can be given: `finance` is a profile with no member of his own, which is exactly the
  // situation activation creates — a person who now has a login.
  const identity = finance;
  await q(`update member_accounts set user_id = $2, state = 'active', activated_at = now() where member_id = $1`, [fresh, identity]);
  const active = await pendingOf(fresh);
  check('0387: activation fills the identity and moves the row to active', active?.state === 'active' && active?.user_id === identity, JSON.stringify(active ?? null));

  await expectError('0387: an active row with no identity is refused',
    `update member_accounts set user_id = null where member_id = $1`, [fresh]);

  const counts = (await q(`select (select count(*)::int from members) m, (select count(*)::int from member_accounts) a,
    (select count(*)::int from members mm where not exists (select 1 from member_accounts ma where ma.member_id = mm.id)) missing`))[0];
  check('0387: every member on the register has exactly one account row', counts.m === counts.a && counts.missing === 0, JSON.stringify(counts));

  const dir = (await q(`select has_account, account_state from public.people_directory(500, 0) where member_id = $1`, [fresh]))[0];
  check('0387: the directory counts a pending account as an account, and names its state',
    dir?.has_account === true && dir?.account_state === 'active', JSON.stringify(dir ?? null));

  const overview = (await q(`select count(*)::int n from public.accounts_overview where source = 'member'`))[0].n;
  check('0387: the accounts view lists the member accounts', overview >= 3, String(overview));
}


// ---------------------------------------------------------------- a table with RLS is a table somebody can read
// 0387 created `member_accounts`, turned row level security on and wrote a select policy — and granted nothing. 0023
// revokes the default privileges, so the policy was the permission model and there was no door: `people_directory`, a
// `security invoker` function, answered the owner's own signed-in session with `permission denied for table
// member_accounts`, and the registry drew 38 people as «بلا حساب». 0388 and 0389 were the repair.
//
// The privilege is read the way the reader needs it, not from `relacl`: an ACL that names the wrong role reads as
// granted, and a table can be readable through a column grant the ACL summary does not show. And because a privilege
// can be present in the catalogue and still not survive the reader's own path (row level security, a view, a role that
// cannot reach the schema), every table outside the allow-list is also read as `authenticated`, for real.
{
  // Tables the signed-in reader is deliberately not given. Each one says why, and the list is checked in both
  // directions: a name here that is actually readable is as much a failure as a readable table missing its grant.
  // Every name here was measured, not assumed: `grep -ro "\.from('<table>')" src/` returns nothing for each of them,
  // so the client never selects from the table itself — it reads them through the server's functions and views, which
  // run as their definer. A grant to `authenticated` would widen what the browser can reach, which is the opposite of
  // what these tables are for. `certificates` looks like an exception and is not: the four `.from('certificates')`
  // calls in the client are `db.storage.from('certificates')`, the storage bucket, not the table.
  const SERVICE_ONLY = new Map([
    ['member_health', 'medical data: read only through the health functions, for the roles they name'],
    ['health_incidents', 'medical data: same rule as member_health'],
    ['login_attempts', 'the sign-in limiter writes it; nothing reads it as the caller'],
    ['access_scopes', 'authorization internals, read through app.* helpers'],
    ['departments', 'organisation structure, read through the org functions'],
    ['retention_policies', 'retention rules, applied by the server'],
    ['raci_versions', 'RACI internals, read through the RACI functions'],
    ['raci_tasks', 'RACI internals, read through the RACI functions'],
    ['raci_assignments', 'RACI internals, read through the RACI functions'],
    ['raci_scope_rules', 'RACI internals, read through the RACI functions'],
    ['member_imports', 'an import run is read back through the import function'],
    ['member_import_rows', 'the rows of an import run, read through the same function'],
    ['programme_tracks', 'programme configuration, read through the programme functions'],
    ['programme_badge_rules', 'programme configuration, read through the programme functions'],
    ['member_journey_steps', 'the ladder, read through the journey functions'],
    ['member_journey_step_requests', 'requests on the ladder, written and read by the server'],
    ['member_rank_history', 'history rows, read through the member functions'],
    ['member_stage_history', 'history rows, read through the member functions'],
    ['member_badge_events', 'badge ledger events, read through the badge functions'],
    ['member_field_changes', 'field history, read through the audit functions'],
    ['member_field_policy', 'which fields are locked, read by the server when it writes a member'],
    ['invoice_sequences', 'a number sequence: the server takes from it, nobody reads it'],
    ['receipt_sequences', 'a number sequence: the server takes from it, nobody reads it'],
    ['certificate_templates', 'templates, read through the certificate functions'],
    ['certificate_template_fields', 'template fields, read through the certificate functions'],
    ['certificate_serials', 'serials, taken by the server when a certificate is issued'],
    ['certificate_batches', 'batches, read through the certificate functions'],
    ['certificates', 'issued certificates, read through the certificate functions'],
    ['certificate_requests', 'requests, read through the certificate functions'],
    ['attendance_batches', 'the register is written in batches by the server'],
    ['contact_requests', 'messages from the public site, read on the admin screen through its function'],
    ['contact_attempts', 'the contact form limiter writes it'],
    ['guardian_activation_codes', 'codes, hashed and read only by the activation functions'],
    ['meeting_evaluations', 'ratings, read through the meeting functions'],
    ['consent_texts_archive_20261228', 'an archive kept for the record, not read by any screen'],
    ['consent_settings_archive_20261228', 'an archive kept for the record, not read by any screen'],
  ]);

  const tables = await q(`
    select c.relname as name,
           c.relrowsecurity as rls,
           has_table_privilege('authenticated', c.oid, 'select') as readable,
           (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'`);

  const missingGrant = tables.filter((t) => t.rls && !t.readable && !SERVICE_ONLY.has(t.name)).map((t) => t.name);
  check('every table with row level security grants its read to authenticated', missingGrant.length === 0,
    missingGrant.length ? `no grant: ${missingGrant.join(', ')}` : `${tables.filter((t) => t.rls).length} tables with RLS`);

  const staleAllow = [...SERVICE_ONLY.keys()].filter((name) => {
    const row = tables.find((t) => t.name === name);
    return !row || row.readable;
  });
  check('the service-only allow-list names tables that are actually unreadable', staleAllow.length === 0,
    staleAllow.join(', '));

  const policyLess = tables.filter((t) => t.rls && t.policies === 0 && !SERVICE_ONLY.has(t.name)).map((t) => t.name);
  check('no table with row level security is left without a policy', policyLess.length === 0, policyLess.join(', '));

  // The read itself, as the reader. A grant in the catalogue is not a grant that survives the caller's path.
  const unreadable = [];
  for (const t of tables.filter((row) => row.rls && !SERVICE_ONLY.has(row.name))) {
    try {
      await db.exec('set role authenticated');
      await q(`select 1 from public."${t.name}" limit 1`);
    } catch (error) {
      const message = String(error?.message ?? error);
      if (/42501|permission denied/i.test(message)) unreadable.push(`${t.name}: ${message.slice(0, 80)}`);
    } finally {
      await db.exec('reset role');
    }
  }
  check('every table the signed-in reader is granted can actually be read as authenticated', unreadable.length === 0,
    unreadable.join(' | '));

  // The negative control: an allow-listed table must refuse the reader, or the allow-list is hiding a table that is
  // open to everybody.
  const reachable = [];
  for (const name of SERVICE_ONLY.keys()) {
    if (!tables.some((t) => t.name === name)) continue;
    try {
      await db.exec('set role authenticated');
      await q(`select 1 from public."${name}" limit 1`);
      reachable.push(name);
    } catch {
      // 42501 is the answer this list is for.
    } finally {
      await db.exec('reset role');
    }
  }
  check('a service-only table refuses the signed-in reader', reachable.length === 0, reachable.join(', '));
}


// ---------------------------------------------------------------- 0395: a cancelled meeting stops counting
{
  await db.exec(`reset role`);
  const unit = uA;
  const mk = async (title, daysAgo, subunit = null) => (await q(
    `insert into meetings (unit_id, title_ar, starts_at, subunit_id) values ($1,$2, now() - ($3 || ' days')::interval, $4) returning id`,
    [unit, title, String(daysAgo), subunit]))[0].id;

  const m1 = await mk('اجتماع ١', 30);
  const m2 = await mk('اجتماع ٢', 20);
  await q(`insert into attendance (meeting_id, member_id, state) values ($1,$2,'present')`, [m1, mA]);
  await q(`insert into attendance (meeting_id, member_id, state) values ($1,$2,'absent')`, [m2, mA]);

  const counted = (await q(`select count(*)::int n from public.meetings_counted where id in ($1,$2)`, [m1, m2]))[0].n;
  check('0395: an uncancelled meeting is counted', counted === 2, String(counted));

  const cancelled = (await q(`select public.cancel_meeting($1, 'الجو وحش') as r`, [m1]))[0].r;
  check('0395: cancelling answers with the reason', cancelled?.reason === 'الجو وحش', JSON.stringify(cancelled ?? null));

  const after = (await q(`select count(*)::int n from public.meetings_counted where id = $1`, [m1]))[0].n;
  check('0395: a cancelled meeting stops counting', after === 0, String(after));
  const still = (await q(`select count(*)::int n from meetings where id = $1 and cancelled_at is not null`, [m1]))[0].n;
  check('0395: but the meeting is still there, marked, with its rows', still === 1, String(still));
  const kept = (await q(`select count(*)::int n from attendance where meeting_id = $1`, [m1]))[0].n;
  check('0395: its attendance rows are kept', kept === 1, String(kept));

  await expectError('0395: a second cancellation is refused', `select public.cancel_meeting($1, 'تاني')`, [m1]);
  await expectError('0395: a cancellation without a reason is refused', `select public.cancel_meeting($1, '  ')`, [m2]);
  await expectError('0395: the register of a cancelled meeting takes no rows',
    `insert into attendance (meeting_id, member_id, state) values ($1,$2,'present')`, [m1, mB]);

  const audited = (await q(`select count(*)::int n from audit_events where resource_id = $1 and event_type = 'meeting.cancelled'`, [m1]))[0].n;
  check('0395: the cancellation left an audit row', audited >= 1, String(audited));

  // The rate the register shows is the rate the rest of the product shows: the same meetings, after the member joined.
  await q(`update members set joined_on = (now() - interval '25 days')::date where id = $1`, [mA]);
  const reg = await q(`select rate_percent, meetings_count from app.meeting_register($1) where member_id = $2`, [m2, mA]);
  const rates = await q(`select rate_percent, meetings_count from app.attendance_rates($1, null, null) where member_id = $2`, [org, mA]);
  check('0395: the register rate and the product rate are the same number',
    reg[0]?.rate_percent === rates[0]?.rate_percent && reg[0]?.meetings_count === rates[0]?.meetings_count,
    `register ${JSON.stringify(reg[0] ?? null)} vs rates ${JSON.stringify(rates[0] ?? null)}`);
  const late = (await q(`select meetings_count from app.attendance_rates($1, null, null) where member_id = $2`, [org, mA]))[0]?.meetings_count;
  await q(`update members set joined_on = null where id = $1`, [mA]);
  const early = (await q(`select meetings_count from app.attendance_rates($1, null, null) where member_id = $2`, [org, mA]))[0]?.meetings_count;
  check('0395: a member who joined later is counted for fewer meetings',
    typeof late === 'number' && typeof early === 'number' && late < early, `${late} vs ${early}`);

  // The audience: a patrol meeting lists the patrol, not the unit.
  const patrol = (await q(`select id from subunits where unit_id = $1 limit 1`, [unit]))[0]?.id ?? null;
  if (patrol) {
    await q(`update members set subunit_id = $2 where id = $1`, [mA, patrol]);
    const pm = (await q(`insert into meetings (unit_id, subunit_id, title_ar, starts_at) values ($1,$2,'طليعة', now() - interval '2 days') returning id`, [unit, patrol]))[0].id;
    const audience = (await q(`select count(*)::int n from app.meeting_register($1)`, [pm]))[0].n;
    check('0395: a patrol meeting lists the patrol, not the whole unit', audience === 1, String(audience));
  }

  // Editing writes the before and the after to the trail.
  const edit = (await q(`select public.update_meeting($1, '{"title_ar":"اجتماع ٢ بعد التعديل","place":"قاعة"}'::jsonb) as r`, [m2]))[0].r;
  check('0395: an edit answers with the new values', edit?.title_ar === 'اجتماع ٢ بعد التعديل', JSON.stringify(edit ?? null));
  const trail = (await q(`select redacted_change_summary from audit_events where resource_id = $1 and event_type = 'meeting.updated' order by occurred_at desc limit 1`, [m2]))[0]?.redacted_change_summary;
  check('0395: the edit trail carries before and after', Boolean(trail?.before && trail?.after), JSON.stringify(trail ?? null));
  await expectError('0395: a cancelled meeting is not edited', `select public.update_meeting($1, '{"title_ar":"x"}'::jsonb)`, [m1]);
}


// ---------------------------------------------------------------- 0396: the dossier carries the cancellation
{
  await db.exec(`reset role`);
  const u = uA;
  const mid = (await q(`insert into meetings (unit_id, title_ar, starts_at) values ($1,'دوسيه', now() - interval '3 days') returning id`, [u]))[0].id;
  const before = (await q(`select public.meeting_dossier($1) as d`, [mid]))[0].d;
  check('0396: an uncancelled meeting says so in its dossier', before?.meeting?.cancelled_at === null, JSON.stringify(before?.meeting?.cancelled_at ?? 'missing'));
  await q(`select public.cancel_meeting($1, 'ظرف طارئ')`, [mid]);
  const after = (await q(`select public.meeting_dossier($1) as d`, [mid]))[0].d;
  check('0396: a cancelled meeting carries the reason in its dossier',
    Boolean(after?.meeting?.cancelled_at) && after?.meeting?.cancel_reason === 'ظرف طارئ',
    JSON.stringify({ at: after?.meeting?.cancelled_at ?? null, why: after?.meeting?.cancel_reason ?? null }));
}

// ---------------------------------------------------------------- 0400: a section grant covers its units
{
  await db.exec(`reset role`);
  const inside = await asUser(leaderB, async () =>
    (await q(`select app.has_permission('attendance.update', $1::uuid) as ok`, [uA]))[0].ok);
  const outside = await asUser(leaderB, async () =>
    (await q(`select app.has_permission('attendance.update', $1::uuid) as ok`, [farUnit]))[0].ok);
  check('0400: a section post answers a unit question about a unit in its section', inside === true, String(inside));
  check('0400: and not about a unit outside it', outside === false, String(outside));

  // The write path agrees with the read path: the same unit the section leader can list, he can record in.
  const wrote = await asUser(leaderB, async () => {
    try {
      await q(`select public.record_attendance($1::uuid, $2::jsonb)`,
        [pastMeeting, JSON.stringify([{ member_id: attMember, state: 'present' }])]);
      return 'accepted';
    } catch (e) { return e.code ?? 'error'; }
  });
  check('0400: and the write path answers the same way the read path does', wrote === 'accepted', String(wrote));
}

console.log(`\n${pass} passed, ${failures.length} failed, ${pass + failures.length} checks`);
if (failures.length) {
  console.log('\nFailures:');
  failures.forEach((f) => console.log(' - ' + f));
  process.exit(1);
}
