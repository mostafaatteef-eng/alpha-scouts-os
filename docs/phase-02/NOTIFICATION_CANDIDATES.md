# Phase 02 — what should actually raise a notification (proposal, for review before any writer is built)

**Status:** proposal. Nothing here is implemented. The `notifications` table exists (0007) with RLS and no producer;
this document decides what deserves a row *before* one is written, because a notification that fires on everything is
worse than none — it trains people to ignore the one that mattered.

**Measured at:** `892b7e0`, by reading the functions named in each row. Where a pending condition is stated, the
function that owns it is named; where it is not yet verified, the row says so.

## The rule each candidate has to pass

A notification is worth a row only if **all five** hold:

1. **Something is waiting on a person.** Not "something happened" — something cannot proceed until somebody acts.
2. **That person can act on it**, in this product, through a screen that exists. A notification whose link opens a
   refusal is a bug report, not a notification.
3. **The recipient is inside their own scope.** The notification must not disclose a member outside the recipient's
   `app.member_in_scope` — a notification is a read like any other and RLS-shaped thinking applies to it.
4. **It is not already visible.** If the person opens the screen every morning anyway, a row adds noise, not signal.
5. **It says one thing.** Not a digest, not a summary, not a count of everything. One event, one action, one link.

## Candidates, in the order I would build them

| # | Event | Who is waiting | Proof the state exists | Why it passes the rule |
|---|---|---|---|---|
| 1 | An activity has moved to a step that needs a decision | whoever holds the permission on the next edge of that unit's workflow | `app.transition_activity` + `app.activity_workflow()` (0052) — the workflow is configuration, so the "next step" is data, not a guess | The activity cannot proceed without them; the decision is one click on an existing screen |
| 2 | A badge award is pending approval | the progression approver for that unit | `app.badge_queue(p_unit)` (0156) is gated on `progression.view` **for that unit**, which is exactly the audience | A child waits for a badge; the queue screen already exists and already lists it |
| 3 | Community service hours are awaiting a decision | whoever holds `service.approve` for that unit | `app.service_decide` (0062) checks `service.approve` scoped to the row's unit | Same shape as 2, and the approver is named by the data |
| 4 | A consent answer is missing, outdated or withdrawn for a child | that child's guardian | `app.consent_state_code` (0091) returns `none` / `outdated` / `withdrawn` / `granted`; the new `app.my_child_consents()` (0180) exposes it per child | This is the one that makes the new parent portal useful on the day it ships. The guardian is the only person who can act, and the state is a single code |
| 5 | An invoice has passed its due date with a balance | that child's guardian (and, separately, the finance officer) | `invoices.due_on` + the balance arithmetic in `app.my_child_fees()` (0180) and `app.fees_invoices` (0098) | Two different audiences for the same fact, and they must be two rows with two links — the guardian sees their child, finance sees the ledger |
| 6 | A library loan is overdue | the guardian of the borrower, and the librarian | `app.library_overdue_days` + `app.library_loans_list` (0113) — **pending condition not yet read**, needs checking before build | Overdue is time-based, so it needs a scheduled evaluation, not an event |
| 7 | A transport participant needs a check before a trip | the transport manager for that trip | `app.transport_participant_check(p_participant, p_action)` (0117) — **which actions block a trip is not yet read** | Safety-adjacent, so it clears the bar easily if the state is really blocking |
| 8 | An application was submitted | the membership officer | `app.pending_applications` (0016) | Already a screen; the value is knowing it arrived without opening the screen |
| 9 | A role assignment or delegation is about to expire | the administrator who granted it | `user_roles.expires_on`, `delegations.ends_at` | Prevents a silent loss of authority, which is the failure mode that looks like a bug later |

## What must never raise a notification

* **Anything about a child to another child.** No badge, no rank, no attendance comparison. Ranking children by
  performance is excluded by the owner's own rule, and a notification is a ranking when it says "Yousef earned it".
* **Any private conversation.** The product has no chat outside the approved messaging controls; a notification must
  never become the side channel that bypasses them.
* **A digest of everything.** One row per event per recipient, or nothing.
* **A notification to someone who cannot act.** If the recipient lacks the capability, the row is a refusal waiting
  to happen — the audience is computed from the same permission the screen checks.
* **A notification for an action the system already took.** "Your payment was recorded" is a receipt, and receipts
  belong on the invoice, not in a bell.

## The mechanics this implies (not built)

* One row per (event kind, subject id, recipient) with a unique constraint, so a re-run cannot duplicate it. The
  `notifications` table has no such constraint today.
* A `kind` that is a closed set, not free text, so the screen can render a label and a link per kind without parsing
  a payload.
* A deep link per kind, to a route that exists.
* Read state per recipient (the table already has `read_at`), and no unread count anywhere that ranks people.

## Honest limits

* Rows 6 and 7 name functions I have located but whose blocking states I have not read; they are marked as such and
  should not be built until that is checked.
* Nothing here is measured against real traffic. Which of these actually fires often is unknown until there are real
  accounts; the owner's own answer may well be "only 1, 4 and 5".
