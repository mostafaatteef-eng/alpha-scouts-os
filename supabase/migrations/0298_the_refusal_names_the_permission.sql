-- 0298_the_refusal_names_the_permission.sql — a guard that says what it objects to.
--
-- 0296 added a refusal for appointing to a post that carries a permission the appointer does not hold.
-- On the first run it refused the ordinary case — a unit leader appointing inside his own unit — and said
-- only "a permission the appointer does not hold", which is a dead end: the reader cannot tell whether the
-- rule is wrong or the fixture is. The guard now names the permissions in its message, so the next run says
-- which one and the answer is in the text rather than in a second experiment.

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
  v_missing text;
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

  -- The refusal names what it objects to. A guard that says only "a permission you do not hold" is a
  -- dead end for whoever reads it: the next person has to guess which permission and re-run to find out.
  if not app.is_admin() then
    select string_agg(rp.permission_code, ', ' order by rp.permission_code) into v_missing
    from role_permissions rp
    where rp.role_code = v_position.role_code
      and not app.has_permission(rp.permission_code, p_scope_id);

    if v_missing is not null then
      raise exception 'the post % carries permissions the appointer does not hold in this scope: %',
        p_position_code, v_missing using errcode = '42501';
    end if;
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


insert into supabase_migrations.schema_migrations (version, name)
values ('0298', 'the_refusal_names_the_permission')
on conflict (version) do nothing;

commit;
