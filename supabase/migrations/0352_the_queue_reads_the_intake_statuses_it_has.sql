-- 0352_the_queue_reads_the_intake_statuses_it_has.sql
-- 0351 wrote the intake half of `app.task_queue` against a status called `submitted`, which `admission_status` does not
-- have: the enum is received, under_review, info_requested, accepted, rejected, withdrawn. The migration applied and its
-- own assertions passed — they check the sources by name, not the literal — so the queue answered 22P02 the first time
-- anybody called it. 0351 is applied and immutable, so this file re-issues the function with the statuses the enum
-- actually carries, and this time it asserts the literal too: a queue for a decision nobody has made yet means
-- received, under_review and info_requested, and it says so in the body.

begin;

create or replace function app.task_queue(p_kind text default null, p_scope uuid default null)
returns table (
  kind text,
  item_id uuid,
  title_ar text,
  subtitle_ar text,
  state text,
  scope_name_ar text,
  occurred_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  v_org := app.current_organization_id();

  -- 1. Intake: an application nobody has decided yet. `admission_queue` carries the guard and the row shape.
  if p_kind is null or p_kind = 'admission' then
    begin
      return query
        select 'admission'::text, q.application_id, q.full_name_ar,
               concat_ws(' · ', q.reference, coalesce(q.unit_ar, q.stage_ar)),
               q.status::text, coalesce(q.unit_ar, q.stage_ar), q.received_at
          from (values ('received'::app.admission_status),
                       ('under_review'::app.admission_status),
                       ('info_requested'::app.admission_status)) s(st)
          cross join lateral app.admission_queue(s.st, v_org) q;
    exception when insufficient_privilege then
      null;  -- this account does not decide on intake; the queue says nothing about it
    end;
  end if;

  -- 2. Badges: an award recorded and not yet confirmed, per unit, under the permission the badge screen checks.
  if p_kind is null or p_kind = 'badge' then
    return query
      select 'badge'::text, mb.id, m.first_name_ar || ' ' || m.last_name_ar, b.name_ar,
             mb.status::text, u.name_ar, mb.awarded_at
        from public.member_badges mb
        join public.members m on m.id = mb.member_id
        join public.badges b on b.id = mb.badge_id
        join public.units u on u.id = m.unit_id
       where mb.status = 'pending'
         and (app.is_admin() or app.has_permission('progression.view', m.unit_id))
         and (p_scope is null or m.unit_id = p_scope);
  end if;

  -- 3. Certificates: a request waiting for an answer. The function carries its own guard.
  if p_kind is null or p_kind = 'certificate' then
    begin
      return query
        select 'certificate'::text, r.id, r.member_name, coalesce(r.subject_ar, ''),
               r.state::text, null::text, r.requested_at
          from app.certificate_requests_list('pending') r;
    exception when insufficient_privilege then
      null;
    end;
  end if;

  -- 4. Activities: a draft that the published workflow lets somebody approve, for a caller who holds that permission.
  if p_kind is null or p_kind = 'activity' then
    return query
      select 'activity'::text, a.id, a.title_ar,
             concat_ws(' · ', a.kind::text, u.name_ar),
             a.status::text, u.name_ar, a.created_at
        from public.activities a
        left join public.units u on u.id = a.unit_id
       where a.status = 'draft'
         and a.organization_id = v_org
         and (app.is_admin() or app.has_permission('activities.update', null))
         and (p_scope is null or a.unit_id = p_scope);
  end if;

  return;
end $$;

comment on function app.task_queue(text, uuid) is
  'Everything waiting on a decision, in one read (0351): intake applications, pending badge awards, certificate '
  'requests and draft activities the caller may approve. Each row keeps its module''s own state; a source the caller '
  'may not read is left out instead of failing the queue.';

revoke all on function app.task_queue(text, uuid) from public;
grant execute on function app.task_queue(text, uuid) to authenticated;

create or replace function public.task_queue(p_kind text default null, p_scope uuid default null)
returns table (
  kind text, item_id uuid, title_ar text, subtitle_ar text, state text, scope_name_ar text, occurred_at timestamptz
)
language sql
security invoker
set search_path = public, app
as $$
  select * from app.task_queue(p_kind, p_scope)
$$;

revoke all on function public.task_queue(text, uuid) from public, anon, service_role;
grant execute on function public.task_queue(text, uuid) to authenticated;

-- The file asserts what it wrote: the four sources are named, the guard is the product's own, and the public door exists.
do $$
declare
  v_src text;
begin
  select p.prosrc into v_src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'task_queue';
  if v_src is null then raise exception '0352: task_queue does not exist after the create'; end if;
  if v_src not like '%admission_queue%' then raise exception '0352: intake is missing from the queue'; end if;
  if v_src not like '%member_badges%' then raise exception '0352: badges are missing from the queue'; end if;
  if v_src not like '%certificate_requests_list%' then raise exception '0352: certificates are missing from the queue'; end if;
  if v_src not like '%activities%' then raise exception '0352: activities are missing from the queue'; end if;
  if v_src not like '%under_review%' then
    raise exception '0352: the intake half does not read the statuses the enum carries';
  end if;
  if v_src not like '%insufficient_privilege%' then
    raise exception '0352: a source the caller may not read would fail the whole queue';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'task_queue') then
    raise exception '0352: the public door is missing';
  end if;
  raise notice '0352: one queue reads four sources and leaves out what the caller may not read';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0352', 'the_queue_reads_the_intake_statuses_it_has')
on conflict (version) do nothing;

commit;
