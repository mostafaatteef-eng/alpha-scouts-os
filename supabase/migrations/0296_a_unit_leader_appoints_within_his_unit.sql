-- 0296_a_unit_leader_appoints_within_his_unit.sql — the answer to ASOS-04-025.
--
-- 0038 took `organization.assign` off the `leader` role on purpose, and its comment said the appointment is
-- the only path that grants it. The role map was right and the grant was missing: an appointed unit leader
-- held no `organization.assign` at all, so the appointments screen was admin-only in practice. The owner
-- answered «ايوة» on 29 Dec — a unit leader appoints within his own unit.
--
-- Three things, and they only work together:
--   1. a live `leader` post scoped to a unit yields `organization.assign` in that unit and nowhere else,
--      derived from the appointment, so it is withdrawn the moment the appointment ends and never reaches
--      the organisation scope;
--   2. `app.has_permission` and `app.my_permission_scopes` both carry it, because the door and the list are
--      two functions and a grant visible in one and not the other is how a screen and a refusal disagree;
--   3. `create_appointment` refuses a post that carries a permission the appointer does not hold in that
--      scope, and refuses an appointment to himself — otherwise the first rule is a way to acquire
--      permissions by handing out posts.
--
-- The scope refusals themselves need no new code: `create_appointment` and `end_appointment` already ask
-- `app.can_assign`, which requires an organisation-level grant for an organisation-scoped post and a grant
-- at the scope id for anything else. This migration is what gives a leader the grant `can_assign` looks for.

CREATE OR REPLACE FUNCTION app.has_permission(p_permission text, p_scope uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
  with me as (select app.current_user_id() as uid),
  active_override as (
    select o.effect
    from permission_overrides o, me
    where o.user_id = me.uid
      and o.permission_code = p_permission
      and (o.expires_at is null or o.expires_at > now())
      and (o.scope_type = 'organization' or p_scope is null or o.scope_id = p_scope)
  ),
  denied as (select 1 from active_override where effect = 'deny'),
  allowed_override as (select 1 from active_override where effect = 'allow'),
  delegated as (
    select 1 from delegations d, me
    where d.to_user_id = me.uid
      and d.revoked_at is null
      and now() between d.starts_at and d.ends_at
      and (d.scope_type = 'organization' or p_scope is null or d.scope_id = p_scope)
      and exists (
        select 1 from role_permissions rp
        where rp.role_code = d.role_code and rp.permission_code = p_permission
      )
  ),
  via_role as (
    select 1 from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    cross join me
    where ur.user_id = me.uid
      and rp.permission_code = p_permission
      -- a Cairo date, not the server's UTC date: an appointment that ends today still holds today
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
      and (ur.scope_type = 'organization' or p_scope is null or ur.scope_id = p_scope)
  ),
  -- An appointment is a role held in a scope for a period. The permission comes from the post's role,
  -- and it disappears the moment the appointment does: there is no second copy to clean up.
  via_appointment as (
    select 1
    from leadership_positions lp
    join position_definitions pd on pd.id = lp.position_definition_id
    join role_permissions rp on rp.role_code = pd.role_code
    cross join me
    where lp.user_id = me.uid
      and pd.role_code is not null
      and rp.permission_code = p_permission
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
      and (
        p_scope is null
        or (lp.unit_id is not null and lp.unit_id = p_scope)
        or (lp.section_id is not null and lp.section_id = p_scope)
        or (lp.unit_id is null and lp.section_id is null)
      )
  ),
  -- A unit leader's post implies `organization.assign` in that unit and nowhere else. The owner's answer,
  -- 29 Dec: «ايوة» — a leader appoints within his own unit. It is derived from the live appointment, so it
  -- is withdrawn the moment the appointment ends, and it never reaches the organisation scope.
  via_leader_post as (
    select 1
    from leadership_positions lp
    join position_definitions pd on pd.id = lp.position_definition_id
    cross join me
    where lp.user_id = me.uid
      and pd.role_code = 'leader'
      and p_permission = 'organization.assign'
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
      and lp.unit_id is not null
      and lp.unit_id = p_scope
  )
  select case
    when exists (select 1 from denied) then false
    when exists (select 1 from allowed_override) then true
    when exists (select 1 from delegated) then true
    when exists (select 1 from via_role) then true
    when exists (select 1 from via_appointment) then true
    when exists (select 1 from via_leader_post) then true
    else false
  end
$function$;

CREATE OR REPLACE FUNCTION app.my_permission_scopes()
 RETURNS TABLE(permission_code text, scope_type app.scope_type, scope_id uuid, source text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
  with me as (select app.current_user_id() as uid),
  candidates as (
    select rp.permission_code, ur.scope_type, ur.scope_id, 'role'::text as source
    from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    cross join me
    where ur.user_id = me.uid
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
    union all
    select rp.permission_code,
           case when lp.unit_id is not null then 'unit'::app.scope_type
                when lp.section_id is not null then 'section'::app.scope_type
                else 'organization'::app.scope_type end,
           coalesce(lp.unit_id, lp.section_id),
           'appointment'::text
    from leadership_positions lp
    join position_definitions pd on pd.id = lp.position_definition_id
    join role_permissions rp on rp.role_code = pd.role_code
    cross join me
    where lp.user_id = me.uid
      and pd.role_code is not null
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
    union all
    select 'organization.assign'::text, 'unit'::app.scope_type, lp.unit_id, 'appointment'::text
    from leadership_positions lp
    join position_definitions pd on pd.id = lp.position_definition_id
    cross join me
    where lp.user_id = me.uid
      and pd.role_code = 'leader'
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
      and lp.unit_id is not null
    union all
    select o.permission_code, o.scope_type, o.scope_id, 'override'::text
    from permission_overrides o cross join me
    where o.user_id = me.uid and o.effect = 'allow'
      and (o.expires_at is null or o.expires_at > now())
    union all
    select rp.permission_code, d.scope_type, d.scope_id, 'delegation'::text
    from delegations d
    join role_permissions rp on rp.role_code = d.role_code
    cross join me
    where d.to_user_id = me.uid and d.revoked_at is null and now() between d.starts_at and d.ends_at
  ),
  confirmed as (
    select distinct c.permission_code, c.scope_type, c.scope_id, c.source
    from candidates c
    where app.has_permission(c.permission_code, c.scope_id)
  ),
  covered as (
    select distinct permission_code from confirmed where scope_type = 'organization'
  )
  select permission_code, scope_type, scope_id, min(source)
  from confirmed
  where scope_type = 'organization' or permission_code not in (select permission_code from covered)
  group by permission_code, scope_type, scope_id
$function$;

CREATE OR REPLACE FUNCTION app.create_appointment(p_profile uuid, p_position_code text, p_scope_type app.scope_type, p_scope_id uuid, p_starts_on date, p_ends_on date DEFAULT NULL::date, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_position position_definitions%rowtype;
  v_unit uuid;
  v_section uuid;
  v_org uuid;
  v_id uuid;
  v_overlap int;
  v_active boolean;
begin
  if not app.can_assign(p_scope_type, p_scope_id) then
    raise exception 'not allowed to appoint in this scope' using errcode = '42501';
  end if;

  select * into v_position from position_definitions where code = p_position_code;
  if not found then
    raise exception 'unknown position code %', p_position_code using errcode = '22023';
  end if;
  if v_position.role_code is null then
    raise exception 'the position % has no role, so it grants nothing; define its role first', p_position_code
      using errcode = '22023';
  end if;

  -- Two refusals that stop the unit-leader grant becoming a way to grow your own permissions. The owner's
  -- answer was that a leader appoints within his unit; it was not that he appoints himself, or that he hands
  -- out a post carrying more than he holds.
  if p_profile = app.current_user_id() then
    raise exception 'an appointment cannot be given to the person giving it' using errcode = '42501';
  end if;

  if not app.is_admin() and exists (
    select 1 from role_permissions rp
    where rp.role_code = v_position.role_code
      and not app.has_permission(rp.permission_code, p_scope_id)
  ) then
    raise exception 'the post % carries a permission the appointer does not hold in this scope', p_position_code
      using errcode = '42501';
  end if;

  if p_scope_type = 'organization' then
    v_org := v_position.organization_id;
  elsif p_scope_type = 'section' then
    v_section := p_scope_id;
    select s.organization_id, s.is_active into v_org, v_active from organizational_sections s where s.id = p_scope_id;
    if v_org is null then raise exception 'unknown section' using errcode = '22023'; end if;
    if not v_active then
      raise exception 'this section is archived; no appointment can be made in it' using errcode = '22023';
    end if;
  elsif p_scope_type = 'unit' then
    v_unit := p_scope_id;
    select s.organization_id, u.is_active
      into v_org, v_active
      from units u join organizational_sections s on s.id = u.section_id
     where u.id = p_scope_id;
    if v_org is null then raise exception 'unknown unit' using errcode = '22023'; end if;
    if not v_active then
      raise exception 'this unit is archived; no appointment can be made in it' using errcode = '22023';
    end if;
  else
    raise exception 'unknown scope type' using errcode = '22023';
  end if;

  if p_starts_on is null then
    raise exception 'an appointment needs a start date' using errcode = '22023';
  end if;
  if p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'an appointment cannot end before it starts' using errcode = '22023';
  end if;

  -- Serialise on the post: two simultaneous requests for the same post in the same scope would both pass
  -- the overlap check without this lock, and the unique index only covers open-ended appointments.
  perform 1 from position_definitions where id = v_position.id for update;

  select count(*) into v_overlap
    from leadership_positions lp
   where lp.position_definition_id = v_position.id
     and coalesce(lp.unit_id, lp.section_id, '00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(v_unit, v_section, '00000000-0000-0000-0000-000000000000'::uuid)
     -- An appointment that has been ended grants nothing, so it cannot overlap with anything: a post that
     -- ends this morning must be replaceable this afternoon (0294).
     and lp.ended_at is null
     and (lp.ends_on is null or lp.ends_on >= p_starts_on)
     and (p_ends_on is null or lp.starts_on <= p_ends_on);
  if v_overlap > 0 then
    raise exception 'this post already has a holder in this scope for an overlapping period'
      using errcode = '22023';
  end if;

  insert into leadership_positions (
    unit_id, section_id, user_id, title_ar, title_en, position_definition_id,
    starts_on, ends_on, created_by
  ) values (
    v_unit, v_section, p_profile,
    coalesce(v_position.title_ar, p_position_code), coalesce(v_position.title_en, p_position_code),
    v_position.id, p_starts_on, p_ends_on, app.current_user_id()
  )
  returning id into v_id;

  perform app.audit_write('organization.appointment_created', 'leadership_positions', v_id, 'create', 'success',
    jsonb_build_object('position', p_position_code, 'scope_type', p_scope_type::text,
                       'scope_id', p_scope_id, 'starts_on', p_starts_on, 'ends_on', p_ends_on,
                       'reason', nullif(btrim(coalesce(p_reason, '')), '')),
    'internal');

  return v_id;
end $function$;


-- The shape this migration produced. Asserting the definitions rather than a row count: the change is an
-- implied permission inside three functions, and a fresh database has no appointments to measure it on.
do $do$
declare
  v_has text;
  v_scopes text;
  v_create text;
begin
  v_has := pg_get_functiondef('app.has_permission(text,uuid)'::regprocedure);
  if position('via_leader_post' in v_has) = 0 then
    raise exception '0296: app.has_permission does not carry the leader post branch';
  end if;

  v_scopes := pg_get_functiondef('app.my_permission_scopes()'::regprocedure);
  if position('''organization.assign''::text' in v_scopes) = 0
     or position('''unit''::app.scope_type, lp.unit_id' in v_scopes) = 0 then
    raise exception '0296: app.my_permission_scopes does not carry the leader post row';
  end if;

  v_create := pg_get_functiondef('app.create_appointment(uuid,text,app.scope_type,uuid,date,date,text)'::regprocedure);
  if position('an appointment cannot be given to the person giving it' in v_create) = 0
     or position('carries a permission the appointer does not hold' in v_create) = 0 then
    raise exception '0296: app.create_appointment does not refuse self-appointment and escalation';
  end if;
end
$do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0296', 'a_unit_leader_appoints_within_his_unit')
on conflict (version) do nothing;

commit;
