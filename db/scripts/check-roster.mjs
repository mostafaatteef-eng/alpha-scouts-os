#!/usr/bin/env node
// Production's roster, measured where production is.
//
// The appointments picker draws from `app.list_people(organisation)`, which returns the active profiles that belong to
// the organisation — through `members`, or through a role held on it, on one of its sections or on a unit inside one.
// Twice today that number was wrong and nothing said so: 0286 narrowed the membership test and the picker went from 3
// to 3 while the roster it is drawn from holds 28. A number that moves is not a number that is right.
//
// So the roster is asserted here, against the live database, not inside a migration: a migration runs on a database
// built from the files, where the roster does not exist, and asserting production's state from there stops every deploy
// (CI run 52527625461).
//
// Usage: node db/scripts/check-roster.mjs      (needs SUPABASE_DB_URL)
// Exit: 0 the roster is what the picker needs · 1 it is not · 2 production could not be read
import { execFileSync } from 'node:child_process';

if (!process.env.SUPABASE_DB_URL) {
  console.log('SKIP  no SUPABASE_DB_URL: the roster can only be measured where production is.');
  process.exit(2);
}

const ask = (sql) => {
  const out = execFileSync('psql', [process.env.SUPABASE_DB_URL, '-At', '-F', '|', '-c', sql], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
};

let rows;
try {
  rows = ask(`
    with org as (select id from organizations order by created_at limit 1)
    select
      (select count(*) from profiles where is_active) as active_profiles,
      (select count(*) from profiles p, org
        where p.is_active
          and (exists (select 1 from members m where m.user_id = p.id and m.organization_id = org.id)
               or exists (select 1 from user_roles ur where ur.user_id = p.id
                    and (ur.scope_type = 'organization'
                         or ur.scope_id in (select id from organizational_sections where organization_id = org.id)
                         or ur.scope_id in (select u.id from units u join organizational_sections s on s.id = u.section_id
                                            where s.organization_id = org.id))))) as appointable,
      (select count(*) from members where user_id is null) as members_without_profile
  `);
} catch (error) {
  console.error('cannot read the roster from the database:', String(error.stderr ?? error).slice(0, 400));
  process.exit(2);
}

const [active, appointable, withoutProfile] = rows[0].split('|').map(Number);
// The floor is the roster after the released test accounts were deleted (2026-12-29): four P4-* accounts went, so the
// roster that must stay appointable is 24. It is a floor, not a target — an imported scout with no profile is not one,
// and that is a product question, not a missing row.
const FLOOR = 24;

console.log(`active profiles: ${active} · appointable in the organisation: ${appointable} · member rows with no profile: ${withoutProfile}`);

// The invariant that matters: the picker answers every active profile. 0286 broke exactly that — 3 of 28 — and the
// number moving in the right direction is not the same as the number being right.
if (appointable !== active) {
  console.error(`FAIL  the picker can appoint ${appointable} of ${active} active profiles: ${active - appointable} are invisible to it`);
  process.exit(1);
}

if (appointable < FLOOR) {
  console.error(`FAIL  the roster holds ${appointable} appointable people; the floor after the test-account deletions is ${FLOOR}`);
  process.exit(1);
}

console.log(`PASS  the picker can appoint ${appointable} of ${active} active profiles`);
