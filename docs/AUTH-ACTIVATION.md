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

## Current release status — 2026-12-27

- The public GitHub Pages app is deployed; the last confirmed production smoke run is 52111616200 on commit 0ff356c9. The current main commit e0c53b8 has a newer deployment run in progress.
- Production migration workflow is preview-first and restricted to main. A write run must include the successful preview-only run ID for the exact same commit.
- PR #26 adds TOTP MFA for administrators and finance accounts and a server-side AAL2 gate in migration 0153. It is not merged or applied to production yet.
- Do not treat the UI MFA gate as backend enforcement until migration 0153 is reviewed and applied.

## Activation steps that remain

1. Run .github/workflows/supabase-migrations.yml from main with confirm_production=no; review the pending migration list and dry-run. Only after explicit approval, run again with confirm_production=yes and the successful preview run ID for the exact same commit.
2. After the approved migration apply, deploy the Edge Function: supabase functions deploy membership-signin.
3. Set function secrets in the dashboard: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
4. Add the production origin to the Auth redirect allow-list when the stable URL exists.
5. Confirm one real Google sign-in in a browser and record it here.
6. After migration 0153 is applied, require administrator and finance users to enroll and verify a Supabase Auth TOTP factor before using privileged areas.

## Why membership sign-in lives in an Edge Function

A database RPC exposed through PostgREST would answer "does this membership number exist?" to anyone holding the public anon key. The resolution runs inside the Edge Function with the service role, and the client receives a session or one generic error.
