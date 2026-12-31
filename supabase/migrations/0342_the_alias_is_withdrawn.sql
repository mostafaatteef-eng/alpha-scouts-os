-- 0342_the_alias_is_withdrawn.sql — 0341 was wrong, and the build measured why.
--
-- 0341 kept the old `leader` code alive as an alias carrying قائد الفرقة's grants, to satisfy harness fixtures that
-- still write `leader`. The run on that commit showed the cost: a section-scoped holder of the old code reached another
-- unit's calendar («calendar: another unit's calendar shows nothing» — four leaked rows) and saw 21 units it must not
-- («scope: an account with no service permission gets no units»). The old code is not a harmless synonym: it is a
-- second door with the unit leader's keys. The fixtures are what must change, not the role set.
--
-- So the alias goes. This refuses rather than orphans: if anything still assigns the code, it stops.

begin;

do $$
declare n_assign int; n_pos int;
begin
  select count(*) into n_assign from public.user_roles where role_code = 'leader';
  select count(*) into n_pos from public.position_definitions where role_code = 'leader';
  if n_assign <> 0 or n_pos <> 0 then
    raise exception 'refusing to drop the alias: % assignments, % positions still name it', n_assign, n_pos
      using errcode = '55000';
  end if;
end $$;

delete from public.role_permissions where role_code = 'leader';
delete from public.roles where code = 'leader';

do $$
begin
  if exists (select 1 from public.roles where code = 'leader') then
    raise exception 'the alias survived the delete' using errcode = '55000';
  end if;
  if (select count(*) from public.roles where code = 'unit_leader') <> 1 then
    raise exception 'the unit leader level is missing' using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0342', 'alias_withdrawn', 'asos-agent')
on conflict (version) do nothing;

commit;
