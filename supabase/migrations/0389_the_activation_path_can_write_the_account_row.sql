-- 0389 — the activation path can write the account row.
--
-- 0388 gave `authenticated` the read it was missing. The other half was missing too, and the activation function found
-- it first: `activation-activate` runs as `service_role`, and `service_role` was granted nothing on the table 0387
-- created. Measured on production with a temporary member: the code was consumed, the identity was created and linked
-- (`members.user_id` set, one `profiles` row), and then the update of `member_accounts` failed with
-- `permission denied for table member_accounts` — so the function answered `{ok:false,error:'invalid'}` to a person
-- whose account had in fact just been made, and their code was already spent.
--
-- The house pattern for a table the service path writes is `grant select, insert, update` (0018, and 0328 for the same
-- kind of gap on functions). Insert is deliberately left out here: the pending row is written by the after-insert
-- trigger on `members`, in the member's own transaction, and the activation path only ever moves that row to active.
--
-- The assertion performs the update as `service_role` rather than reading the grant list, in a subtransaction that is
-- rolled back, because a missing grant is an error at execution time and nothing else.

begin;

grant select, update on public.member_accounts to service_role;

do $$
declare
  v_claims text;
begin
  if not has_table_privilege('service_role', 'public.member_accounts', 'UPDATE') then
    raise exception '0389: service_role still cannot update member_accounts';
  end if;

  -- The statement the function makes, aimed at an id that matches nothing: the privilege is checked when the statement
  -- starts, so a missing grant raises 42501 here whether or not there is a row to reach, and a present one leaves the
  -- table exactly as it was.
  v_claims := nullif(current_setting('request.jwt.claims', true), '');
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role service_role';
  begin
    update public.member_accounts
       set user_id = null, state = 'active', activated_at = now()
     where member_id = '00000000-0000-0000-0000-000000000000'::uuid;
  exception
    when others then
      execute 'reset role';
      perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
      raise exception '0389: service_role cannot write the account row: %', sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  raise notice '0389: the activation path can move the account row to active';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0389', 'the_activation_path_can_write_the_account_row', 'asos-agent')
on conflict (version) do nothing;

commit;
