-- 0324 - a guardian reads their children's certificates, and the paper for one of them.
--
-- Why: the guardian portal carries attendance and announcements, and the certificates a scout earns are the thing a
-- parent asks for next. `app.my_certificates()` (0268) and `app.my_certificate_print()` read the member from the
-- signed-in account, so they answer a scout and refuse a guardian by name. The guardian already has a scoped read of
-- their own children's attendance (`app.guardian_attendance_summary`, 0131/0318) and of one child's meetings
-- (`app.guardian_child_attendance`); these two functions are the same shape for certificates.
--
-- What they do not do: they never take a member id the caller could invent, and they never widen a read. The children
-- come from `member_guardians` joined to `guardians.user_id = current_user_id()` - the link the organisation recorded -
-- so a guardian sees exactly the children the registry gave them, and the print refuses a certificate that does not
-- belong to one of them.
--
-- The assertions below check the shape this migration produced (the two functions' own definitions and the wrappers'
-- security), never a row in production.

begin;

create or replace function app.guardian_certificates()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_children jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not app.is_guardian() then
    raise exception 'this account is not linked to a scout as a guardian' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(child order by child ->> 'name'), '[]'::jsonb)
    into v_children
    from (
      select jsonb_build_object(
               'member_id', m.id,
               'scout_code', m.scout_code,
               'name', (m.first_name_ar || ' ' || m.last_name_ar)::text,
               'relation', mg.relation,
               'is_primary', mg.is_primary,
               'status', m.status::text,
               'design_ready', exists (
                 select 1 from certificate_templates t
                  where t.organization_id = m.organization_id and t.is_active),
               'certificates', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'id', c.id,
                          'serial', c.serial,
                          'verification_code', c.verification_code,
                          'kind', c.kind::text,
                          'subject_ar', c.subject_ar,
                          'issued_on', to_char(c.issued_on, 'YYYY-MM-DD'),
                          'state', c.state::text,
                          'template_name_ar', (select t.name_ar from certificate_templates t where t.id = c.template_id),
                          'revoked_on', case when c.revoked_on is null then null
                                             else to_char(c.revoked_on, 'YYYY-MM-DD') end)
                        order by c.issued_on desc, c.serial desc)
                   from certificates c
                  where c.member_id = m.id
               ), '[]'::jsonb),
               'pending', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'kind', r.kind::text,
                          'subject_ar', r.subject_ar,
                          'issued_on', to_char(r.issued_on, 'YYYY-MM-DD'),
                          'requested_at', to_char(r.requested_at at time zone 'Africa/Cairo', 'YYYY-MM-DD'))
                        order by r.requested_at desc)
                   from certificate_requests r
                  where r.member_id = m.id and r.state = 'pending'
               ), '[]'::jsonb)
             ) as child
        from member_guardians mg
        join guardians g on g.id = mg.guardian_id and g.user_id = v_user
        join members m on m.id = mg.member_id
    ) s;

  return jsonb_build_object('children', v_children);
end $$;

revoke all on function app.guardian_certificates() from public;
grant execute on function app.guardian_certificates() to authenticated;

-- The paper. The same payload `app.my_certificate_print` returns, so the guardian's page is the same page the scout
-- and the administrator print - one component, one design, one snapshot.
create or replace function app.guardian_certificate_print(p_certificate uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_cert certificates%rowtype;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select c.* into v_cert
    from certificates c
    join member_guardians mg on mg.member_id = c.member_id
    join guardians g on g.id = mg.guardian_id and g.user_id = v_user
   where c.id = p_certificate
   limit 1;

  if not found then
    raise exception 'not a certificate of one of your children' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'template', app.certificate_design_payload(v_cert.template_id),
    'certificates', jsonb_build_array(jsonb_build_object(
      'id', v_cert.id,
      'serial', v_cert.serial,
      'verification_code', v_cert.verification_code,
      'state', v_cert.state::text,
      'snapshot', v_cert.snapshot)));
end $$;

revoke all on function app.guardian_certificate_print(uuid) from public;
grant execute on function app.guardian_certificate_print(uuid) to authenticated;

-- PostgREST exposes `public` only (0321). Without these the client's `db.rpc('guardian_certificates')` is a request for
-- a function the API cannot see.
create or replace function public.guardian_certificates()
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_certificates() $$;

create or replace function public.guardian_certificate_print(p_certificate uuid)
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_certificate_print(p_certificate) $$;

revoke all on function public.guardian_certificates() from public, anon;
revoke all on function public.guardian_certificate_print(uuid) from public, anon;
grant execute on function public.guardian_certificates() to authenticated;
grant execute on function public.guardian_certificate_print(uuid) to authenticated;

-- The values this migration produced, asserted on the objects themselves.
do $$
declare
  v_list text := pg_get_functiondef('app.guardian_certificates()'::regprocedure);
  v_print text := pg_get_functiondef('app.guardian_certificate_print(uuid)'::regprocedure);
begin
  if strpos(v_list, 'member_guardians') = 0 or strpos(v_list, 'g.user_id = v_user') = 0 then
    raise exception 'guardian_certificates does not read the children through the guardian link';
  end if;
  if strpos(v_list, '''certificates''') = 0 or strpos(v_list, '''pending''') = 0 then
    raise exception 'guardian_certificates does not return certificates and pending asks';
  end if;
  if strpos(v_print, 'member_guardians') = 0 then
    raise exception 'guardian_certificate_print does not check the guardian link';
  end if;
  if strpos(v_print, 'certificate_design_payload') = 0 then
    raise exception 'guardian_certificate_print does not return the design payload';
  end if;
  if (select prosecdef from pg_proc where oid = 'app.guardian_certificates()'::regprocedure) is not true then
    raise exception 'guardian_certificates is not security definer';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.guardian_certificates()'::regprocedure) is true then
    raise exception 'the public wrapper must run with the caller''s own rights';
  end if;
  if has_function_privilege('anon', 'public.guardian_certificates()', 'execute') then
    raise exception 'anon can execute guardian_certificates';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0324', 'guardian_certificates', 'asos-agent', now())
on conflict (version) do nothing;

commit;
