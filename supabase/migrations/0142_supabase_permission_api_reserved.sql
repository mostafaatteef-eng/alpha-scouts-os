-- 0142_supabase_permission_api_reserved.sql
-- A version, not a change.
--
-- Production records `0142` in `supabase_migrations.schema_migrations` and the repository had no file for it, so the
-- applied set and the tree disagreed by exactly one version and the repo could not reproduce production's history.
-- The content that was applied under `0142` is the M23 access-administration API, which reached this tree as `0159`
-- after it was renumbered (the delivery's numbering collided with versions already applied here). Running it twice
-- was harmless because every object in it is `create or replace` / `if not exists`.
--
-- This file exists so that the version set the repository can build is the version set production has. It changes
-- nothing, and it is the only honest way to close the gap: deleting the production row would rewrite applied history,
-- and inventing a second copy of `0159` would mean two files that must stay in step forever.
--
-- If a future delivery needs `0142`, it takes the next free number instead. This one is spent.

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0142', 'supabase_permission_api_reserved', 'asos-agent', now())
on conflict (version) do nothing;
