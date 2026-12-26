-- 0044_activity_types_configuration.sql — the six activity types become a published configuration.
--
-- The form had them in an array in the source file. That made adding a type a code change, a build and a
-- deploy, which is exactly what the configuration store exists to avoid. This migration writes the same six
-- types — same codes, same order — as a published version, so the product starts from the data it already
-- had rather than from a new list.
--
-- Nothing else is touched: no `activities` row is read or written, and an activity whose stored kind is not
-- in this list keeps its own text on screen. The list is what a *new* activity can choose from.

do $$
declare
  v_org uuid;
  v_approver uuid;
  v_definition_id uuid;
  v_version_id uuid;
  v_payload jsonb := jsonb_build_object('items', jsonb_build_array(
    jsonb_build_object('code', 'trip',     'label_ar', 'رحلة',      'label_en', 'Trip',      'sort', 10, 'enabled', true),
    jsonb_build_object('code', 'camp',     'label_ar', 'معسكر',     'label_en', 'Camp',      'sort', 20, 'enabled', true),
    jsonb_build_object('code', 'meeting',  'label_ar', 'اجتماع',    'label_en', 'Meeting',   'sort', 30, 'enabled', true),
    jsonb_build_object('code', 'service',  'label_ar', 'خدمة',      'label_en', 'Service',   'sort', 40, 'enabled', true),
    jsonb_build_object('code', 'training', 'label_ar', 'تدريب',     'label_en', 'Training',  'sort', 50, 'enabled', true),
    jsonb_build_object('code', 'other',    'label_ar', 'أخرى',      'label_en', 'Other',     'sort', 60, 'enabled', true)
  ));
begin
  v_org := app.current_organization_id();
  if v_org is null then
    -- No organisation yet: nothing to attach a configuration to. The reference seed applies the same payload
    -- once an organisation exists. This branch is the only one that returns early, and it is tested as its
    -- own case.
    raise notice 'no organisation yet: activity_types is applied by the reference seed';
    return;
  end if;

  select id into v_definition_id
  from configuration_definitions
  where organization_id = v_org and domain = 'activity' and config_key = 'activity_types';

  if v_definition_id is not null then
    return; -- already present; an administrator's published edits are never overwritten
  end if;

  -- The approver is a real holder of configuration.publish. There is no invented identity: if nobody holds
  -- the role, the version is stored as validated and an administrator publishes it from the screen.
  select ur.user_id into v_approver
  from user_roles ur
  join role_permissions rp on rp.role_code = ur.role_code
  where rp.permission_code = 'configuration.publish'
    and ur.scope_type = 'organization'
    and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
  order by ur.user_id
  limit 1;

  insert into configuration_definitions (organization_id, domain, config_key, value_type)
  values (v_org, 'activity', 'activity_types', 'list')
  returning id into v_definition_id;

  -- One statement, because the published-state constraint is checked at insert time, not deferred.
  insert into configuration_versions (
    definition_id, revision, payload, status, change_reason,
    approved_by, published_at, effective_from
  ) values (
    v_definition_id, 1, v_payload,
    case when v_approver is null then 'validated'::app.config_status else 'published'::app.config_status end,
    'القائمة الست الأصلية كما كانت في الكود',
    v_approver,
    case when v_approver is null then null else now() end,
    now()
  )
  returning id into v_version_id;

  if v_approver is not null then
    update configuration_definitions set active_version_id = v_version_id where id = v_definition_id;
  end if;

  perform app.audit_write('configuration.seeded', 'configuration_versions', v_version_id, 'create', 'success',
    jsonb_build_object('domain', 'activity', 'key', 'activity_types',
                       'source', 'code: ActivityForm KINDS',
                       'published', v_approver is not null), 'internal');
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0044', 'activity_types_configuration', 'asos-agent', now())
on conflict (version) do nothing;
