-- 0041_permission_scopes.sql — an activity is a scope, and "held anywhere" becomes an explicit question.
--
-- Two small additions that the scoped permission work needs, kept apart from the function redefinitions in
-- 0042 so each file says one thing.
--
-- 1. `app.scope_type` gains `activity`: the activity lead post is appointed to one activity, and without
--    this value that appointment cannot be expressed at all. Adding an enum value is additive — every
--    existing row keeps its meaning — and no statement here uses the new value.
-- 2. `my_permissions()` is the flat list that cannot tell a unit leader from a group scout leader. It keeps
--    its signature (a deployed client calls it); it is now marked deprecated in the catalogue.

alter type app.scope_type add value if not exists 'activity';

comment on function public.my_permissions() is
  'DEPRECATED: permission codes without their scope, so it cannot tell a unit leader from a group scout leader. Use public.my_permission_scopes() (0042).';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0041', 'permission_scopes', 'asos-agent', now())
on conflict (version) do nothing;
