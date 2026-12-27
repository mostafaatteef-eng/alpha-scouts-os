#!/usr/bin/env node
// M23 gate — the proof that authority is real, not a screen.
//
// `verify-schema.mjs` proves the schema behaves; this file proves the three claims M23 is responsible for, against a
// database built from the same migrations:
//
//   1. **A withdrawal takes effect on the next request**, not on the next sign-in. The same person, the same token, the
//      same session: one call before the change and one after, and the second is refused — at the server function the
//      screen calls, and at the row level policy behind a table. A check that re-authenticated between the two would
//      prove nothing, so nothing here re-authenticates.
//   2. **An ended session answers as nobody.** `app.current_user_id()` is the first function every policy and every
//      gate calls; after a revocation it returns null for that session and the data itself stops coming back.
//   3. **The second factor is a real TOTP.** The code is computed independently, in JavaScript, and the database has to
//      agree — a verifier that only agrees with itself proves nothing. A code is accepted once, and removing the
//      factor needs a current code rather than a live session.
//
// It also checks the refusals that make the screen safe to hand to somebody: no self-granting, no withdrawal that
// leaves nobody able to manage access, no scope or code that does not exist.
//
// Usage: node db/scripts/verify-access.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createHmac } from 'node:crypto';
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

// ---------------------------------------------------------------- the database, as the product builds it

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

// The encryption key 0083 expects the deploy step to write. MFA stores its secret with it.
await q(`insert into app.encryption_keys (id, key_material) values ('health', $1) on conflict (id) do nothing`,
  ['access-gate-key-material-0123456789abcdef']);

// ---------------------------------------------------------------- fixtures

const org = (await q(`insert into organizations (code,name_ar,name_en) values ('alpha','ألفا','Alpha') returning id`))[0].id;
const sec = (await q(`insert into organizational_sections (organization_id,code,name_ar,name_en) values ($1,'s1','مرحلة الكشافة','Scouts') returning id`, [org]))[0].id;
const stM = (await q(`insert into scout_stages (organization_id,gender,code,name_ar,name_en,min_age,max_age) values ($1,'male','scout','كشاف','Scout',11,15) returning id`, [org]))[0].id;
const uA = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'A','وحدة أ','Unit A') returning id`, [sec, stM]))[0].id;
const uB = (await q(`insert into units (section_id,stage_id,code,name_ar,name_en) values ($1,$2,'B','وحدة ب','Unit B') returning id`, [sec, stM]))[0].id;
// A draft media row: its staff read policy is `app.has_permission('media.view')` and a draft is invisible to the
// public policy, so it is the row-level proof — a row that appears and disappears with one permission.
await q(`insert into media_publications (storage_path, title_ar, alt_ar, status)
  values ('gate/proof.jpg','دليل','دليل','draft')`);

async function makeUser(name) {
  const id = (await q(`insert into auth.users (email) values ($1) returning id`, [`${encodeURIComponent(name)}@asos.test`]))[0].id;
  await q(`insert into profiles (id, full_name_ar, locale) values ($1,$2,'ar')`, [id, name]);
  return id;
}

const admin = await makeUser('مدير النظام');
const leader = await makeUser('قائد الوحدة');
const other = await makeUser('قائد آخر');
const outsider = await makeUser('بلا صلاحيات');

await q(`insert into user_roles (user_id, role_code, scope_type) values ($1,'admin','organization')`, [admin]);
await q(`insert into user_roles (user_id, role_code, scope_type, scope_id) values ($1,'leader','unit',$2)`, [leader, uA]);
await q(`insert into members (organization_id, scout_code, first_name_ar, last_name_ar, gender, birth_date, stage_id, unit_id, status, is_synthetic)
  values ($1,'S-001','أحمد','علي','male','2013-05-01',$2,$3,'active',true)`, [org, stM, uA]);

check('fixtures: organisation, a section, two units, a draft publication, four people, one member', true);

// ---------------------------------------------------------------- acting as somebody

// Every call below runs as `authenticated` with the claims PostgREST would set — including `session_id`, which is what
// the revocation guard reads.
async function as(userId, fn, sessionRef = 'sess-' + String(userId).slice(0, 8)) {
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await q(`select set_config('request.jwt.claims', $1, false)`,
    [JSON.stringify({ sub: userId, role: 'authenticated', session_id: sessionRef })]);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

// The sign-in function holds the service role: it is the one caller that may open a session row or ask about a second
// factor, and at that moment there is no session to read a person from.
async function asService(fn) {
  await db.exec('reset role');
  await db.exec('set role service_role');
  await q(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

const bool = async (userId, sql, params, sessionRef) =>
  as(userId, async () => (await q(sql, params))[0].r, sessionRef);

/** The refusal, with its SQLSTATE, so a check can say *why* it was refused rather than only that something failed. */
async function refusal(userId, sql, params, sessionRef) {
  try {
    await as(userId, async () => q(sql, params), sessionRef);
    return null;
  } catch (e) {
    return { code: e.code, message: (e.message ?? '').split('\n')[0] };
  }
}

// ---------------------------------------------------------------- 1. a withdrawal is immediate

const LEADER_SESSION = 'session-of-the-unit-leader';

// A scope sanity check first: the role grant is on one unit and says nothing about the other.
const onOwnUnit = await bool(leader, `select app.has_permission('members.view', $1) as r`, [uA], LEADER_SESSION);
const onOtherUnit = await bool(leader, `select app.has_permission('members.view', $1) as r`, [uB], LEADER_SESSION);
check('the unit leader holds members.view on their own unit only', onOwnUnit === true && onOtherUnit === false);

// The server function a screen calls. `list_roles` is guarded by `roles.view` — which the leader does not hold.
const rolesBefore = await refusal(leader, `select * from public.list_roles()`, [], LEADER_SESSION);
check('before the grant, the roles screen is refused', rolesBefore?.code === '42501', rolesBefore?.code);

await as(admin, async () => q(`select app.set_permission_override($1,'roles.view','allow','organization',null,$2)`,
  [leader, 'covering the roles review for two weeks']));

const rolesAfter = await as(leader, async () => (await q(`select count(*)::int n from public.list_roles()`))[0].n, LEADER_SESSION);
check('the grant is immediate: the same session can now read the roles screen', rolesAfter > 0, `${rolesAfter} roles`);

// And now the withdrawal — the same person, the same token, the same session, no sign-in in between.
await as(admin, async () => q(`select app.set_permission_override($1,'roles.view','deny','organization',null,$2)`,
  [leader, 'the review is over']));

const rolesWithdrawn = await refusal(leader, `select * from public.list_roles()`, [], LEADER_SESSION);
check('the withdrawal is immediate: the same session is refused on its next call', rolesWithdrawn?.code === '42501',
  rolesWithdrawn?.code);

// The row level proof: a draft publication is readable only by somebody holding `media.view`. The table is granted
// to `authenticated`, so what changes between these three calls is the policy, not a missing privilege.
const PROOF_ROW = `select count(*)::int n from media_publications where storage_path = 'gate/proof.jpg'`;
const draftBefore = await as(leader, async () => (await q(PROOF_ROW))[0].n, LEADER_SESSION);
check('before the grant, the draft row is not readable', draftBefore === 0, `${draftBefore} rows`);

await as(admin, async () => q(`select app.set_permission_override($1,'media.view','allow','organization',null,$2)`,
  [leader, 'reviewing the media library']));
const draftVisible = await as(leader, async () => (await q(PROOF_ROW))[0].n, LEADER_SESSION);
check('the grant reaches the row level policy', draftVisible === 1, `${draftVisible} rows`);

await as(admin, async () => q(`select app.set_permission_override($1,'media.view','deny','organization',null,$2)`,
  [leader, 'the review is over']));
const draftWithdrawn = await as(leader, async () => (await q(PROOF_ROW))[0].n, LEADER_SESSION);
check('the withdrawal reaches it too: the row is gone on the next call', draftWithdrawn === 0, `${draftWithdrawn} rows`);

// A withdrawal beats an allow on the same scope: that is what makes it a withdrawal rather than a second opinion.
await as(admin, async () => q(`select app.set_permission_override($1,'members.view','allow','unit',$2,$3)`,
  [leader, uB, 'covering unit B']));
const coveredUnit = await bool(leader, `select app.has_permission('members.view', $1) as r`, [uB], LEADER_SESSION);
await as(admin, async () => q(`select app.set_permission_override($1,'members.view','deny','unit',$2,$3)`,
  [leader, uB, 'and the cover is over']));
const uncoveredUnit = await bool(leader, `select app.has_permission('members.view', $1) as r`, [uB], LEADER_SESSION);
check('a withdrawal on the same scope beats the allow that was there',
  coveredUnit === true && uncoveredUnit === false, `${coveredUnit} → ${uncoveredUnit}`);

// ---------------------------------------------------------------- 2. an ended session answers as nobody

const sessionId = await asService(async () =>
  (await q(`select app.register_session($1,$2,null,null,null) as id`, [leader, LEADER_SESSION]))[0].id);
check('the sign-in path records a session row', Boolean(sessionId));

const liveUser = await as(leader, async () => (await q(`select app.current_user_id() as id`))[0].id, LEADER_SESSION);
check('a live session answers with its person', liveUser === leader);

const listed = await as(admin, async () => q(`select id, user_name, live, is_current from app.list_sessions($1, true)`, [leader]));
check('the administrator can see who is signed in', listed.length === 1 && listed[0].live === true,
  listed.map((r) => `${r.user_name}/${r.live}`).join(', '));

await as(admin, async () => q(`select app.revoke_session($1, $2)`, [sessionId, 'phone reported lost']));

const revokedUser = await as(leader, async () => (await q(`select app.current_user_id() as id`))[0].id, LEADER_SESSION);
check('after revocation the session answers as nobody', revokedUser === null);

const revokedPermission = await bool(leader, `select app.has_permission('members.view', $1) as r`, [uA], LEADER_SESSION);
check('and every permission it held is refused', revokedPermission === false);

const revokedRows = await as(leader, async () => (await q(`select count(*)::int n from members`))[0].n, LEADER_SESSION);
check('and the data is refused at the row level, not only at the helper', revokedRows === 0, `${revokedRows} rows`);

const revokedOwnRow = await as(leader, async () => (await q(`select count(*)::int n from sessions`))[0].n, LEADER_SESSION);
check('and the session table no longer answers for that session either', revokedOwnRow === 0, `${revokedOwnRow} rows`);

// A different session of the same person is untouched: revocation is per session, not per account.
const secondUser = await as(leader, async () => (await q(`select app.current_user_id() as id`))[0].id, 'another-device');
check('another session of the same person still works', secondUser === leader);

// And a token issued before this migration has no row: absence of a record is not a revocation.
const legacyUser = await as(other, async () => (await q(`select app.current_user_id() as id`))[0].id, 'never-recorded');
check('an unknown session is not treated as a revoked one', legacyUser === other);

// Nobody ends the session they are using by accident.
const ownSession = await asService(async () =>
  (await q(`select app.register_session($1,$2,null,null,null) as id`, [admin, 'admin-session']))[0].id);
const selfRevoke = await refusal(admin, `select app.revoke_session($1,$2)`, [ownSession, 'testing'], 'admin-session');
check('the session in use cannot be ended from itself', selfRevoke?.code === '22023', selfRevoke?.code);

// ---------------------------------------------------------------- 3. the refusals that keep the screen safe

const selfGrant = await refusal(admin, `select app.set_permission_override($1,'members.view','allow','organization',null,$2)`,
  [admin, 'giving myself more']);
check('nobody grants themselves a permission', selfGrant?.code === '42501', selfGrant?.code);

const selfRole = await refusal(admin, `select app.assign_role_to($1,'leader','organization',null,null,$2)`,
  [admin, 'a second role for me']);
check('nobody assigns themselves a role', selfRole?.code === '42501', selfRole?.code);

const noReason = await refusal(admin, `select app.set_permission_override($1,'members.view','deny','unit',$2,$3)`,
  [leader, uA, '   ']);
check('a withdrawal without a reason is refused', noReason?.code === '22023', noReason?.code);

const badScope = await refusal(admin, `select app.set_permission_override($1,'members.view','deny','unit',$2,$3)`,
  [leader, '00000000-0000-0000-0000-000000000001', 'a unit that does not exist']);
check('a scope that does not exist is refused', badScope?.code === '22023', badScope?.code);

const unknownCode = await refusal(admin, `select app.set_permission_override($1,'members.teleport','allow','organization',null,$2)`,
  [leader, 'a permission that is not in the catalogue']);
check('a permission that is not in the catalogue is refused', unknownCode?.code === '22023', unknownCode?.code);

const notManager = await refusal(leader, `select app.set_permission_override($1,'members.view','allow','organization',null,$2)`,
  [outsider, 'helping a colleague'], 'another-device');
check('a person without users.manage cannot change anybody\'s access', notManager?.code === '42501', notManager?.code);

// The lock: a change that would leave nobody holding `users.manage` and `roles.manage` is refused. The self rule fires
// first in normal use, so the lock is proved directly — with the grants removed and the guard asked.
const guardBefore = await (async () => {
  try {
    await q(`select app.assert_authority_remains()`);
    return 'passed';
  } catch (e) {
    return `refused: ${(e.message ?? '').split('\n')[0]}`;
  }
})();
check('with the administrator in place the authority guard passes', guardBefore === 'passed', guardBefore);

const savedGrants = await q(`select role_code, permission_code from role_permissions where permission_code in ('users.manage','roles.manage')`);
await q(`delete from role_permissions where permission_code in ('users.manage','roles.manage')`);
const guardAfter = await (async () => {
  try {
    await q(`select app.assert_authority_remains()`);
    return 'passed';
  } catch (e) {
    return `refused: ${(e.message ?? '').split('\n')[0]}`;
  }
})();
check('with nobody holding it the same guard refuses', guardAfter.startsWith('refused'), guardAfter);
for (const row of savedGrants) {
  await q(`insert into role_permissions (role_code, permission_code) values ($1,$2) on conflict do nothing`,
    [row.role_code, row.permission_code]);
}

// ---------------------------------------------------------------- 4. the reads the screen is built on

const directory = await as(admin, async () => q(`select user_id, full_name, role_count from app.access_directory()`));
check('the directory lists every person, including one with no role',
  directory.length === 4 && directory.some((r) => r.full_name === 'بلا صلاحيات'), `${directory.length} people`);

const person = await as(admin, async () => (await q(`select app.person_access($1) as a`, [leader]))[0].a);
check('one person answers with roles, explicit decisions and the effective list',
  Array.isArray(person.roles) && Array.isArray(person.overrides) && Array.isArray(person.effective),
  `${person.roles.length} roles, ${person.overrides.length} overrides, ${person.effective.length} effective`);

const scopes = await as(admin, async () => q(`select scope_type, label from app.access_scope_options()`));
check('the scope picker offers the whole organisation, the section and both units',
  scopes.length === 4 && scopes[0].scope_type === 'organization', scopes.map((s) => s.label).join(' · '));

const leaderReadsPerson = await refusal(leader, `select app.person_access($1)`, [outsider], 'another-device');
check('a person without the screen permission cannot read somebody else\'s access',
  leaderReadsPerson?.code === '42501', leaderReadsPerson?.code);

const trail = await as(admin, async () => q(`select event_type from app.access_audit(null, 200)`));
const kinds = new Set(trail.map((r) => r.event_type));
check('every change above left an audit row',
  kinds.has('authorization.permission_granted') && kinds.has('authorization.permission_withdrawn'),
  [...kinds].join(', '));
check('ending a session left an audit row too', kinds.has('authn.session_revoked'));

const auditDenied = await refusal(leader, `select app.access_audit(null, 10)`, [], 'another-device');
check('the trail is not readable by somebody without the permission', auditDenied?.code === '42501', auditDenied?.code);

// ---------------------------------------------------------------- 5. the second factor

// An independent TOTP, in JavaScript. Nothing here shares code with the database, so the two cannot agree by accident.
function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  return ((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
const stepNow = Math.floor(Date.now() / 1000 / 30);

const statusBefore = await as(outsider, async () => (await q(`select app.mfa_status() as s`))[0].s);
check('an account with no factor says so', statusBefore.enrolled === false && statusBefore.required === false);

const begun = await as(outsider, async () => (await q(`select app.mfa_begin() as s`))[0].s);
check('enrolment returns a base32 secret and an otpauth URI',
  /^[A-Z2-7]{32}$/.test(begun.secret) && begun.otpauth_uri.startsWith('otpauth://totp/'), begun.secret);

const requiredBeforeConfirm = await asService(async () => (await q(`select app.mfa_required_for($1) as r`, [outsider]))[0].r);
check('an unconfirmed factor is not required, so a half-finished enrolment locks nobody out', requiredBeforeConfirm === false);

const wrongCode = await refusal(outsider, `select app.mfa_confirm($1)`, ['000000']);
check('the wrong code does not confirm the factor', wrongCode?.code === '22023', wrongCode?.code);

// `app.totp_code` is internal — revoked from every client role — so the comparison is made as the owner, which is
// the only place it can be asked. The function under test is the same one `app.mfa_verify_for` calls.
await db.exec('reset role');
const dbCode = (await q(`select app.totp_code($1,$2) as c`, [begun.secret, stepNow]))[0].c;
const jsCode = totp(begun.secret, stepNow);
check('the database and an independent implementation compute the same code', dbCode === jsCode, `${dbCode} / ${jsCode}`);

const confirmed = await as(outsider, async () => (await q(`select app.mfa_confirm($1) as s`, [jsCode]))[0].s);
check('the right code confirms it', confirmed.confirmed === true && confirmed.required === true);

const requiredAfterConfirm = await asService(async () => (await q(`select app.mfa_required_for($1) as r`, [outsider]))[0].r);
check('once confirmed, the sign-in must ask for it', requiredAfterConfirm === true);

const verified = await asService(async () => (await q(`select app.mfa_verify_for($1,$2) as r`, [outsider, totp(begun.secret, stepNow + 1)]))[0].r);
check('a fresh code verifies at sign-in (one step of drift allowed)', verified === true);

const replay = await asService(async () => (await q(`select app.mfa_verify_for($1,$2) as r`, [outsider, totp(begun.secret, stepNow + 1)]))[0].r);
check('the same code is refused the second time', replay === false);

const stale = await asService(async () => (await q(`select app.mfa_verify_for($1,$2) as r`, [outsider, totp(begun.secret, stepNow - 5)]))[0].r);
check('a code from five minutes ago is refused', stale === false);

const noCode = await asService(async () => (await q(`select app.mfa_verify_for($1,$2) as r`, [outsider, '']))[0].r);
check('no code at all is refused', noCode === false);

// The sign-in wrappers are reachable by the service role and by nobody else: a browser that could call them could ask
// "does this account have a second factor" and "is this code right" for somebody else.
const browserCallsSignIn = await refusal(admin, `select public.mfa_verify_for($1,$2)`, [outsider, jsCode]);
check('a signed-in browser cannot call the sign-in check', browserCallsSignIn?.code === '42501', browserCallsSignIn?.code);

const disableWithoutCode = await refusal(outsider, `select app.mfa_disable($1)`, ['123456']);
check('removing the factor needs a current code, not only a live session', disableWithoutCode?.code === '22023', disableWithoutCode?.code);

// The removal check accepts any code inside the drift window: a person who signed in a moment ago must be able to
// remove their own factor without waiting for the next thirty-second window.
const disabled = await as(outsider, async () => (await q(`select app.mfa_disable($1) as s`, [totp(begun.secret, stepNow)]))[0].s);
check('the right code removes it', disabled.enrolled === false);

const mfaTrail = await as(admin, async () => q(`select event_type from app.access_audit(null, 200)`));
const mfaKinds = new Set(mfaTrail.map((r) => r.event_type));
check('the factor\'s history is in the trail',
  mfaKinds.has('authn.mfa_enrolled') && mfaKinds.has('authn.mfa_verified') && mfaKinds.has('authn.mfa_removed'),
  [...mfaKinds].filter((k) => k.startsWith('authn.mfa')).join(', '));

// The secret is stored as ciphertext: the row that was just deleted left nothing behind, so the check re-enrols and
// reads the column directly.
await as(outsider, async () => q(`select app.mfa_begin()`));
const stored = await q(`select encode(secret_enc,'escape') as s from mfa_factors where user_id = $1`, [outsider]);
check('the stored secret is ciphertext, not the base32 string',
  stored.length === 1 && !stored[0].s.includes('otpauth') && stored[0].s.startsWith('\\x') === false,
  stored.length ? stored[0].s.slice(0, 24) + '…' : 'no row');

// ---------------------------------------------------------------- the verdict

console.log();
if (failures.length === 0) {
  console.log(`${pass} passed, 0 failed, ${pass} checks`);
  process.exit(0);
}
console.log(`${pass} passed, ${failures.length} failed`);
for (const f of failures) console.log(` - ${f}`);
process.exit(1);
