# ALPHA SCOUTS OS (ASOS)

Scout organization management system for **Alpha Scouts (Egypt)** — one organization, 300–500 members today, designed for 5,000, bilingual Arabic (RTL) and English, EGP, Africa/Cairo, responsive PWA, four portals (Administration, Leader, Member, Parent), 24 integrated modules, no AI inside the application.

> **Current operational state — 27 December 2026.** The public GitHub Pages application is deployed. The latest main release (0ff356c) passed 59 Vitest files / 441 tests, 1,088 in-process PostgreSQL/RLS checks, 40 application E2E tests, 81 responsive-layout tests, and 4 post-deployment production smoke tests (desktop and mobile). These checks validate the application bundle and isolated database harness; they do **not** mean the production Supabase schema or membership-sign-in Edge Function is activated. The live Supabase project remains deliberately separate from the new staging workflow.
>
> **Next release gate:** run the manually gated Supabase staging integration workflow after a separate staging project and its GitHub environment secrets are configured. It creates seven temporary synthetic identities (administrator, two unit leaders, section leader, member, guardian and finance) and three synthetic members across two sectors. It verifies real Auth sessions, unit isolation, section boundaries and role-specific access, then cleans up. See [Staging integration setup](docs/STAGING-TESTS.md). Staging migration preview and apply are separate manual runs; the apply run requires a successful preview run ID for the exact same commit. The workflow and script explicitly block the known production project.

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
