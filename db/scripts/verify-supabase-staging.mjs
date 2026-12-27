#!/usr/bin/env node
/**
 * Hosted Supabase integration test. This script is staging-only:
 * - creates seven temporary synthetic identities via GoTrue Admin API;
 * - creates three synthetic members in two sectors through app.members_save;
 * - verifies authentication, member/guardian self-scope, unit isolation, section scope,
 *   finance least-privilege, real TOTP MFA for synthetic administrator/finance users, and anonymous denial;
 * - verifies membership-number sign-in returns a session and generic failures;
 * - deletes only the rows and Auth users created by this run.
 *
 * Required environment:
 *   SUPABASE_STAGING_URL
 *   SUPABASE_STAGING_ANON_KEY
 *   SUPABASE_STAGING_SERVICE_ROLE_KEY
 *   SUPABASE_STAGING_DB_URL
 *   SUPABASE_STAGING_PROJECT_REF
 *
 * Never point these variables at production. The production project ref is blocked below.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

const { Client } = pg;
const PRODUCTION_PROJECT_REF = 'stuqksfglmttcgidjbhs';
const projectUrl = process.env.SUPABASE_STAGING_URL;
const anonKey = process.env.SUPABASE_STAGING_ANON_KEY;
const serviceKey = process.env.SUPABASE_STAGING_SERVICE_ROLE_KEY;
const dbUrl = process.env.SUPABASE_STAGING_DB_URL;
const projectRef = process.env.SUPABASE_STAGING_PROJECT_REF;

function requireEnv() {
  const missing = [
    ['SUPABASE_STAGING_URL', projectUrl],
    ['SUPABASE_STAGING_ANON_KEY', anonKey],
    ['SUPABASE_STAGING_SERVICE_ROLE_KEY', serviceKey],
    ['SUPABASE_STAGING_DB_URL', dbUrl],
    ['SUPABASE_STAGING_PROJECT_REF', projectRef],
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new Error(`Missing staging environment values: ${missing.join(', ')}`);

  const url = new URL(projectUrl);
  const db = new URL(dbUrl);
  if (url.protocol !== 'https:' || url.hostname !== `${projectRef}.supabase.co`) {
    throw new Error('Staging URL and project ref do not identify the same Supabase project.');
  }
  if (projectRef === PRODUCTION_PROJECT_REF || url.hostname.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error('Refusing to run integration tests against the production Supabase project.');
  }
  const dbIdentity = `${db.hostname} ${decodeURIComponent(db.username)}`;
  if (dbIdentity.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error('Refusing to use a database connection that identifies the production project.');
  }
  if (!dbIdentity.includes(projectRef)) {
    throw new Error('The database connection does not identify the same staging project as SUPABASE_STAGING_URL.');
  }
}

const stamp = randomBytes(6).toString('hex');
const marker = `ASOS_STAGING_${stamp}`;
const todayCairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const authAdmin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;
const db = dbUrl ? new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } }) : null;
const createdUsers = [];
const createdMembers = [];
const createdGuardians = [];
const failures = [];
let passed = 0;
let connected = false;

function check(label, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(label);
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function password() {
  return `${randomBytes(24).toString('base64url')}Aa9!`;
}

async function createIdentity(code, nameAr) {
  const email = `${code}+${stamp}@asos.invalid`;
  const pass = password();
  const { data, error } = await authAdmin.auth.admin.createUser({
    email,
    password: pass,
    email_confirm: true,
    user_metadata: { full_name_ar: nameAr, test_marker: marker },
  });
  if (error || !data.user?.id) throw new Error(`Could not create synthetic Auth identity for ${code}: ${error?.message ?? 'missing user id'}`);
  const user = { id: data.user.id, email, password: pass, code };
  createdUsers.push(user);
  await db.query(
    `insert into public.profiles (id, full_name_ar, locale)
     values ($1, $2, 'ar')
     on conflict (id) do update set full_name_ar = excluded.full_name_ar`,
    [user.id, nameAr],
  );
  await db.query(
    `insert into public.accounts (user_id, status, activated_at)
     values ($1, 'active', now())
     on conflict (user_id) do update set status = 'active', activated_at = now()`,
    [user.id],
  );
  return user;
}

async function assignRole(user, roleCode, scopeType = 'organization', scopeId = null) {
  await db.query(
    `insert into public.user_roles (user_id, role_code, scope_type, scope_id)
     values ($1, $2, $3::app.scope_type, $4)
     on conflict do nothing`,
    [user.id, roleCode, scopeType, scopeId],
  );
}

async function asUser(userId, work) {
  await db.query('begin');
  try {
    await db.query(
      `select set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal2' })],
    );
    const result = await work();
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}

async function createSyntheticMember(adminUser, organizationId, unit, suffix, birthDate) {
  const notes = `${marker}:${suffix}`;
  const guardianName = `ولي أمر تجريبي ${stamp} ${suffix}`;
  const phone = `+2015${randomBytes(5).toString('hex').replace(/[a-f]/g, '1').slice(0, 8)}`;
  const rows = await asUser(adminUser.id, async () => (
    await db.query(
      `select app.members_save($1, $2::jsonb, null) as result`,
      [organizationId, JSON.stringify({
        first_name_ar: 'عضو',
        father_name_ar: 'اختبار',
        grandfather_name_ar: 'مرحلي',
        last_name_ar: `تجريبي ${suffix}`,
        gender: 'male',
        birth_date: birthDate,
        school: 'مدرسة تجريبية',
        stage_id: unit.stage_id,
        unit_id: unit.unit_id,
        status: 'active',
        joined_on: todayCairo,
        guardian_name: guardianName,
        guardian_phone: phone,
        guardian_relation: 'father',
        notes,
      })],
    )
  )).rows;

  const member = rows[0]?.result;
  if (!member?.member_id || !member?.scout_code) {
    throw new Error(`members_save did not return the expected synthetic member for ${suffix}`);
  }
  // Register the row for cleanup immediately; any later assertion may fail.
  createdMembers.push({ id: member.member_id, notes, scoutCode: member.scout_code });

  const marked = await db.query(
    `update public.members set is_synthetic = true where id = $1 and notes = $2`,
    [member.member_id, notes],
  );
  if (marked.rowCount !== 1) throw new Error(`Could not mark synthetic member ${suffix}`);

  const guardian = (await db.query(
    `select guardian_id from public.member_guardians
     where member_id = $1 and is_primary
     limit 1`,
    [member.member_id],
  )).rows[0];
  if (!guardian?.guardian_id) throw new Error(`members_save did not create a primary guardian for ${suffix}`);

  createdGuardians.push(guardian.guardian_id);
  return { id: member.member_id, scoutCode: member.scout_code, guardianId: guardian.guardian_id };
}

function newAnonClient() {
  return createClient(projectUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function signIn(user) {
  const client = newAnonClient();
  const { data, error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error || !data.session) throw new Error(`Supabase Auth sign-in failed for synthetic role ${user.code}: ${error?.message ?? 'no session'}`);
  return client;
}

function decodeBase32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = value.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let buffer = 0;
  let bits = 0;
  const bytes = [];
  for (const character of clean) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error('Supabase returned an invalid TOTP secret.');
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
      buffer &= (1 << bits) - 1;
    }
  }
  return Buffer.from(bytes);
}

function totpCode(secret, timestamp = Date.now()) {
  const key = decodeBase32(secret);
  const counter = BigInt(Math.floor(timestamp / 30_000));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = createHmac('sha1', key).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

// RFC 6238 SHA-1 test vector (6 digits): T=59s must yield 287082.
if (totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000) !== '287082') {
  throw new Error('The staging TOTP generator failed its RFC 6238 self-test.');
}

async function completeTotpMfa(client, label) {
  const { data: enrolled, error: enrollError } = await client.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `ASOS staging ${label}`,
  });
  if (enrollError || !enrolled?.totp?.secret) {
    throw new Error(`Could not enroll the synthetic ${label} TOTP factor: ${enrollError?.message ?? 'missing secret'}`);
  }
  const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId: enrolled.id });
  if (challengeError) throw new Error(`Could not challenge the synthetic ${label} TOTP factor: ${challengeError.message}`);
  const { data: verified, error: verifyError } = await client.auth.mfa.verify({
    factorId: enrolled.id,
    challengeId: challenge.id,
    code: totpCode(enrolled.totp.secret),
  });
  if (verifyError || !verified?.session) {
    throw new Error(`Could not verify the synthetic ${label} TOTP factor: ${verifyError?.message ?? 'no AAL2 session'}`);
  }
  const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError || assurance.currentLevel !== 'aal2') {
    throw new Error(`The synthetic ${label} session did not reach AAL2.`);
  }
  return assurance.currentLevel;
}

async function visibleMemberIds(client, memberIds) {
  const { data, error } = await client.from('members').select('id').in('id', memberIds);
  if (error) throw new Error(`RLS member read failed: ${error.message}`);
  return (data ?? []).map((row) => row.id).sort();
}

function sameIds(actual, expected) {
  return actual.length === expected.length && actual.every((id, index) => id === [...expected].sort()[index]);
}

async function callMembershipSignIn(membershipNumber, pass) {
  return fetch(`${projectUrl}/functions/v1/membership-signin`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ membershipNumber, password: pass }),
  });
}

async function run() {
  requireEnv();
  await db.connect();
  connected = true;
  await db.query(`select set_config('request.jwt.claims', '{}', false)`);

  const org = (await db.query(
    `select id from public.organizations where code = 'alpha-scouts' limit 1`,
  )).rows[0];
  if (!org) throw new Error('The staging reference seed is missing organization alpha-scouts.');

  const units = (await db.query(
    `select u.id as unit_id, u.stage_id, u.section_id, s.code as stage_code, s.gender::text as stage_gender
       from public.units u
       join public.scout_stages s on s.id = u.stage_id
      where u.is_synthetic = true
        and u.code in ('A-AS-1', 'A-KA-1', 'B-AS-1')
        and s.gender = 'male'
      order by u.code`,
  )).rows;
  if (
    units.length !== 3 ||
    new Set(units.map((unit) => unit.unit_id)).size !== 3 ||
    units[0].section_id !== units[1].section_id ||
    units[2].section_id === units[0].section_id
  ) {
    throw new Error('Expected two synthetic male units in demo-a and one in demo-b. No real units will be used as fixtures.');
  }

  check('staging project identity guard', true, `Supabase project ${projectRef}`);

  const admin = await createIdentity('admin', 'مدير تجريبي');
  const leaderA = await createIdentity('leader-a', 'قائد وحدة تجريبية أ');
  const leaderB = await createIdentity('leader-b', 'قائد وحدة تجريبية ب');
  const sectionLeaderA = await createIdentity('section-leader-a', 'قائد قطاع تجريبي أ');
  const memberUser = await createIdentity('member', 'عضو تجريبي');
  const guardianUser = await createIdentity('guardian', 'ولي أمر تجريبي');
  const finance = await createIdentity('finance', 'مسؤول مالي تجريبي');

  await assignRole(admin, 'admin');
  await assignRole(leaderA, 'leader', 'unit', units[0].unit_id);
  await assignRole(leaderB, 'leader', 'unit', units[1].unit_id);
  await assignRole(sectionLeaderA, 'leader', 'section', units[0].section_id);
  await assignRole(memberUser, 'member');
  await assignRole(guardianUser, 'parent');
  await assignRole(finance, 'finance');

  const memberA = await createSyntheticMember(admin, org.id, units[0], 'A', '2018-06-01');
  const memberB = await createSyntheticMember(admin, org.id, units[1], 'B', '2013-06-01');
  const memberC = await createSyntheticMember(admin, org.id, units[2], 'C', '2018-06-01');

  await db.query(`update public.members set user_id = $1 where id = $2`, [memberUser.id, memberA.id]);
  await db.query(`update public.guardians set user_id = $1 where id = $2`, [guardianUser.id, memberA.guardianId]);

  const ids = [memberA.id, memberB.id, memberC.id];
  const adminClient = await signIn(admin);
  const adminMfaRequired = await adminClient.rpc('mfa_required');
  check('administrator is marked as requiring MFA while signed in at AAL1', adminMfaRequired.data === true && !adminMfaRequired.error);
  check('administrator AAL1 session cannot read synthetic member rows',
    sameIds(await visibleMemberIds(adminClient, ids), []));
  check('synthetic administrator completes a real TOTP challenge and reaches AAL2',
    await completeTotpMfa(adminClient, 'administrator') === 'aal2');
  check('administrator can read both synthetic units after TOTP verification',
    sameIds(await visibleMemberIds(adminClient, ids), ids));

  const leaderAClient = await signIn(leaderA);
  const leaderMfaRequired = await leaderAClient.rpc('mfa_required');
  check('unit leader is not forced into privileged MFA', leaderMfaRequired.data === false && !leaderMfaRequired.error);
  check('leader A is confined to unit A', sameIds(await visibleMemberIds(leaderAClient, ids), [memberA.id]));

  const leaderBClient = await signIn(leaderB);
  check('leader B is confined to unit B', sameIds(await visibleMemberIds(leaderBClient, ids), [memberB.id]));

  const sectionLeaderClient = await signIn(sectionLeaderA);
  check('section leader A can read both units in sector A but not sector B',
    sameIds(await visibleMemberIds(sectionLeaderClient, ids), [memberA.id, memberB.id]));

  const parentClient = await signIn(guardianUser);
  check('guardian can read the linked child only', sameIds(await visibleMemberIds(parentClient, ids), [memberA.id]));

  const financeClient = await signIn(finance);
  const financeMfaRequired = await financeClient.rpc('mfa_required');
  check('finance account is marked as requiring MFA at AAL1', financeMfaRequired.data === true && !financeMfaRequired.error);
  const financeAal1 = await financeClient.rpc('fees_capabilities');
  check('finance permissions are unavailable before TOTP verification', financeAal1.data?.view === false && !financeAal1.error);
  check('finance role cannot read member records', sameIds(await visibleMemberIds(financeClient, ids), []));
  check('synthetic finance account completes a real TOTP challenge and reaches AAL2',
    await completeTotpMfa(financeClient, 'finance') === 'aal2');
  const { data: financeCapabilities, error: financeCapabilitiesError } = await financeClient.rpc('fees_capabilities');
  if (financeCapabilitiesError) throw new Error(`Could not read finance capabilities after MFA: ${financeCapabilitiesError.message}`);
  check('finance.view is restored after successful TOTP verification', financeCapabilities?.view === true);
  check('finance role still cannot read member records after MFA',
    sameIds(await visibleMemberIds(financeClient, ids), []));
  const { data: financePermissions, error: financePermissionsError } = await financeClient.rpc('my_permissions');
  if (financePermissionsError) throw new Error(`Could not read finance permission catalogue: ${financePermissionsError.message}`);
  const financeCodes = (financePermissions ?? []).map((row) => row.permission_code);
  check('finance role has finance.view without members.view',
    financeCodes.includes('finance.view') && !financeCodes.includes('members.view'));

  const memberPortalClient = await signIn(memberUser);
  check('member account is routed to the member portal', (await memberPortalClient.rpc('my_portal')).data === 'member');
  check('member account can read itself and not another member',
    sameIds(await visibleMemberIds(memberPortalClient, ids), [memberA.id]));

  const anonymousClient = newAnonClient();
  const anonymousRead = await anonymousClient.from('members').select('id').in('id', ids);
  check('anonymous session cannot read synthetic member rows',
    Boolean(anonymousRead.error) || (anonymousRead.data ?? []).length === 0);

  const validLogin = await callMembershipSignIn(memberA.scoutCode, memberUser.password);
  const validPayload = await validLogin.json().catch(() => ({}));
  check('membership-number sign-in returns a real Supabase session',
    validLogin.status === 200 && Boolean(validPayload.access_token && validPayload.refresh_token));
  if (validLogin.status === 200 && validPayload.access_token && validPayload.refresh_token) {
    const memberViaCode = newAnonClient();
    const { error } = await memberViaCode.auth.setSession({
      access_token: validPayload.access_token,
      refresh_token: validPayload.refresh_token,
    });
    if (error) throw new Error(`Could not install membership sign-in session: ${error.message}`);
    check('membership-number session preserves member RLS scope',
      sameIds(await visibleMemberIds(memberViaCode, ids), [memberA.id]));
  }

  const invalidUnknown = await callMembershipSignIn(`UNKNOWN-${stamp}`, 'IncorrectPass9!');
  const invalidWrongPassword = await callMembershipSignIn(memberA.scoutCode, 'IncorrectPass9!');
  const unknownBody = await invalidUnknown.json().catch(() => ({}));
  const wrongBody = await invalidWrongPassword.json().catch(() => ({}));
  check('unknown member and wrong password return the same generic response',
    invalidUnknown.status === 401 &&
    invalidWrongPassword.status === 401 &&
    JSON.stringify(unknownBody) === JSON.stringify(wrongBody) &&
    unknownBody.error === 'invalid_credentials');

  console.log(`\nStaging integration checks: ${passed} passed, ${failures.length} failed.`);
  if (failures.length) process.exitCode = 1;
}

try {
  await run();
} catch (error) {
  console.error(`STAGING INTEGRATION ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (connected) {
    try {
      const memberIds = createdMembers.map((member) => member.id);
      const notes = createdMembers.map((member) => member.notes);
      if (memberIds.length) {
        const linkedGuardians = (await db.query(
          `select guardian_id from public.member_guardians where member_id = any($1::uuid[])`,
          [memberIds],
        )).rows.map((row) => row.guardian_id);
        createdGuardians.push(...linkedGuardians);
        await db.query(
          `delete from public.members where id = any($1::uuid[]) and notes = any($2::text[])`,
          [memberIds, notes],
        );
      }
      const guardianIds = [...new Set(createdGuardians)];
      if (guardianIds.length) {
        await db.query(`delete from public.guardians where id = any($1::uuid[])`, [guardianIds]);
      }
    } catch (error) {
      console.error(`CLEANUP WARNING: synthetic database rows may remain: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  }

  if (authAdmin) {
    for (const user of [...createdUsers].reverse()) {
      try {
        const { error } = await authAdmin.auth.admin.deleteUser(user.id);
        if (error) throw error;
      } catch (error) {
        console.error(`CLEANUP WARNING: could not remove temporary Auth user ${user.code}: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    }
  }
  if (connected) await db.end();
}
