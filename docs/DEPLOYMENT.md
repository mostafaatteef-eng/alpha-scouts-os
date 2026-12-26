# Deployment

Target: **GitHub Pages**, served from the repository `mostafaatteef-eng/alpha-scouts-os`
at **https://mostafaatteef-eng.github.io/alpha-scouts-os/**.

The workflow file is owned by the agent that owns the provider. This document is the
contract that workflow has to satisfy; it does not add a second workflow.

## What the build needs

| Setting | Value |
| --- | --- |
| Node | 22 (`.nvmrc`, and `engines.node >= 22` in `package.json`) |
| Install | `npm ci` (a real `package-lock.json` is committed for this) |
| Build command | `npm run build:pages` |
| Output directory | `dist` |
| Base path | `/alpha-scouts-os/`, passed as `VITE_BASE_PATH` |

`npm run build:pages` is `VITE_BASE_PATH=/alpha-scouts-os/ npm run build`. The base is an
environment value, not a constant: a local build and the test server use `/`, and the
Pages build uses the sub-path. Hardcoding either one breaks the other.

A plain `npm run build` (no `VITE_BASE_PATH`) produces a root-path build, which is what
local development and the Playwright run use.

## Environment variables

Set these in the build environment (repository variables, or the workflow's `env:`).
They are public values by design and end up in the browser bundle.

| Variable | Required | Value |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | yes | `https://stuqksfglmttcgidjbhs.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | yes | the project's anon (publishable) key |
| `VITE_BASE_PATH` | yes, Pages only | `/alpha-scouts-os/` |
| `VITE_APP_ENV` | optional | `production` |
| `VITE_DEFAULT_LOCALE` | optional | `ar` |

Never place the `service_role` key, the database password, or the Google client secret in
any `VITE_*` variable: Vite inlines them into the bundle. `node scripts/check-bundle.mjs`
runs as part of the build and fails it if a secret-shaped value or a non-anon JWT reaches
`dist`. It is a guard, not a substitute for keeping the value out.

## Routing on Pages

The application uses a **hash router** (`createHashRouter`): every route lives after `#`
(`/#/admin/organization`). GitHub Pages never sees the route, so a refresh or a deep link
cannot 404. No rewrite rule is needed and none is shipped.

The build still writes `dist/404.html` as a copy of the shell. Pages serves it for an
unknown path, so the day routing moves to the History API the deploy keeps working.
`dist/.nojekyll` is also written, so Pages does not run Jekyll over the output.

## Sign-in on the Pages URL

Supabase Auth must allow the deployed origin. In the Supabase dashboard, Authentication →
URL Configuration:

- **Site URL**: `https://mostafaatteef-eng.github.io/alpha-scouts-os/`
- **Redirect URLs**: add the same URL (and keep `http://localhost:5173` for local work).

The client is configured with the **PKCE** flow (`src/core/supabase/client.ts`). That is a
deliberate choice: the implicit flow returns its tokens in the URL fragment
(`#access_token=...`), and this application's router reads the fragment as a route, so the
two would collide. PKCE returns `?code=` instead, which the router ignores and the
Supabase client consumes.

Google sign-in still needs one human to complete a consent screen; that is not something a
build or a test can do for you.

## Rollback

1. Re-run the Pages workflow on the last commit that worked (Actions → the workflow →
   *Re-run all jobs* on that commit). Pages keeps the previous deployment until the new
   one succeeds.
2. If the bad state is already published, revert the commit on `main` and let the workflow
   publish the reverted tree. Do not hand-edit the published files: the next deploy
   overwrites them.
3. A build that fails `check-bundle` publishes nothing, which is the intended failure mode.

## Response headers

GitHub Pages does not let a repository set custom response headers. The CSP, HSTS and
`X-Content-Type-Options` headers that were prepared for a host with header support are not
applied here, and the live site runs without them. If those headers become a requirement,
that is a hosting decision, not a repository change.

## Data policy for this URL

The public URL carries the foundation and authentication only, and it points at the real
Supabase project with **synthetic data only**. No real member, guardian or child data is
imported there until the owner approves the privacy and safeguarding policies
(BLOCKERS.md). The interface states this: the portal pages say the build is the foundation
and authentication, and every synthetic row is labelled.

## After a deploy, check

1. The URL loads and shows the Arabic RTL shell.
2. `/#/login` shows the sign-in screen, and the Google button is enabled (it is disabled
   only when `VITE_SUPABASE_URL` / anon key are missing from the build).
3. `/#/admin/organization` says either "sign-in required" or "no organisation record" —
   never a chart it invented.
4. A hard refresh on `/#/admin` keeps working (hash routing).
5. The browser console shows no failed request to a missing asset under the sub-path.
