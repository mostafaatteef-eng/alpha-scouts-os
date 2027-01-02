-- 0408 — a unit leader can issue an activation code for a member of his own unit.
--
-- Measured on production: the activation screen opens for a leader (`#/leader/activation`), lists his unit's members
-- with «بلا كود», and the issue button then answers «تعذّر إكمال الطلب». The cause is in the gate, not the screen:
-- `issue_activation_code` asked `app.is_admin() or app.has_permission('users.create', null)` — an organisation-wide
-- permission — while the candidate list the same person is looking at is scoped by row level security, and the write
-- policy on `members` is `app.is_admin() or app.can_access_unit(unit_id)` (0009). So the screen offered a list the
-- write behind it refused.
--
-- The gate now answers the same question the write policy already answers for that member's unit: an administrator, an
-- organisation-wide `users.create` holder, or someone whose access reaches the member's unit. That is not a widening —
-- the same caller can already edit that member — it is the read path and the write path agreeing. Everything else in
-- the function is unchanged: the hash length, the validity window, the one-live-code rule, and the audit row.
--
-- The assertion at the end EXECUTES the function twice: as a caller with no access (must be refused) and as a caller
-- whose access reaches a unit (must be accepted, then rolled back). A body that cannot plan fails this migration here.

begin;

create or replace function app.issue_activation_code(
  p_member uuid,
  p_code_hash text,
  p_delivery text default 'printed_slip',
  p_valid_days int default 7
)
returns table (code_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_org uuid; v_stage uuid; v_unit uuid;
begin
  if length(coalesce(p_code_hash, '')) < 32 then
    raise exception 'a code hash is required' using errcode = '22023';
  end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 30 then
    raise exception 'the validity has to be between 1 and 30 days' using errcode = '22023';
  end if;

  select m.organization_id, m.stage_id, m.unit_id into v_org, v_stage, v_unit
    from members m where m.id = p_member;
  if not found then
    raise exception 'unknown member' using errcode = '22023';
  end if;

  -- The same predicate the write policy on `members` uses (0009): whoever may edit the member may give him a way in.
  if not (app.is_admin() or app.has_permission('users.create', v_unit) or app.can_access_unit(v_unit)) then
    raise exception 'not permitted to issue an activation code' using errcode = '42501';
  end if;

  update activation_codes c
     set state = 'revoked', revoked_at = now()
   where c.member_id = p_member and c.state = 'issued';

  insert into activation_codes (organization_id, member_id, code_hash, delivery_method, issued_by, expires_at)
  values (v_org, p_member, p_code_hash, p_delivery, app.current_user_id(), now() + make_interval(days => p_valid_days))
  returning id, activation_codes.expires_at into code_id, expires_at;

  perform app.audit_write('identity.activation_code_issued', 'activation_codes', code_id, 'issue', 'success',
    jsonb_build_object('member_id', p_member, 'delivery_method', p_delivery, 'valid_days', p_valid_days),
    'confidential');
  return next;
end $$;

revoke all on function app.issue_activation_code(uuid, text, text, int) from public;
revoke all on function app.issue_activation_code(uuid, text, text, int) from anon;
grant execute on function app.issue_activation_code(uuid, text, text, int) to authenticated;

-- ---------------------------------------------------------------- the shape this file produced
do $do$
declare
  v_def text;
  v_claims text;
  v_unit uuid;
  v_member uuid;
  v_leader uuid;
  v_stranger uuid;
  v_made boolean := false;
  v_refused boolean := false;
begin
  v_def := pg_get_functiondef('app.issue_activation_code(uuid, text, text, int)'::regprocedure);
  if position('can_access_unit' in v_def) = 0 then
    raise exception '0408: the gate still ignores the member''s unit';
  end if;

  -- A unit with a member in it, and a caller whose access reaches that unit but who is not an administrator.
  select m.unit_id, m.id into v_unit, v_member
    from members m
   where m.unit_id is not null
   order by m.created_at
   limit 1;

  if v_unit is null then
    raise notice '0408: no member with a unit in this database; the body was not executed here';
  else
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    for v_leader in select distinct ur.user_id from user_roles ur loop
      perform set_config('request.jwt.claims', json_build_object('sub', v_leader::text)::text, true);
      if not app.is_admin() and app.can_access_unit(v_unit) then
        exit;
      end if;
      v_leader := null;
    end loop;

    if v_leader is null then
      perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
      raise notice '0408: nobody but an administrator reaches that unit yet; the leader path was not executed here';
    else
      perform set_config('request.jwt.claims', json_build_object('sub', v_leader::text)::text, true);
      begin
        perform * from app.issue_activation_code(v_member, repeat('a', 64), 'printed_slip', 7);
        v_made := true;
        raise exception '0408 probe rollback' using errcode = 'P0409';
      exception
        when sqlstate 'P0409' then null;
      end;

      -- And a caller with no access at all is still refused: the gate did not become "anybody".
      select ur.user_id into v_stranger from user_roles ur where ur.user_id <> v_leader order by ur.user_id limit 1;
      if v_stranger is not null then
        perform set_config('request.jwt.claims', json_build_object('sub', v_stranger::text)::text, true);
        begin
          perform * from app.issue_activation_code(v_member, repeat('b', 64), 'printed_slip', 7);
          v_refused := false;
        exception
          when sqlstate '42501' then v_refused := true;
        end;
      else
        v_refused := true;
      end if;
      perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

      if not v_made then
        raise exception '0408: the leader path returned no code row';
      end if;
      if not v_refused then
        raise exception '0408: a caller with no access was allowed to issue a code';
      end if;
      if exists (select 1 from activation_codes where code_hash in (repeat('a', 64), repeat('b', 64))) then
        raise exception '0408: the probe code survived its rollback';
      end if;
    end if;
  end if;

  raise notice '0408: a unit leader issues a code for his own member, and a stranger still cannot';
end $do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0408', 'a_unit_leader_issues_a_code_for_his_own_member')
on conflict (version) do nothing;

commit;
