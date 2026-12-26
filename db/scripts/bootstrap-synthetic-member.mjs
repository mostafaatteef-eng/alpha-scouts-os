#!/usr/bin/env node
// Creates ONE clearly-labelled synthetic member in the hosted project, through the
// legitimate path: an application recorded by an administrator, then approved by the server
// function, so the membership number is issued by the allocator and the decision is recorded.
// It also provisions the bootstrap administrator, because the project has none yet and every
// administrative function requires one.
//
// The service role key is read from the environment and never written anywhere. This script
// refuses to run without it, and it never prints the key.
//
// Usage:
//   SUPABASE_URL=https://<project>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=... \
//   node db/scripts/bootstrap-synthetic-member.mjs
//
// It prints, once: the membership number, the member's sign-in email, the generated member
// password, and the bootstrap administrator's email and password. Passwords go to this
// terminal only; they are not stored in the repository or in a log file.

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error('Refusing to run: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be in the environment.');
  console.error('The service role key is never requested in chat and never stored in this repository.');
  process.exit(2);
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

const serviceHeaders = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
};

async function api(path, init = {}) {
  const response = await fetch(`${url}${path}`, { ...init, headers: { ...serviceHeaders, ...(init.headers ?? {}) } });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
  }
  return body;
}

async function createUser(email, password, fullNameAr) {
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name_ar: fullNameAr } }),
  });
  const id = created?.id ?? created?.user?.id;
  if (!id) throw new Error('the auth admin API returned no user id');
  // The profile row is what every policy reads; it is created once, with the service role.
  await api('/rest/v1/profiles', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ id, full_name_ar: fullNameAr, locale: 'ar' }),
  });
  return id;
}

async function signIn(email, password) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`sign-in failed for ${email}: ${response.status}`);
  return (await response.json()).access_token;
}

async function asUser(token, path, init = {}) {
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${path} -> ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

// 1. The bootstrap administrator.
const adminId = await createUser(adminEmail, adminPassword, 'حساب تشغيل تجريبي');
await api('/rest/v1/user_roles', {
  method: 'POST',
  body: JSON.stringify({ user_id: adminId, role_code: 'admin', scope_type: 'organization' }),
});
await api('/rest/v1/accounts', {
  method: 'POST',
  headers: { Prefer: 'resolution=merge-duplicates' },
  body: JSON.stringify({ user_id: adminId, status: 'active', activated_at: new Date().toISOString() }),
});
const adminToken = await signIn(adminEmail, adminPassword);

// 2. The structure the member joins. Taken from the database, never invented.
const orgs = await api('/rest/v1/organizations?select=id,code&limit=1');
if (!orgs.length) {
  console.error('No organisation in the hosted project. Apply supabase/seed.sql first (the nine stages), then re-run.');
  process.exit(3);
}
const orgId = orgs[0].id;
const tree = await asUser(adminToken, '/rest/v1/rpc/org_tree', {
  method: 'POST',
  body: JSON.stringify({ p_organization: orgId }),
});
if (!Array.isArray(tree) || tree.length === 0) {
  console.error('No unit exists in the hosted project. Import the structure first, then re-run.');
  process.exit(3);
}
const target = tree[0];

// 3. The application, recorded by the administrator (the counter path).
const [application] = await asUser(adminToken, '/rest/v1/rpc/submit_application', {
  method: 'POST',
  body: JSON.stringify({
    p_organization: orgId,
    p_payload: {
      first_name_ar: 'عضو',
      last_name_ar: 'تجريبي',
      gender: target.stage_gender === 'female' ? 'female' : 'male',
      birth_date: '2016-01-01',
      school: 'بيانات تجريبية',
      requested_stage_id: target.stage_id,
      requested_unit_id: target.unit_id,
      guardian_name: 'ولي أمر تجريبي',
      guardian_phone: '+201000000000',
      guardian_relation: 'father',
      source: 'counter',
      notes: 'SYNTHETIC — created by db/scripts/bootstrap-synthetic-member.mjs for a sign-in test',
    },
  }),
});

// Mark the application synthetic before approval, so the member inherits the label.
await api(`/rest/v1/applications?id=eq.${application.application_id}`, {
  method: 'PATCH',
  body: JSON.stringify({ is_synthetic: true }),
});

// 4. The decision, through the server function: it issues the number and records who and why.
const [decision] = await asUser(adminToken, '/rest/v1/rpc/decide_application', {
  method: 'POST',
  body: JSON.stringify({
    p_application: application.application_id,
    p_decision: 'approved',
    p_reason: 'SYNTHETIC test member: created to verify membership-number sign-in',
  }),
});
if (!decision?.membership_number) throw new Error('the approval returned no membership number');

// 5. A sign-in account for that member, linked to the member row.
const memberUserId = await createUser(memberEmail, memberPassword, 'عضو تجريبي');
await api(`/rest/v1/members?id=eq.${decision.member_id}`, {
  method: 'PATCH',
  body: JSON.stringify({ user_id: memberUserId }),
});
await api('/rest/v1/accounts', {
  method: 'POST',
  headers: { Prefer: 'resolution=merge-duplicates' },
  body: JSON.stringify({ user_id: memberUserId, status: 'active', activated_at: new Date().toISOString() }),
});

console.log('Synthetic member created through the server functions.');
console.log(`  membership number : ${decision.membership_number}`);
console.log(`  member email      : ${memberEmail}`);
console.log(`  member password   : ${memberPassword}`);
console.log(`  admin email       : ${adminEmail}`);
console.log(`  admin password    : ${adminPassword}`);
console.log('');
console.log('Both accounts are labelled synthetic. Delete them, and the member row, before any real data is imported.');
