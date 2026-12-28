# Phase 02 — role matrix, and the gap between his list and the catalogue

**Generated file:** [`ROLE_MATRIX.generated.md`](ROLE_MATRIX.generated.md) — do not edit it by hand.
**Generator:** `node db/scripts/role-matrix.mjs` (builds the database from all 158 migrations plus the seed, then reads
`roles`, `permissions`, `role_permissions`, `scope_type` and `position_definitions`).
**Measured at:** `892b7e0`, on `feat/phase-02-parent-portal`.

## What the catalogue holds today

**15 roles · 245 permissions · 291 grants · 27 modules · 16 positions.**

| Kind | What it is | Where it lives |
|---|---|---|
| **Role** | a permission set an account carries | `roles` + `role_permissions`, assigned in `user_roles` with a scope (`organization` / `section` / `unit` / `activity`) |
| **Position** | a post in the organisation a person is appointed to, with a level and a reporting line | `position_definitions` + `leadership_positions` (start and end dates) |

Two of the fifteen roles are personal portals rather than authority: `member` (3 grants, documents only) and `parent`
(3 grants, documents only). They exist so an account can be routed (`app.my_portal`, 0177), not so it can administer
anything. `admin` is 73 grants across 24 modules; `gsl` 53; `dgsl` 45; `unit_leader` 12; `leader` 28.

## His list against the catalogue

His Phase 02 prompt names eleven job titles. Each one lands somewhere — but not all in the same place, and two land
nowhere.

| His title | In the catalogue as | Verdict |
|---|---|---|
| مدير النظام | role `admin` (73 grants) | ✅ role |
| قائد المجموعة | role `gsl` **and** position `GSL` | ✅ role + post |
| نائب/مساعد قائد المجموعة | role `dgsl` **and** position `DGSL` | ✅ role + post |
| قائد الوحدة | role `unit_leader` **and** position `UL` (level `unit`) | ✅ role + post |
| مسؤول النشاط | role `activity_lead` **and** position `ACT` | ✅ role + post |
| مفوض تنمية القيادات | position `ASC` — **no role** | ⚠️ post only |
| مفوض الحماية والسلامة | role `safety` **and** position `SFH` | ✅ role + post |
| ممثل الشباب | position `YR` — **no role** | ⚠️ post only |
| مسؤول العضوية | role `membership` **and** position `MAC` | ✅ role + post |
| **قائد القطاع** (sector leader) | **nothing** — no role, no position | ❌ gap |
| **قائد الطليعة / السداسية / الرهط** (patrol, six, den leader) | **nothing** — no role, no position | ❌ gap |

The two ⚠️ rows are a deliberate shape, not a defect: a commissioner is appointed to a post, and what they may *do*
comes from the role they also hold. It becomes a defect the moment a commissioner is expected to sign in and find a
workspace of their own, which is exactly what Phase 02 asks for: today `ASC` and `YR` grant an account nothing.

The two ❌ rows are the real finding. A sector leader and a patrol leader are the two levels closest to the children
and they have no representation in the catalogue at all — no permission set, no post, no scope value that names them.
`position_definitions.level` uses `organization` and `unit`; `app.scope_type` has `organization`, `section`, `unit`,
`activity`. A patrol is **inside** a unit, so there is no scope that can name one, which means "a patrol leader sees
their own six" cannot be expressed today — not in the UI and not in RLS.

## What that implies for Phase 02

1. **The two gap titles are a data-model question before they are a screen.** Adding a `patrol` scope (and a
   `patrol_leader` position at that level) is a migration that every scoped read has to respect. Building a "patrol
   leader portal" on top of `unit` scope would show a patrol leader the whole unit and call it personalisation.
2. **The two post-only titles need a role, or need their post to carry grants.** The product's own rule is that a
   link a person cannot use is not shown — so an `ASC` holder currently signs in to an empty shell unless an
   administrator also gives them `programme` or `members`. That is a decision for the owner, not a bug to patch.
3. **Scope is where the personalisation actually lives.** The matrix proves the codes; only the scope proves that two
   accounts with the same code see different rows. That is what the per-role checks have to assert, and what this
   increment does for one portal (`my_children`, `my_child_consents`, `my_child_fees` — no member id in the
   signature, so the scope cannot be argued with).

## Honest limits

* The matrix is generated from the migrations and the seed. It says what the catalogue **can** grant, not what any
  real account holds — the seeded database has no accounts, so the "assignments limited to a scope" count is zero.
* It does not prove any screen exists for a role. Screens are `src/app/portals.ts`; a role with 73 grants and no
  route is still a role that cannot work.
* The mapping above was made against the titles visible in the prompt as it reached this agent; the message was
  truncated in transit. If the full list names more titles, they are not covered here.
