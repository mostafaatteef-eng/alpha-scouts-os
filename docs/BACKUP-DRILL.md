# Backup and restore drill

The project is on the Supabase Free plan, which the dashboard states plainly: «Free Plan does not include project
backups». Until 2026-12-29 the production database had no backup of any kind, so the final gate's item «provider restore
unproven» had nothing behind it. Two workflows close that:

- `.github/workflows/db-backup.yml` — nightly at 02:30 UTC plus manual dispatch. Custom-format `pg_dump` over the session
  pooler (the direct host is IPv6-only on this project and GitHub runners have no IPv6), asserts the dump contains the
  required tables and is above a size floor, encrypts with gpg AES256 on the runner, shreds the plaintext in the same
  step, uploads the encrypted artifact for 7 days. It authenticates as `asos_backup`, a read-only role created in
  migration `0279`, because the `postgres` password is not viewable in the dashboard and resetting it would break every
  working connection.
- `.github/workflows/db-restore-drill.yml` — manual and weekly. Pulls the newest successful backup, decrypts it, creates
  the roles the dump grants to, restores into a `postgres:17` service container (never production, never a second
  Supabase project), and compares row counts for eleven tables against production itself, failing on any mismatch.

## Drill record

| Date | Backup run | Dump | Tables in dump | Compared | Result |
| --- | --- | --- | --- | --- | --- |
| 2026-12-29 | 52487492103 | 2,809,325 bytes, encrypted AES256 | 137 | 11 | every count matched |

Counts, production against the restored copy, drill run 52495037785:

| table | production | restored |
| --- | --- | --- |
| members | 45 | 45 |
| certificates | 1 | 1 |
| certificate_templates | 1 | 1 |
| certificate_template_fields | 11 | 11 |
| guardians | 14 | 14 |
| audit_log | 303 | 303 |
| notifications | 7 | 7 |
| member_badges | 5 | 5 |
| invoices | 2 | 2 |
| payments | 1 | 1 |
| subscription_plans | 0 | 0 |

Required tables asserted by `pg_restore --list` before upload: members, certificates, audit_log, notifications,
member_badges.

## Row level security comes back with the data

A restored database that keeps its rows and loses its policies looks healthy and leaks everything, so the drill asserts the
policies too. `scripts/restore-drill-rls.sh` reads `public.members` as `anon` - an identity with no role - and the answer it
wants is a refusal. Drill run 52502092659:

```
restored copy, read as an identity with no role: ERROR:  permission denied for table members
SET (psql exit 1)
the read was refused, which is the policy holding
```

**The refusal is the proof, not an error to work around.** A count of zero would also pass - a policy that returns no rows is
holding too - but «permission denied for table members» is the stronger answer, and the drill records it in those words. Any
count above zero fails the job: a leak is not a warning.

## What the drill tolerates, and why

A bare `postgres:17` image has none of Supabase's extensions, so `CREATE EXTENSION supabase_vault` fails and anything that
lives in that schema fails after it (`vault.secrets` and its policies). Those error lines are filtered out; **any other
error line fails the job**, because a restore that half-succeeded is not a restore. The roles the dump grants to (`anon`,
`authenticated`, `service_role`, `supabase_auth_admin`, `supabase_storage_admin`) are created before the restore for the
same reason: a database with no roles proves nothing about the data.

## Running it by hand

```
gh workflow run db-backup.yml      # take a fresh dump
gh workflow run db-restore-drill.yml
```

The drill needs `SUPABASE_DB_URL` and `BACKUP_PASSPHRASE` as repository secrets. Both live in the vault as well; neither is
in this repository.
