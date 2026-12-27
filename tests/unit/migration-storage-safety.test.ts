import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A migration that touches a Supabase-only schema passes every local check and fails in production.
 *
 * The local database is PGlite: it has no `storage` schema, so a block guarded on `storage` simply does not run, and a
 * statement that deletes from `storage.buckets` never meets `storage.protect_delete()`. `verify-schema` was green while
 * `0122` could not be applied to the real database at all.
 *
 * So the rule is checked on the text: a migration may not delete from a storage table. Policies on `storage.objects`
 * are fine — they are the documented way to scope access — but a delete is a data decision for the Storage API.
 */
const DIR = join(process.cwd(), 'supabase', 'migrations');

describe('migrations and Supabase-only schemas', () => {
  it('never deletes from a storage table', () => {
    const offenders: string[] = [];
    for (const file of readdirSync(DIR).filter((f) => f.endsWith('.sql'))) {
      const sql = readFileSync(join(DIR, file), 'utf8');
      if (/delete\s+from\s+storage\s*\./i.test(sql)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it('never inserts into a storage table either, except the bucket row a migration may own', () => {
    const offenders: string[] = [];
    for (const file of readdirSync(DIR).filter((f) => f.endsWith('.sql'))) {
      const sql = readFileSync(join(DIR, file), 'utf8');
      const inserts = [...sql.matchAll(/insert\s+into\s+storage\s*\.\s*(\w+)/gi)].map((m) => m[1].toLowerCase());
      if (inserts.some((table) => table !== 'buckets')) offenders.push(`${file}:${inserts.join(',')}`);
    }
    expect(offenders).toEqual([]);
  });
});
