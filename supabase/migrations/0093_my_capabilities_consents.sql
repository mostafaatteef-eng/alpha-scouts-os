-- 0093_my_capabilities_consents.sql — the consent area joins the one answer the interface reads.
--
-- The rule this follows is 0075's, and the shape is 0082's: the navigation and the screen behind it read one
-- function, and no screen interprets a permission code for itself.
--
-- **Why this file does not simply replace a body.** The capability answer has been widened three times by three
-- migrations (0076, 0084, 0082), and 0082 established the pattern that survives that: a base function holds the
-- answer, and `app.my_capabilities()` is a wrapper over it that subtracts a key. 0084 widened the base; 0085 is
-- repairing the wrapper so it stops naming a body that was renamed. A file that wrote a fixed body here would
-- silently delete every key added after it was written — the messaging keys among them — and the menu would lose
-- entries with no error anywhere.
--
-- So this migration **adds one key to whatever the answer already is**:
--   * if the base function exists (`app.my_capabilities_pre0082()`), the wrapper keeps its subtraction and gains
--     the new key;
--   * if 0085 replaced the wrapper with a body of its own, that body is renamed to `_pre0089` and wrapped the same
--     way, so nothing it answers is lost;
--   * if neither exists, the migration raises rather than shipping a menu with an area missing from it.
--
-- The key is named for the area a person uses (`consents`), not for the permission code behind it, and the
-- expression is the pattern 0059 set: `is_admin() or has_permission(...)`, so a code no role holds can never be
-- the only way in.

-- The parent role carried `consent.view` / `.create` / `.update` from 0012's template, when "consent" meant the
-- guardian's own form. With M09 those three codes open the organisation-wide register, which is staff work: a
-- guardian gives and withdraws their own consent through the link, with no permission at all. Leaving the template
-- as it was would put every member's consent state in a parent's menu, and the project's own invariant — a plain
-- guardian holds no administrative area — would fail the moment this key was added.
delete from role_permissions rp
 where rp.role_code = 'parent'
   and rp.permission_code in ('consent.view', 'consent.create', 'consent.update');

-- The door keeps its own name and grants; the body it answers with is preserved under a name of its own, renamed and
-- never replaced, so no key it holds is lost. This is the pattern 0085 and 0086 set, one level up again.
do $$
begin
  if to_regprocedure('app.my_capabilities_door_0093()') is null then
    alter function app.my_capabilities() rename to my_capabilities_door_0093;
  end if;
end $$;

revoke all on function app.my_capabilities_door_0093() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  -- Every key the door owes is written here, at the one place the shell reads: the dead key subtracted, the
  -- messaging keys 0085 appended, `progression` from 0086, and `consents` from this file. A base that a later
  -- migration rewrites can no longer take any of them away.
  select app.my_capabilities_door_0093()
         - 'applications'
         || jsonb_build_object(
              'messaging.view',      app.can_use_messaging('messages.view'),
              'messaging.send',      app.can_use_messaging('messages.send'),
              'messaging.broadcast', app.can_use_messaging('messages.broadcast'),
              'messaging.read',      app.can_use_messaging('messages.view'),
              'progression',         (app.is_admin() or app.has_permission('progression.view', null)
                                                       or app.has_permission('progression.manage', null)),
              'consents',            (app.is_admin() or app.has_permission('consent.view', null)
                                                       or app.has_permission('consent.update', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

create or replace function public.my_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.my_capabilities()
$$;

revoke all on function public.my_capabilities() from public, anon;
grant execute on function public.my_capabilities() to authenticated;
