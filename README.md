# ALPHA SCOUTS OS (ASOS)

Scout organization management system for **Alpha Scouts (Egypt)** — one organization, 300–500 members today, designed for 5,000, bilingual Arabic (RTL) and English, EGP, Africa/Cairo, responsive PWA, four portals (Administration, Leader, Member, Parent), 24 integrated modules, no AI inside the application.

> **Current state: stage 1 complete, stage 2 (organisational module) complete in code, deployment prepared.** The React shell, four portals, the authentication layer and the organisational screen exist; the database schema is verified in-process (97 checks) and the remote project is migrated by the provider-side agent. The site is **not yet published**. `IMPLEMENTATION_STATUS.md` is the truth about what exists.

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
```

Deployment: see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). The GitHub Actions workflow is
owned by the provider-side agent; this repository ships the build it has to run.
