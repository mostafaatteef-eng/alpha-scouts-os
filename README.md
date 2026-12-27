# ALPHA SCOUTS OS (ASOS)

Scout organization management system for **Alpha Scouts (Egypt)** — one organization, 300–500 members today, designed for 5,000, bilingual Arabic (RTL) and English, EGP, Africa/Cairo, responsive PWA, four portals (Administration, Leader, Member, Parent), 24 integrated modules, no AI inside the application.

> **Current operational state — 27 December 2026.** The public GitHub Pages application is deployed. The latest confirmed release (main e0c53b8; run 52113898901) passed 60 Vitest files / 445 tests, 1,116 in-process PostgreSQL/RLS checks, 40 application E2E tests, 90 responsive-layout tests, and 4 production smoke tests (desktop and mobile). These checks validate the application bundle and isolated database harness; they do **not** mean the production Supabase schema or membership-sign-in Edge Function is activated. The live Supabase project remains deliberately separate from the new staging workflow.
>
> **Next release gate:** provision a separate Supabase staging project and configure its GitHub environment secrets, then run the TOTP-enabled role matrix. The privileged MFA code in PR #26 is under CI review; backend AAL2 enforcement begins only after migration 0153 is applied. It creates seven temporary synthetic identities and three synthetic members across two sectors. The administrator and finance identities are tested at AAL1, then complete a real Supabase Auth TOTP challenge to reach AAL2; unit/section isolation, guardian/member self-scope and finance least-privilege are then checked. All synthetic rows, identities and factors are cleaned up. See [Staging integration setup](docs/STAGING-TESTS.md). The staging workflow uses a separate preview and apply run, requires the successful preview run ID for the exact commit, and explicitly blocks the known production project.

## Start here

| File | What it is |
|---|---|
| [`AGENTS.md`](AGENTS.md) | The permanent project constitution: the eighteen rules, how they are enforced, the definition of done |
| [`REQUIREMENTS.md`](REQUIREMENTS.md) | Scope, personas, the 24 modules with acceptance criteria, non-functional requirements |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Stack, module boundaries, data model, authorization design, deployment options, scaling |
| [`DECISIONS.md`](DECISIONS.md) | Twenty reversible assumptions, each with rationale and reversal cost — all open for review |
| [`SECURITY.md`](SECURITY.md) | Threat model and controls for a system that holds children's data |
| [`BLOCKERS.md`](BLOCKERS.md) | Honest capability inspection with evidence, and the eleven decisions needed from the owner |
| [`CHANGELOG.md`](CHANGELOG.md) | What changed, per stage |
| [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) | Module-by-module status: 0 of 24 done |
| [`TEST_REPORT.md`](TEST_REPORT.md) | Tests actually run and their results |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Build command, output directory, required variables, rollback, GitHub Pages limits |
| [`docs/AUTH-ACTIVATION.md`](docs/AUTH-ACTIVATION.md) | What activates Google and membership-number sign-in, and what is still unverified |

## Working rules in one line

One persistent project · preserve what is built · private repository under the organization, on the owner's authorization · never claim what is not verified · no fake functionality · synthetic data in development · no secrets or children's data in chat · no paid service without approval · one stable URL · every module integrated with the shared database and permissions · backend authorization, not just hidden buttons · fix errors before the next stage · document assumptions and proceed · never modify the logo.

## Commands

```bash
npm ci             # install from the committed lockfile
npm run dev        # local development on the site root
npm run verify     # typecheck, unit tests, database checks, seed checks, build, secret guard
npm run build      # root-path build (local, tests)
npm run build:pages # GitHub Pages build: VITE_BASE_PATH=/alpha-scouts-os/
npm run db:verify  # schema, constraints and RLS against in-process PostgreSQL
npm run db:seed    # reference data and (with --with-synthetic) development examples
npm run test:supabase:staging # hosted staging integration; requires staging-only environment variables
```

Deployment: see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). The GitHub Actions workflow is
owned by the provider-side agent; this repository ships the build it has to run.
