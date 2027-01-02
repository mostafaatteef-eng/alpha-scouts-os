-- Moving a scout between stages or units is a decision about his record, and the trail kept only where he landed.
--
-- The generic `audit_row` trigger writes the new values of the row it saw. That answers "what does he look like now",
-- not "where was he before", and the question the office actually asks when a placement is disputed is the second one.
-- Nothing in the tree erases earned badges when a stage changes — `member_badges` has no delete path and no trigger on
-- `members` touches it — and that is worth being able to say out loud: the record of the move names both sides, and the
-- badges stay where they were earned.
--
-- The row this writes is additional, not a replacement: the generic update row still exists, and this one names the
-- move in the terms a person uses.

begin;

create or replace function app.audit_member_placement()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_from_stage text;
  v_from_unit text;
  v_to_stage text;
  v_to_unit text;
begin
  if new.stage_id is not distinct from old.stage_id and new.unit_id is not distinct from old.unit_id then
    return new;
  end if;

  select code into v_from_stage from scout_stages where id = old.stage_id;
  select code into v_from_unit from units where id = old.unit_id;
  select code into v_to_stage from scout_stages where id = new.stage_id;
  select code into v_to_unit from units where id = new.unit_id;

  perform app.audit_write(
    'member.placement_changed', 'members', new.id, 'update', 'success',
    jsonb_build_object(
      'stage', jsonb_build_object('from', v_from_stage, 'to', v_to_stage),
      'unit', jsonb_build_object('from', v_from_unit, 'to', v_to_unit)
    ),
    'internal'
  );
  return new;
end $$;

drop trigger if exists members_placement_audit on members;
create trigger members_placement_audit
  after update of stage_id, unit_id on members
  for each row execute function app.audit_member_placement();

insert into supabase_migrations.schema_migrations (version, name)
values ('0414', 'a_move_between_stages_is_recorded_with_both_sides')
on conflict (version) do nothing;

commit;
