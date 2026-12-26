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

## Activation steps that remain

1. Apply migrations to the remote: supabase link --project-ref stuqksfglmttcgidjbhs then supabase db push.
2. Deploy the Edge Function: supabase functions deploy membership-signin.
3. Set function secrets in the dashboard: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
4. Add the production origin to the Auth redirect allow-list when the stable URL exists.
5. Confirm one real Google sign-in in a browser and record it here.

## Why membership sign-in lives in an Edge Function

A database RPC exposed through PostgREST would answer "does this membership number exist?" to anyone holding the public anon key. The resolution runs inside the Edge Function with the service role, and the client receives a session or one generic error.
