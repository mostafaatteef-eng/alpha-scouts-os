# 0002 — An administrator may create another administrator

**Status:** accepted, 28 December 2026 (owner's decision, relayed by the main agent).

## Decision

`app.admin_create_account` checks one permission, `app.has_permission('roles')`, and the `admin` role holds it. Any
administrator may therefore create another administrator, with no second approval and no ceiling on how many. This is
deliberate, not an oversight.

## Why

The organisation has one administrator. A second approval step would be theatre: the person approving would be the same
person, and the step would be clicked through without reading. Adding a role that exists only to approve would create a
second account with the same trust and a longer path to the same result.

## Condition

The acceptance holds only while the action is visible. Account creation wrote no audit row when this was decided —
`admin_create_account` left nothing in `audit_log` or `audit_events`, for any account ever created. 0187 attaches the
existing audit trigger to `staff_accounts` and `user_roles`, so each creation and each role grant now records its actor
and its subject, in the same transaction.

## Open

A row nobody can read is half a control. There is no reader for `audit_log`: no screen, no export, no scheduled review.
Who reviews the audit log, and where, is an open item. This ADR records the decision to allow the action, not that the
review exists.

## Alternatives considered

- **Require `config_admin` to grant `admin`.** Rejected: it moves the trust, it does not reduce it, and it would leave the
  only administrator unable to replace their own account.
- **Two-person approval.** Rejected for the reason above; revisit if the organisation grows past two administrators.
