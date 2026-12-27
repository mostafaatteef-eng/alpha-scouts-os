# Authentication activation and verification record

Project: alpha-scouts-os · Region: eu-central-1 · URL: https://stuqksfglmttcgidjbhs.supabase.co

## Verified live (no secret used)

| Check | Result |
|---|---|
| GET /auth/v1/health with the anon key | 200 — GoTrue v2.200.0 |
| GET /auth/v1/authorize?provider=google | 302 to accounts.google.com with client_id 986360188478-..., redirect_uri /auth/v1/callback, scope email profile |
| Google client secret | never in this repository or the client bundle; Supabase holds it |
| POST /rest/v1/rpc/resolve_membership_login | 404 — migrations not applied to the remote (deliberate) |
| POST /functions/v1/membership-signin | 404 — not deployed |

## Current status — 2026-12-27

- The public GitHub Pages application is deployed and passes desktop/mobile production smoke tests.
- The production database migration workflow now requires a successful preview-only run ID for the exact same main commit before it can apply changes.
- This does not mean any migration has been applied. The production schema and membership-signin Edge Function remain inactive until the owner reviews and authorizes the workflow.
- MFA is not yet enforced in the application. Do not treat the legacy mfa_factors table as a live MFA control.

## Activation steps that remain

1. Run .github/workflows/supabase-migrations.yml from main with confirm_production=no; inspect the pending migration list and dry-run. A second run must reference the successful preview run ID and use confirm_production=yes only after explicit owner approval.
2. After migrations are reviewed and applied, deploy the Edge Function through the approved production deployment procedure: supabase functions deploy membership-signin.
3. Set function secrets in the dashboard: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
4. Add the production origin to the Auth redirect allow-list when the stable URL exists.
5. Confirm one real Google sign-in in a browser and record it here.

## Why membership sign-in lives in an Edge Function

A database RPC exposed through PostgREST would answer "does this membership number exist?" to anyone holding the public anon key. The resolution runs inside the Edge Function with the service role, and the client receives a session or one generic error.
