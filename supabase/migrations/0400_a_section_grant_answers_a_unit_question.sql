-- 0400 — a grant at a section answers a question asked about one of its units.
--
-- The read helpers expand a scope to its units (0343/0344, `app.my_permitted_units`): a post or an assignment at a
-- section lists the units under it. `app.has_permission(perm, unit)` did not: it matched an exact scope id or an
-- organisation grant, so a section-level post saw rows in the lists and was then refused by the write path —
-- `create_meeting`, `unit_meetings`, `meeting_register`, `my_plan_units`. Reading and writing disagreed about the same
-- person and the same unit.
--
-- The two grant branches of the resolver now expand a section to the units in it, which is the rule the readers already
-- use. Overrides and delegations are left exactly as they were: an override names a scope deliberately, and widening it
-- would be a different decision from this one.

begin;

do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.has_permission(text, uuid)'::regprocedure) into v_src;

  -- A role assignment at a section covers the units in that section.
  v_src := replace(v_src,
    'and (ur.scope_type = ''organization'' or p_scope is null or ur.scope_id = p_scope)',
    'and (ur.scope_type = ''organization'' or p_scope is null or ur.scope_id = p_scope'
    ' or (ur.scope_type = ''section'' and exists (select 1 from public.units su where su.id = p_scope and su.section_id = ur.scope_id)))');

  -- A post at a section covers the units in that section, exactly as the read helpers already treat it.
  v_src := replace(v_src,
    'or (lp.section_id is not null and lp.section_id = p_scope)',
    'or (lp.section_id is not null and lp.section_id = p_scope)'
    ' or (lp.section_id is not null and exists (select 1 from public.units su where su.id = p_scope and su.section_id = lp.section_id))');

  execute v_src;
end $migrate$;

comment on function app.has_permission(text, uuid) is
  'Central permission resolver. A grant at a section answers a question asked about a unit in that section, which is '
  'what the read helpers already do (0400).';

revoke all on function app.has_permission(text, uuid) from public, anon;
grant execute on function app.has_permission(text, uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0400', 'a_section_grant_answers_a_unit_question', 'asos-agent')
on conflict (version) do nothing;

commit;
