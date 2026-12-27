# Supabase staging integration tests

## Purpose

This workflow tests the deployed Supabase platform and GoTrue authentication with temporary synthetic accounts. It is separate from GitHub Pages production deployment and refuses the known production Supabase project ref.

It creates seven temporary identities:

| Identity | Scope | Expected access |
|---|---|---|
| Administrator | Organization | All three synthetic test members after TOTP/AAL2; denied at AAL1 |
| Leader A | Unit A only | Member A only |
| Leader B | Unit A, second unit | Member B only |
| Section leader A | Sector A | Members A and B, never member C in sector B |
| Member | Own linked member row | Self only; member portal |
| Guardian | Own linked child | Child A only |
| Finance | Organization finance role | Finance permission after TOTP/AAL2; no member registry access; denied at AAL1 |

Three synthetic members are created through `app.members_save` in two development-only sectors: two units in sector A and one unit in sector B, from `supabase/seed/dev-synthetic.sql`. The synthetic administrator and finance accounts first receive an AAL1 password session; the script confirms their privileged permissions are denied, enrolls a Supabase Auth TOTP factor, completes a real challenge, and confirms the session reaches AAL2. The other roles remain at AAL1 and retain only their normal scope. All records carry a unique `ASOS_STAGING_*` marker and are deleted after the test. Auth identities (and their TOTP factors) are removed in the cleanup block. Passwords, TOTP secrets and tokens are never printed.

The test also calls the deployed `membership-signin` Edge Function and verifies that:
- a valid membership number and password produce a real Supabase session;
- an unknown membership number and a wrong password produce the same generic response;
- the resulting session retains the member's RLS scope.

## Required one-time setup

The connected GitHub and Supabase tools in this workspace do not expose Supabase project creation or environment-secret administration. Therefore, this workflow is intentionally dormant until the owner creates a separate staging project and configures its secrets.

1. Create a **separate Supabase staging project** on the free tier. Do not reuse the production project.
2. In GitHub, open the repository Settings → Environments and create an environment named `supabase-staging`.
3. Add the following secrets to that environment (not to source files and never to chat):

| Secret | Value |
|---|---|
| `SUPABASE_STAGING_PROJECT_REF` | The staging project's project ref |
| `SUPABASE_STAGING_URL` | `https://<staging-project-ref>.supabase.co` |
| `SUPABASE_STAGING_ANON_KEY` | Staging project's anon/publishable-compatible anon JWT |
| `SUPABASE_STAGING_SERVICE_ROLE_KEY` | Staging project's service-role key |
| `SUPABASE_STAGING_DB_URL` | Staging project's direct PostgreSQL connection URL |
| `SUPABASE_ACCESS_TOKEN` | Supabase personal access token with access to the staging project, used only by the CLI to deploy the Edge Function and set its secrets |

4. Keep production credentials out of this environment. The workflow explicitly blocks production project ref `stuqksfglmttcgidjbhs` in both the workflow and the Node test script.
5. Open Actions → **Supabase staging integration tests** → Run workflow with `confirm_staging=yes` and `apply_migrations=no`. This performs a read-only migration preview and uploads the proposed migration list as an artifact.
6. Review the preview artifact and confirm it contains only the expected migrations.
7. Run the workflow again with `confirm_staging=yes` and `apply_migrations=yes`, and provide the numeric run ID of the successful preview-only run. The workflow verifies that the preview run was successful, made no changes, and used the exact same commit before it permits migration application.

## What the workflow does

1. Validates all staging secrets and rejects the known production project.
2. Reads the current migration history and runs `supabase db push --dry-run`; this stage makes no database changes and uploads the preview artifact.
3. Applies migrations only when a second workflow run explicitly sets `apply_migrations=yes`.
4. Loads the reference seed and development-only synthetic structure.
5. Sets the three Edge Function secrets on the staging project and deploys only `membership-signin`.
6. Runs `npm run test:supabase:staging`.
7. Prints a final migration-history summary.

No GitHub Pages deployment is triggered. No production migration is run. No real member, child, guardian, finance or health data is read or written.

## Local command

With the five `SUPABASE_STAGING_*` values set in a local environment, run:

```bash
npm run test:supabase:staging
```

The Edge Function must already be deployed to that staging project for the membership sign-in checks to pass. The script refuses the production project ref even when invoked locally.
