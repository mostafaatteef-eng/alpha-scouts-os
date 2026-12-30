-- 0326 - the compose screen offers the guardians as an audience.
--
-- 0325 taught the server to accept a broadcast addressed to `guardians`; without a row from `app.messaging_audiences`
-- the screen that sends one could never name it, because the picker is built from that function and from nothing else.
-- The row is offered only to an account the server would actually allow to use it (organisation scope, 0325), so a
-- leader who cannot address the guardians never sees the option.
--
-- The assertion checks the shape this migration produced - the function's own definition - not any row in production.

begin;

create or replace function app.messaging_audiences(p_organization uuid)
returns table(kind text, target_id uuid, label_ar text, allowed boolean)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select 'leadership'::text, null::uuid, null::text, app.can_broadcast_to('leadership', null)
  union all
  -- Every guardian of the organisation. The label is the screen's, in the words the product uses for them.
  select 'guardians', null::uuid, 'كل أولياء الأمور'::text, app.can_broadcast_to('guardians', null)
  union all
  select 'section', s.id, s.name_ar, app.can_broadcast_to('section', s.id)
    from public.organizational_sections s
   where s.organization_id = p_organization
  union all
  select 'unit', u.id, u.name_ar, app.can_broadcast_to('unit', u.id)
    from public.units u
    join public.organizational_sections s on s.id = u.section_id
   where s.organization_id = p_organization and u.is_active
$$;

revoke all on function app.messaging_audiences(uuid) from public;
grant execute on function app.messaging_audiences(uuid) to authenticated;

do $$
declare
  v_def text := pg_get_functiondef('app.messaging_audiences(uuid)'::regprocedure);
begin
  if strpos(v_def, '''guardians''') = 0 then
    raise exception 'messaging_audiences does not offer the guardians audience';
  end if;
  if strpos(v_def, 'can_broadcast_to(''guardians'', null)') = 0 then
    raise exception 'the guardians row is not gated by the same permission the send checks';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0326', 'guardian_audience_in_the_picker', 'asos-agent', now())
on conflict (version) do nothing;

commit;
