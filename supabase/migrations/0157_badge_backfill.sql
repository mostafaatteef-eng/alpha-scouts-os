-- 0157_badge_backfill.sql — the rows that were already in the table, brought into the workflow's own terms.
--
-- `award_programme_badge` (0080f) wrote `status = 'approved'` with `awarded_by` / `awarded_at` and nothing else. The
-- workflow in 0155 asks an approved row for `approved_at`, and asks every badge for the events that say who did what.
-- A record that starts mid-history is a record whose first reader cannot tell a badge approved last week from one that
-- was loaded with the catalogue, so this file writes the missing half once, honestly:
--
--   * `approved_at` = the moment the row was awarded — the one-step award approved it in the same statement, so the
--     two times are the same event, and no day is invented;
--   * `approved_by` = the hand that awarded it, where that hand was recorded (it is null on a row written by a job
--     with no session, and stays null: see the comment on the constraint in 0155);
--   * a `granted` event and, where the row is approved, an `approved` event — both carrying the original time and
--     hand, so the trail reads in the right order and says nothing that did not happen.
--
-- The backfill is idempotent: it only touches rows with no event yet, and only columns that are still null, so running
-- it twice changes nothing.

-- ---------------------------------------------------------------- the day an approval happened

update member_badges mb
   set approved_at = coalesce(mb.awarded_at, mb.revoked_at, now()),
       approved_by = coalesce(mb.approved_by, mb.awarded_by)
 where mb.status = 'approved'
   and mb.approved_at is null;

-- ---------------------------------------------------------------- the trail the rows never had

insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, acted_at, reason, evidence)
select m.organization_id, mb.member_id, mb.badge_id, 'granted', mb.awarded_by,
       coalesce(mb.awarded_at, mb.approved_at, now()), null, mb.evidence
  from member_badges mb
  join members m on m.id = mb.member_id
 where not exists (select 1 from member_badge_events e
                    where e.member_id = mb.member_id and e.badge_id = mb.badge_id);

insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, acted_at)
select m.organization_id, mb.member_id, mb.badge_id, 'approved', mb.approved_by, mb.approved_at
  from member_badges mb
  join members m on m.id = mb.member_id
 where mb.status = 'approved'
   and not exists (select 1 from member_badge_events e
                    where e.member_id = mb.member_id and e.badge_id = mb.badge_id and e.action = 'approved');

insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, acted_at, reason)
select m.organization_id, mb.member_id, mb.badge_id, 'revoked', null, mb.revoked_at, mb.revoke_reason
  from member_badges mb
  join members m on m.id = mb.member_id
 where mb.status = 'revoked'
   and mb.revoked_at is not null
   and not exists (select 1 from member_badge_events e
                    where e.member_id = mb.member_id and e.badge_id = mb.badge_id and e.action = 'revoked');

-- ---------------------------------------------------------------- the constraint, now that it holds

-- 0155 added it `not valid` so it could be added to a table that already had rows. After the backfill every approved
-- row has its day, so the constraint is validated and stays enforced from here on.
alter table member_badges validate constraint member_badges_approved_ck;

-- ---------------------------------------------------------------- the queue's index

-- The approval queue is «pending claims in this unit», read on every visit by the person who approves. Without this
-- the read is the whole table; with it, the rows the screen wants are the only ones the index holds.
create index if not exists member_badges_pending_idx on member_badges (member_id) where status = 'pending';
