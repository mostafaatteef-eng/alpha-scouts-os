# RACI engine — design record (not yet built)

**Status:** NOT IMPLEMENTED. This file records the decisions the matrix file forces, so the build
starts from a settled design instead of re-deriving it. Nothing here is a claim that the engine
exists.

## What the owner's file contains

`Alpha_Scouts_RACI_2027.xlsx`, six sheets. 184 tasks, 14 domains, 16 role codes, 825 rows in the
`Import` sheet with the columns `task_id | role_code | raci_type | assignment_scope | status`. Every
row is `DRAFT`; scopes are `ROLE` (813) or `ACTIVITY_CONTEXT` (12). No task lacks exactly one
accountable, no task lacks an R, no role code is unknown, no RACI type is invalid.

## Decisions the engine must encode

1. **Sixteen codes, not fifteen.** The fifteen positions plus `ACT`, the activity responsible. `ACT`
   is not a position: it is a temporary assignment to one activity. It carries
   `is_contextual = true` and cannot be appointed as a standing position.
2. **A role may be both R and A on the same task.** Twenty-two rows do this on purpose
   (GOV-11/GSL, PRG-05/UL, SFH-10..12/SFH and ACT, MED-08/COM, YTH-02..12/YR, UNT-01..12/UL). The
   uniqueness rule is therefore *one accountable per task*, and *no duplicate (task, role, raci)*
   pair — not "one row per task and role".
3. **`ALL` and `COORD` are scope rules, not roles.** In `RACI_Source`, `ALL` means everyone inside
   the task's scope and `COORD` means every coordinator — neither is a role code and neither becomes
   an assignment row. They resolve to a scope predicate at read time.
4. **`A/R` in the source is one row with both flags**, not two rows.
5. **Publication freezes a version.** A published version is read-only; an edit creates a new
   version with its own date, and the old one stays readable. No `update` on published rows — a
   trigger refuses it, not a convention.
6. **Approval is audited**: who published, when, and which version. This goes to `audit_events`
   with `security_classification = 'confidential'`.
7. **A RACI assignment is not access.** Being R or A on a task grants no permission on any record.
   Access still comes only from `user_roles`, `permission_overrides` and `delegations` through
   `app.has_permission`.

## Schema sketch

```
raci_versions(id, organization_id, version int, status draft|published|superseded,
              published_by uuid, published_at timestamptz, notes, unique(organization_id, version))
raci_tasks(id, version_id, task_id text, domain text, title_ar, title_en,
           unique(version_id, task_id))
raci_assignments(id, version_id, task_id, role_code, raci_type, assignment_scope,
                 unique(version_id, task_id, role_code, raci_type))
raci_scope_rules(id, version_id, task_id, rule text)   -- ALL / COORD, resolved at read time
```

Validation runs inside the database at publish time, not in the importer: exactly one accountable
per task, at least one R per task, every role code present in `position_definitions` (or
`is_contextual`), no duplicate assignment, and no published-version mutation.

## Import path

The `Import` sheet is the input contract. The importer parses, validates against the same rules,
and writes either a whole version or nothing — it never repairs a broken file silently, and it never
publishes. Publication is a separate, audited call.
