-- 0254_patrol_leader_seat_rechecked.sql — the leader seat is honoured while the scout still holds it, not only when
-- it was granted.
--
-- 0252 puts the patrol's leader in `subunits.leader_member_id` and refuses a seat unless that member is active, in the
-- patrol's unit and in that unit's own stage — but the check runs on the `subunits` row (a trigger on insert and on
-- updates of `leader_member_id` and `unit_id`). Nothing runs when the member's own row changes. So a scout who is moved
-- to another unit, moved to another stage, or set inactive keeps the seat, and `app.my_led_patrol()` keeps answering
-- with that patrol: he would go on writing attendance for scouts he no longer belongs with.
--
-- The parent chose the read-time guard over a trigger that maintains the column, and it is the better of the two: a
-- guard that runs on every read cannot go stale, while a trigger that clears a column depends on every future writer of
-- `members` remembering that this column exists.
--
-- The answer is unchanged for a seat that is still valid: same subunit, same order, same `limit 1`.

begin;

create or replace function app.my_led_patrol()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select s.id
    from subunits s
    join members mb on mb.id = s.leader_member_id
    join units u on u.id = s.unit_id
   where mb.user_id = app.current_user_id()
     and s.is_active
     -- The three facts the seat was granted on, asked again at read time.
     and mb.status = 'active'
     and mb.unit_id = s.unit_id
     and mb.stage_id = u.stage_id
   order by s.created_at
   limit 1
$$;

comment on function app.my_led_patrol() is
  'The patrol the signed-in scout leads, if the seat is still valid: he is active, still in the patrol''s unit, and '
  'still in that unit''s stage. Checked on every read, so a scout moved out of a patrol loses the seat without anyone '
  'having to remember to clear the column (0254).';

revoke all on function app.my_led_patrol() from public;
grant execute on function app.my_led_patrol() to authenticated;

-- The public wrapper calls this function and does not need to change; restated here so a reader of this file sees the
-- whole door rather than half of it.
create or replace function public.my_led_patrol()
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.my_led_patrol() $$;

revoke all on function public.my_led_patrol() from public, anon;
grant execute on function public.my_led_patrol() to authenticated;

commit;
