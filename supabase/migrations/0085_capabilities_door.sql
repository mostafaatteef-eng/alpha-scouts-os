-- 0085_capabilities_door.sql — the messaging keys are appended at the door, where the shell reads them.
--
-- The shell reads one map: `public.my_capabilities()` → `app.my_capabilities()`. Three migrations have renamed that
-- function's parts (0081 renamed the body and appended `progression`, 0082 renamed again and wrapped to subtract
-- `applications`, 0084 renamed the base and appended the messaging keys), so which body the door actually reaches
-- depends on the order the renames ran in. A key appended to a base the door does not sit above is a key nobody reads.
--
-- The live deployment shows exactly that shape: `app.my_capabilities()` answers the nineteen areas and no
-- `messaging.*` key, which is the pre-0084 answer — the messaging keys had been appended to a base, and the door on
-- that database did not reach it.
--
-- So this migration stops appending at the base. The door keeps its own name and its own grants, the body it answered
-- with is preserved under a name of its own (renamed, never replaced, so no key it holds is lost), and the four
-- messaging keys are appended here — at the one place every reader goes through. Nothing that a later migration adds
-- to a base can be dropped by this file, and nothing added here can be missed by the door.

-- ---------------------------------------------------------------- the door, one level up

do $$
begin
  if to_regprocedure('app.my_capabilities_door_0085()') is null then
    alter function app.my_capabilities() rename to my_capabilities_door_0085;
  end if;
end $$;

-- The preserved body answers for the door, never for a client.
revoke all on function app.my_capabilities_door_0085() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  -- `-` and `||` bind left to right: the dead key is subtracted first, then the keys the door owes are added. The
  -- subtraction stays here rather than in a base so that it holds whatever the preserved body answers.
  select app.my_capabilities_door_0085()
         - 'applications'
         || jsonb_build_object(
              'messaging.view',      app.can_use_messaging('messages.view'),
              'messaging.send',      app.can_use_messaging('messages.send'),
              'messaging.broadcast', app.can_use_messaging('messages.broadcast'),
              'messaging.read',      app.can_use_messaging('messages.view'))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

-- ---------------------------------------------------------------- the type, without taking the answer down
--
-- 0084 dropped `app.application_source` with a bare `drop type`. A type with one surviving dependant aborts the whole
-- migration, and with it the capability answer that shared the file. The cleanup is worth having and is not worth
-- risking the door for: it runs last, in a block of its own, and reports rather than fails.

do $$
begin
  if exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
              where n.nspname = 'app' and t.typname = 'application_source') then
    begin
      drop type app.application_source;
    exception when others then
      raise notice '0085: app.application_source still has a dependant and was left in place: %', sqlerrm;
    end;
  end if;
end $$;
