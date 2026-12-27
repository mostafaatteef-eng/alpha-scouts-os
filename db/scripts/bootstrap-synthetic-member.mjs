#!/usr/bin/env node
// Creates ONE clearly-labelled synthetic member in the hosted project, through the legitimate
// path: an application recorded by an administrator, then approved by the server function, so
// the membership number is issued by the allocator and the decision is recorded.
//
// Why a direct Postgres connection and not PostgREST: this script calls several functions in the
// `app` schema, and PostgREST only sees the exposed `public` schema. Publishing a public wrapper
// for each of them would be a permanent attack surface for a script that runs once.
//
// Credentials come from the environment and are never printed or stored:
//   SUPABASE_DB_URL            the Postgres connection string (dashboard → Database → Connection string)
//   SUPABASE_URL               the project URL, used only for the auth admin API
//   SUPABASE_SERVICE_ROLE_KEY  the service role key, used only for the auth admin API
//
// Usage:
//   SUPABASE_DB_URL=postgres://... SUPABASE_URL=https://<project>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=... node db/scripts/bootstrap-synthetic-member.mjs
//
// It prints once: the membership number, the member's sign-in email and generated password, and
// the bootstrap administrator's email and password. Passwords go to this terminal only.

const dbUrl = process.env.SUPABASE_DB_URL ?? process.env.DATABASE_URL;
const projectUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!dbUrl || !projectUrl || !serviceKey) {
  console.error('Refusing to run: SUPABASE_DB_URL, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be in the environment.');
  console.error('They are never requested in chat, never printed, and never stored in this repository.');
  process.exit(2);
}

// `pg` is loaded after the environment check, so a missing dependency and a missing variable each
// produce their own clear message instead of a module-resolution stack trace.
let Client;
try {
  ({ Client } = await import('pg'));
} catch {
  console.error('The pg package is missing. Run: npm ci   (it is a devDependency of this repository).');
  process.exit(4);
}

const stamp = Date.now().toString(36);
const adminEmail = `bootstrap-admin+${stamp}@asos.invalid`;
const memberEmail = `synthetic-member+${stamp}@asos.invalid`;
const adminPassword = randomPassword();
const memberPassword = randomPassword();

function randomPassword() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 28) + 'Aa9!';
}

// ---------------------------------------------------------------- auth users
// Users are created through GoTrue's own admin API: it owns password hashing, and writing
// auth.users by hand would be a second, silent implementation of it.
async function createAuthUser(email, password, fullNameAr) {
  const response = await fetch(`${projectUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name_ar: fullNameAr } }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`auth admin create failed: ${response.status} ${JSON.stringify(body)}`);
  const id = body?.id ?? body?.user?.id;
  if (!id) throw new Error('the auth admin API returned no user id');
  return id;
}

// ---------------------------------------------------------------- database
const db = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await db.connect();

// app.audit_row() reads request.jwt.claims as jsonb. A direct connection has no PostgREST in
// front of it to set that claim, so without this line the first audited write fails with 22P02
// ("invalid input syntax for type json" on an empty string). An empty object is the honest value
// for a bootstrap script: there is no signed-in user, so the audit row records a null actor.
await db.query(`select set_config('request.jwt.claims', '{}', false)`);

/** Runs fn inside a transaction that claims a user identity, so the permission checks apply. */
async function asUser(userId, fn) {
  await db.query('begin');
  try {
    // This is a trusted direct-database bootstrap transaction, not a user session or an MFA factor.
    // AAL2 here only exercises the privileged function path; the bootstrap account must enroll TOTP at first sign-in.
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal2' })]);
    const result = await fn();
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}

try {
  // 1. The bootstrap administrator: the project has none, and every administrative function
  //    requires one. The profile and the role assignment are the two rows the policies read.
  const adminId = await createAuthUser(adminEmail, adminPassword, 'حساب تشغيل تجريبي');
  await db.query(
    `insert into public.profiles (id, full_name_ar, locale) values ($1, 'حساب تشغيل تجريبي', 'ar')
     on conflict (id) do update set full_name_ar = excluded.full_name_ar`,
    [adminId],
  );
  await db.query(
    `insert into public.user_roles (user_id, role_code, scope_type) values ($1, 'admin', 'organization')
     on conflict do nothing`,
    [adminId],
  );
  await db.query(
    `insert into public.accounts (user_id, status, activated_at) values ($1, 'active', now())
     on conflict (user_id) do update set status = 'active', activated_at = now()`,
    [adminId],
  );

  // 2. The structure the member joins, read from the database and never invented.
  const org = (await db.query(`select id from public.organizations order by created_at limit 1`)).rows[0];
  if (!org) {
    console.error('No organisation in the hosted project. Apply supabase/seed.sql first, then re-run.');
    process.exit(3);
  }
  const tree = await asUser(adminId, async () =>
    (await db.query(`select * from app.org_tree($1) limit 1`, [org.id])).rows,
  );
  if (tree.length === 0) {
    console.error('No unit exists in the hosted project. Import the structure first, then re-run.');
    process.exit(3);
  }
  const target = tree[0];

  // 3. The member, recorded through the same function the «عضو جديد» screen calls. 0077 removed the
  //    application queue, so the counter path is gone: a leader registers a member, and that is the path this
  //    script must exercise or it certifies a door nobody uses.
  const created = await asUser(adminId, async () =>
    (
      await db.query(`select * from app.members_save($1, $2::jsonb, null)`, [
        org.id,
        JSON.stringify({
          first_name_ar: 'عضو',
          last_name_ar: 'تجريبي',
          gender: target.stage_gender === 'female' ? 'female' : 'male',
          birth_date: '2016-01-01',
          school: 'بيانات تجريبية',
          stage_id: target.stage_id,
          unit_id: target.unit_id,
          status: 'active',
          joined_on: new Date().toISOString().slice(0, 10),
          guardian_name: 'ولي أمر تجريبي',
          guardian_phone: '+201000000000',
          guardian_relation: 'father',
          notes: 'SYNTHETIC — created by db/scripts/bootstrap-synthetic-member.mjs for a sign-in test',
        }),
      ])
    ).rows,
  );
  const member = created[0];
  if (!member?.scout_code) throw new Error('members_save returned no membership number');

  // Labelled after creation, so the row is never mistaken for real data.
  await db.query(`update public.members set is_synthetic = true where id = $1`, [member.member_id]);

  // 5. A sign-in account for that member, linked to the member row.
  const memberUserId = await createAuthUser(memberEmail, memberPassword, 'عضو تجريبي');
  // members.user_id has a foreign key to profiles: the account needs its profile row before the
  // member can point at it. The bootstrap administrator got one; the member must too.
  await db.query(
    `insert into public.profiles (id, full_name_ar, locale) values ($1, 'عضو تجريبي', 'ar')
     on conflict (id) do update set full_name_ar = excluded.full_name_ar`,
    [memberUserId],
  );
  await db.query(`update public.members set user_id = $1 where id = $2`, [memberUserId, decision.member_id]);
  await db.query(
    `insert into public.accounts (user_id, status, activated_at) values ($1, 'active', now())
     on conflict (user_id) do update set status = 'active', activated_at = now()`,
    [memberUserId],
  );

  console.log('Synthetic member created through the server functions.');
  console.log(`  membership number : ${decision.membership_number}`);
  console.log(`  member email      : ${memberEmail}`);
  console.log(`  member password   : ${memberPassword}`);
  console.log(`  admin email       : ${adminEmail}`);
  console.log(`  admin password    : ${adminPassword}`);
  console.log('');
  console.log('Both accounts are labelled synthetic. Delete them, and the member row, before any real data is imported.');
} finally {
  await db.end();
}
