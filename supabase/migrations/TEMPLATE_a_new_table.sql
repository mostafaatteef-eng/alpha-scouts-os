-- TEMPLATE — a new table, copied and renamed, never applied.
--
-- This file is not a migration and is not run by anything: `verify-schema` and the drift check both skip a file whose
-- name starts with TEMPLATE, and the gate asserts that they do. Copy it, rename it to the next number, and fill in the
-- parts that apply. Delete the parts that do not and say why in a comment.
--
-- Why the grants are in this file and not in a later one: 0023 revokes the default privileges, so a table created
-- without an explicit grant is a table nobody can read, whatever its policies say. 0387 created `member_accounts`,
-- turned row level security on and wrote a select policy — and granted nothing. The policy is the permission model; the
-- grant is the door. It cost two migrations (0388 for `authenticated`, 0389 for `service_role`) and one broken
-- activation to find out.

begin;

create table if not exists public.example_rows (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Every column says what it means and what it refuses. A check is cheaper than a screen that has to remember.
  state text not null default 'pending',
  created_at timestamptz not null default now(),
  constraint example_rows_state_ck check (state in ('pending', 'active'))
);

comment on table public.example_rows is
  'What this table holds, who writes it, and which migration introduced it.';

create index if not exists example_rows_state_idx on public.example_rows (organization_id, state);

-- ---------------------------------------------------------------- the door
alter table public.example_rows enable row level security;

-- A policy per operation, naming the rule rather than a role: who may read, who may write, and on what scope.
drop policy if exists example_rows_read on public.example_rows;
create policy example_rows_read on public.example_rows for select to authenticated
  using (app.is_admin() or app.can_access_unit(null));

-- The grants are not optional. `authenticated` reads; `service_role` is the server, and it needs exactly the verbs the
-- server path uses — no more, because every table granted to it is fully open to it (0018).
revoke all on public.example_rows from public, anon, authenticated;
grant select on public.example_rows to authenticated;
grant select, insert, update on public.example_rows to service_role;

-- ---------------------------------------------------------------- the shape this file produced
-- Assertions execute what the file produced; they do not read it. A function that cannot run passes a text comparison.
do $$
declare
  v_rows int;
begin
  if to_regclass('public.example_rows') is null then
    raise exception 'TEMPLATE: the table was not created';
  end if;
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname = 'example_rows' and c.relrowsecurity) then
    raise exception 'TEMPLATE: row level security is not on';
  end if;
  if not has_table_privilege('authenticated', 'public.example_rows', 'select') then
    raise exception 'TEMPLATE: authenticated cannot read the table the policy was written for';
  end if;
  if (select count(*) from pg_policy p where p.polrelid = 'public.example_rows'::regclass) = 0 then
    raise exception 'TEMPLATE: row level security with no policy is a table nobody can read';
  end if;
  raise notice 'TEMPLATE: the table, its policy and its grants are in one file';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0000', 'example', 'asos-agent')
on conflict (version) do nothing;

commit;
