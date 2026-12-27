-- 0154_audit_log_search_export.sql
-- Searchable, paginated audit review and a separately authorised safe CSV export.
-- Audit reading/export is privileged and requires AAL2; the writer remains append-only.

-- The administrator template already has audit.view. Export is a distinct, explicit permission.
insert into role_permissions (role_code, permission_code)
values ('admin', 'audit.export')
on conflict do nothing;

-- Audit access is privileged even when granted through an explicit role, override, delegation or appointment.
create or replace function app.mfa_required()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.current_user_id() is not null
    and (
      app.is_admin_role()
      or exists (
        select 1
          from user_roles ur
          join role_permissions rp on rp.role_code = ur.role_code
         where ur.user_id = app.current_user_id()
           and (rp.permission_code like 'finance.%' or rp.permission_code like 'audit.%') or rp.permission_code like 'audit.%'
           and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
      )
      or exists (
        select 1
          from permission_overrides po
         where po.user_id = app.current_user_id()
           and po.effect = 'allow'
           and (po.permission_code like 'finance.%' or po.permission_code like 'audit.%') or rp.permission_code like 'audit.%'
           and (po.expires_at is null or po.expires_at > now())
      )
      or exists (
        select 1
          from delegations d
          join role_permissions rp on rp.role_code = d.role_code
         where d.to_user_id = app.current_user_id()
           and d.revoked_at is null
           and now() between d.starts_at and d.ends_at
           and (rp.permission_code like 'finance.%' or rp.permission_code like 'audit.%') or rp.permission_code like 'audit.%'
      )
      or exists (
        select 1
          from leadership_positions lp
          join position_definitions pd on pd.id = lp.position_definition_id
          join role_permissions rp on rp.role_code = pd.role_code
         where lp.user_id = app.current_user_id()
           and lp.ended_at is null
           and lp.starts_on <= app.cairo_today()
           and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
           and (rp.permission_code like 'finance.%' or rp.permission_code like 'audit.%') or rp.permission_code like 'audit.%'
      )
    )
$$;

-- Keep the capability answer additive: preserve the current door (including finance and M14), then append audit keys.
do $$
begin
  if to_regprocedure('app.my_capabilities_door_0154()') is null then
    alter function app.my_capabilities() rename to my_capabilities_door_0154;
  end if;
end $$;

revoke all on function app.my_capabilities_door_0154() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_door_0154()
         || jsonb_build_object(
              'audit', (app.is_admin() or app.has_permission('audit.view', null)),
              'auditExport', (app.is_admin() or app.has_permission('audit.export', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

create index if not exists audit_events_occurred_at_idx
  on audit_events (occurred_at desc, id desc);
create index if not exists audit_events_result_idx
  on audit_events (result, occurred_at desc);

create or replace function public.audit_events_export(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_search text default null,
  p_result text default null,
  p_actor uuid default null,
  p_event_type text default null,
  p_action text default null,
  p_classification text default null,
  p_limit integer default 5000
)
returns table (
  id bigint,
  event_type text,
  actor_id uuid,
  actor_role text,
  actor_scope uuid,
  resource_type text,
  resource_id uuid,
  action text,
  result text,
  occurred_at timestamptz,
  correlation_id text,
  request_id text,
  reason text,
  redacted_change_summary jsonb,
  security_classification text
)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 5000), 1), 5000);
  v_search text := nullif(btrim(p_search), '');
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not app.has_permission('audit.view', null) or not app.has_permission('audit.export', null) then
    raise exception 'audit export is not permitted' using errcode = '42501';
  end if;

  return query
  select e.id, e.event_type, e.actor_id, e.actor_role, e.actor_scope,
         e.resource_type, e.resource_id, e.action, e.result, e.occurred_at,
         e.correlation_id, e.request_id, e.reason, e.redacted_change_summary,
         e.security_classification
    from audit_events e
   where (p_from is null or e.occurred_at >= p_from)
     and (p_to is null or e.occurred_at <= p_to)
     and (p_result is null or e.result = p_result)
     and (p_actor is null or e.actor_id = p_actor)
     and (p_event_type is null or e.event_type = p_event_type)
     and (p_action is null or e.action = p_action)
     and (p_classification is null or e.security_classification = p_classification)
     and (
       v_search is null
       or position(lower(v_search) in lower(concat_ws(' ', e.event_type, e.resource_type, e.action, e.actor_role, e.reason))) > 0
     )
   order by e.occurred_at desc, e.id desc
   limit v_limit;

  -- The export itself is an auditable event. Metadata and unredacted row values are never exported.
  perform app.audit_write(
    'audit.exported',
    'audit_events',
    null,
    'export',
    'success',
    jsonb_build_object(
      'limit', v_limit,
      'filters', jsonb_build_object(
        'from', p_from,
        'to', p_to,
        'result', p_result,
        'actor', p_actor,
        'event_type', p_event_type,
        'action', p_action,
        'classification', p_classification,
        'search_used', v_search is not null
      )
    ),
    'confidential',
    'Audit event export requested'
  );
end;
$$;

revoke all on function public.audit_events_export(timestamptz,timestamptz,text,text,uuid,text,text,text,integer) from public, anon;
grant execute on function public.audit_events_export(timestamptz,timestamptz,text,text,uuid,text,text,text,integer) to authenticated;

comment on function public.audit_events_export(timestamptz,timestamptz,text,text,uuid,text,text,text,integer) is
  'Exports at most 5000 redacted audit event rows. Requires audit.view and audit.export; the export action is itself written to audit_events.';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0154', 'audit_log_search_export', 'asos-agent', now())
on conflict (version) do nothing;
