-- 0416 — a unit leader takes in applications; approving them stays where it was.
--
-- The owner's decision, 2 January 2027: «افتح التقديم للقائد وانا اعتمد» — open the admission to the leader, and he
-- approves. So a leader submits and the owner decides. Those are two permissions and only the first one moves.
--
-- What a leader holds after this: `applications.create`, which is what `app.record_admission` has always asked for
-- (0281, restated in 0283 and 0401). What he does not hold, and does not gain here: `applications.view` (the queue is
-- the office's screen), `applications.review` and `applications.approve` (the decision is the owner's). A leader who
-- submits sees the reference his office can quote, and nothing else.
--
-- `assistant_unit_leader` comes along because 0340 gave it the unit leader's grants on purpose: an assistant who could
-- not take in an application his unit leader can would be a role that exists on paper. Every other grant in both roles
-- is untouched, and no gate anywhere is loosened: the routine still decides, with the caller's own identity.
--
-- Measured on production before this file: `unit_leader` held 0 of the four `applications.*` permissions.

begin;

insert into role_permissions (role_code, permission_code)
select r.code, 'applications.create'
  from (values ('unit_leader'), ('assistant_unit_leader')) as r(code)
 where exists (select 1 from permissions where code = 'applications.create')
   and exists (select 1 from roles where code = r.code)
on conflict do nothing;

-- The arithmetic, so the row this file added is not a claim but a count.
do $$
declare
  v_leader int;
  v_assistant int;
  v_decide int;
begin
  select count(*) into v_leader from role_permissions
   where role_code = 'unit_leader' and permission_code = 'applications.create';
  select count(*) into v_assistant from role_permissions
   where role_code = 'assistant_unit_leader' and permission_code = 'applications.create';
  select count(*) into v_decide from role_permissions
   where role_code in ('unit_leader', 'assistant_unit_leader')
     and permission_code in ('applications.review', 'applications.approve');
  if v_leader <> 1 or v_assistant <> 1 then
    raise exception '0416: the grant did not land (unit_leader %, assistant %)', v_leader, v_assistant;
  end if;
  if v_decide <> 0 then
    raise exception '0416: a leader gained a decision permission (% rows) — this file opens submission only', v_decide;
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0416', 'leaders_take_in_applications')
on conflict (version) do nothing;

commit;
