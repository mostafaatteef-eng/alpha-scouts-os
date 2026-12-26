import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';

const db = new PGlite();
await db.exec(await readFile('db/test-support/00-auth-shim.sql', 'utf8'));
console.log('shim ok');
const files = (await readdir('db/migrations')).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) {
  const t = Date.now();
  try {
    await db.exec(await readFile('db/migrations/' + f, 'utf8'));
    console.log('ok', f, Date.now() - t + 'ms');
  } catch (e) {
    console.log('ERR', f, e.message.slice(0, 300));
    process.exit(1);
  }
}
const t = await db.query("select count(*)::int n from pg_tables where schemaname='public'");
console.log('tables:', t.rows[0].n);
process.exit(0);
