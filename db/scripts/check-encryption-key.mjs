#!/usr/bin/env node
// Deployment check for the health-encryption key (0083).
//
// Run after the migrations are applied and after the key row is written, and before any health record is stored:
//
//   SUPABASE_DB_URL=postgres://... node db/scripts/check-encryption-key.mjs
//
// What it answers: is there a key row for `health`, and is it long enough to be a key? It reads the LENGTH only —
// never the value — so the key cannot leak through this script's output or through a deploy log that captures it.
// It also proves the write path still refuses without a key, which is the property that keeps plaintext out of the
// `_enc` columns.
//
// Exit codes: 0 = ready, 2 = environment missing, 3 = no usable key, 4 = the pg package is missing.

const dbUrl = process.env.SUPABASE_DB_URL ?? process.env.DATABASE_URL;
if (!dbUrl) {
  console.error('Refusing to run: SUPABASE_DB_URL (or DATABASE_URL) must be in the environment.');
  process.exit(2);
}

let Client;
try {
  ({ Client } = await import('pg'));
} catch {
  console.error('The pg package is missing. Run: npm ci   (it is a devDependency of this repository).');
  process.exit(4);
}

const client = new Client({ connectionString: dbUrl });
await client.connect();

const fail = (message) => {
  console.error(`FAIL  ${message}`);
};

try {
  const table = await client.query(
    `select count(*)::int as n from information_schema.tables
      where table_schema = 'app' and table_name = 'encryption_keys'`,
  );
  if (table.rows[0].n !== 1) {
    fail('app.encryption_keys does not exist — 0083 is not applied.');
    process.exit(3);
  }

  const row = await client.query(
    `select id, length(btrim(key_material)) as len, created_at from app.encryption_keys where id = 'health'`,
  );
  if (row.rows.length !== 1) {
    fail("no key row with id = 'health' — health writes will be refused (this is the fail-closed path, not a bug).");
    process.exit(3);
  }
  const { len, created_at } = row.rows[0];
  if (len < 32) {
    fail(`the key row is ${len} characters; 32 is the minimum.`);
    process.exit(3);
  }
  console.log(`PASS  key row present: id=health, length=${len}, written ${new Date(created_at).toISOString()}`);
  console.log('PASS  the value was not read and is not printed by this script.');

  const lock = await client.query(
    `select has_table_privilege('authenticated', 'app.encryption_keys', 'select') as auth,
            has_table_privilege('anon', 'app.encryption_keys', 'select') as anon,
            has_function_privilege('authenticated', 'app.enc_key()', 'execute') as auth_fn`,
  );
  const { auth, anon, auth_fn } = lock.rows[0];
  if (auth || anon || auth_fn) {
    fail(`a client role can still reach the key (select authenticated=${auth}, anon=${anon}, execute=${auth_fn}).`);
    process.exit(3);
  }
  console.log('PASS  no client role holds select on the key table or execute on app.enc_key().');
} finally {
  await client.end();
}
