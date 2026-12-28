-- 0235 — member_field_policy had no row level security.
--
-- 0232 created member_field_policy as reference data: one row per profile field saying whether a
-- scout may write it directly or must ask their leader. It was created without RLS and without a
-- policy, which the schema check refuses (RLS on every public table, at least one policy each) and
-- which on Supabase would have exposed the table through PostgREST to anyone holding the anon key.
--
-- The table is read by the profile screen to decide which inputs to draw, and written only by
-- migrations and the service role. So: readable by any signed-in user, written by nobody through RLS.

alter table public.member_field_policy enable row level security;

drop policy if exists member_field_policy_read on public.member_field_policy;
create policy member_field_policy_read on public.member_field_policy
  for select using (app.current_user_id() is not null);

comment on table public.member_field_policy is
  'Which profile fields a scout may change themselves and which need their leader (0232). Reference data: read by any signed-in user, written only by migrations and the service role (RLS from 0235).';
