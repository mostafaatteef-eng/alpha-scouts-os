-- 0399 — an appointment that has ended, or has not started, does not grant its unit.
--
-- `app.can_access_unit` read a `leadership_positions` row and checked only `ends_on`. Two rows passed that it should
-- not: one whose `ended_at` is set — the appointment was ended, and `has_permission` and `account_roles` both refuse it
-- — and one whose `starts_on` is in the future, which granted the unit before the post began. The same function also
-- read `user_roles` without its `expires_on`, so an expired assignment kept the unit too.
--
-- The rule the rest of the product uses is one rule, and this function now asks it: the post is live when it has not
-- been ended, it has started, and it has not passed its last day. Cairo's date, as everywhere else.

begin;

create or replace function app.can_access_unit(p_unit uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app as $$
  select app.is_admin() or exists (
    select 1 from public.user_roles ur
    where ur.user_id = app.current_user_id()
      and ur.scope_type = 'unit' and ur.scope_id = p_unit
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
  ) or exists (
    select 1 from public.leadership_positions lp
    where lp.unit_id = p_unit and lp.user_id = app.current_user_id()
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
  )
$$;

comment on function app.can_access_unit(uuid) is
  'Whether the caller holds this unit: an administrator, a live unit assignment, or a post that has started, has not '
  'ended and has not passed its last day (0399).';

revoke all on function app.can_access_unit(uuid) from public, anon;
grant execute on function app.can_access_unit(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0399', 'an_ended_post_stops_granting_its_unit', 'asos-agent')
on conflict (version) do nothing;

commit;
