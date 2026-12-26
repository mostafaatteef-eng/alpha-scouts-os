-- 0039_functional_roles.sql — roles that match the posts the group actually has, and the link that
-- makes an appointment grant anything.
--
-- Today one `leader` role carries every organisation-level post, and `position_definitions.role_code`
-- is null on all sixteen posts, so an appointment grants nothing at all: `has_permission` reaches its
-- `via_appointment` branch, finds no role on the post, and stops. This migration fixes both halves.
--
-- Three parts, each audited:
--   1. ten functional roles, replacing the single `leader` for organisation posts
--   2. every post pointed at the role it acts in (one post deliberately left unset, see below)
--   3. the permissions each role holds, derived from the published RACI v1 (184 tasks, 825
--      assignments): a post that is Accountable or Responsible for a domain's tasks gets that
--      module's working permissions; a post that is only Consulted or Informed gets nothing extra.
--
-- `*.assign` is granted to no role at all. The appointment proof in the harness requires that a
-- leader does not hold `organization.assign` from a role: the appointment itself is what grants it,
-- and with `position_definitions.role_code` now filled, that is exactly what happens.
--
-- Idempotent: roles, posts and mappings are all written with `on conflict` / `is distinct from`, so a
-- second run changes nothing and audits nothing.

select set_config('request.jwt.claims', '{"role":"service_role"}', false);

-- ---------------------------------------------------------------- 1. the roles

create temporary table functional_roles (
  code text primary key,
  name_ar text not null,
  name_en text not null
) on commit drop;

insert into functional_roles (code, name_ar, name_en) values
  ('gsl',           'قائد المجموعة الكشفية',      'Group Scout Leader'),
  ('dgsl',          'نائب قائد المجموعة',          'Deputy Group Scout Leader'),
  ('safety',        'مفوض الحماية والسلامة',       'Safety and Safeguarding Commissioner'),
  ('finance',       'أمين صندوق المجموعة',         'Group Treasurer'),
  ('media',         'مفوض الإعلام والاتصال',       'Media and Communication Commissioner'),
  ('membership',    'مفوض العضوية والشؤون الإدارية','Membership Commissioner'),
  ('programme',     'مفوض البرامج والجودة',        'Programme and Quality Commissioner'),
  ('logistics',     'مفوض اللوجستيات والعهد',      'Logistics Commissioner'),
  ('unit_leader',   'قائد الفريق الكشفي',          'Unit Leader'),
  ('activity_lead', 'مسؤول النشاط',                'Activity Lead');

do $$
declare r record;
begin
  for r in
    with inserted as (
      insert into public.roles (code, name_ar, name_en, is_system)
      select code, name_ar, name_en, true from functional_roles
      on conflict (code) do nothing
      returning code
    )
    select i.code, f.name_ar, f.name_en from inserted i join functional_roles f on f.code = i.code
  loop
    perform app.audit_write('authorization.role_created', 'roles', null, 'insert', 'success',
      jsonb_build_object('role_code', r.code, 'name_ar', r.name_ar, 'source', 'migration 0039'),
      'internal', 'functional role matching a real post');
  end loop;
end $$;

-- ---------------------------------------------------------------- 2. post → role

create temporary table post_roles (
  post_code text primary key,
  role_code text not null,
  basis text not null
) on commit drop;

-- YR (ممثل الشباب) is deliberately absent: it is a representational seat, the RACI gives it
-- responsibility for youth participation and no operational domain, and mapping it to a working role
-- would hand a youth representative permissions the RACI never gave. It stays without a role until
-- that is decided.
insert into post_roles (post_code, role_code, basis) values
  ('GSL',  'gsl',           'raci: accountable for governance, finance, membership'),
  ('DGSL', 'dgsl',          'raci: responsible across most domains'),
  ('SFH',  'safety',        'raci: accountable for safeguarding and health'),
  ('FIN',  'finance',       'raci: responsible for finance'),
  ('COM',  'media',         'raci: responsible for media and communication'),
  ('MAC',  'membership',    'raci: responsible for membership and administration'),
  ('PQC',  'programme',     'raci: responsible for programme and quality'),
  ('OAC',  'programme',     'raci: responsible for external activities and partnerships'),
  ('CSC',  'programme',     'raci: responsible for rovers and community service'),
  ('ASC',  'programme',     'raci: responsible for leadership development'),
  ('LOC',  'logistics',     'raci: responsible for logistics and stores'),
  ('USC',  'logistics',     'raci: responsible for unit support'),
  ('FLC',  'logistics',     'raci: responsible for family relations'),
  ('UL',   'unit_leader',   'raci: responsible and accountable for the unit'),
  ('ACT',  'activity_lead', 'raci: responsible for a single activity');

do $$
declare r record;
begin
  for r in
    with updated as (
      update public.position_definitions pd
         set role_code = pr.role_code
        from post_roles pr
       where pd.code = pr.post_code
         and pd.role_code is distinct from pr.role_code
      returning pd.code, pd.role_code
    )
    select u.code, u.role_code, pr.basis from updated u join post_roles pr on pr.post_code = u.code
  loop
    perform app.audit_write('authorization.post_role_set', 'position_definitions', null, 'update', 'success',
      jsonb_build_object('post_code', r.code, 'role_code', r.role_code, 'basis', r.basis, 'source', 'migration 0039'),
      'internal', 'post pointed at the role it acts in');
  end loop;
end $$;

-- ---------------------------------------------------------------- 3. role → permissions
--
-- The old `leader` role is deprecated as of this migration: no post maps to it any more, and every
-- organisation post has its own functional role above. It is left in place rather than dropped
-- because dropping a role silently removes permissions from anyone still holding it; retiring it is
-- a separate, deliberate step. Do not map new permissions or new posts to `leader`.

-- Only three kinds of permission are used: view (see it), manage (change it), and the named
-- approve/create/update where a screen checks that exact code. `reject` is used once, for the GSL on
-- applications, because refusing an application is a decision the accountable role makes. `submit`,
-- `review`, `export`, `archive` and `assign` are left unset: no screen reads them, and granting them
-- would make the catalogue look complete while nothing checks it.
create temporary table role_permission_plan (
  role_code text not null,
  module text not null,
  actions text[] not null
) on commit drop;

insert into role_permission_plan (role_code, module, actions) values
  -- the accountable role for nearly every domain
  ('gsl', 'organization',  array['view','create','update','manage','archive']),
  ('gsl', 'members',       array['view','manage','approve']),
  ('gsl', 'applications',  array['view','manage','approve','reject']),
  ('gsl', 'activities',    array['view','manage','approve']),
  ('gsl', 'curriculum',    array['view','manage']),
  ('gsl', 'attendance',    array['view']),
  ('gsl', 'progression',   array['view','manage','approve']),
  ('gsl', 'finance',       array['view','approve']),
  ('gsl', 'reports',       array['view']),
  ('gsl', 'meetings',      array['view','manage']),
  ('gsl', 'tasks',         array['view','manage']),
  ('gsl', 'users',         array['view','manage']),
  ('gsl', 'settings',      array['view','manage']),
  ('gsl', 'audit',         array['view']),
  ('gsl', 'media',         array['view','create','update','approve']),
  ('gsl', 'communication', array['view','manage']),
  ('gsl', 'inventory',     array['view']),
  ('gsl', 'documents',     array['view']),
  ('gsl', 'guardians',     array['view']),
  ('gsl', 'safeguarding',  array['view']),
  ('gsl', 'health',        array['view']),
  ('gsl', 'consent',       array['view']),

  -- operations: everything the GSL does except approvals, archiving and system settings
  ('dgsl', 'organization',  array['view','create','update','manage']),
  ('dgsl', 'members',       array['view','manage']),
  ('dgsl', 'applications',  array['view','manage']),
  ('dgsl', 'activities',    array['view','manage']),
  ('dgsl', 'curriculum',    array['view','manage']),
  ('dgsl', 'attendance',    array['view','manage']),
  ('dgsl', 'progression',   array['view','manage']),
  ('dgsl', 'finance',       array['view']),
  ('dgsl', 'reports',       array['view']),
  ('dgsl', 'meetings',      array['view','manage']),
  ('dgsl', 'tasks',         array['view','manage']),
  ('dgsl', 'users',         array['view']),
  ('dgsl', 'audit',         array['view']),
  ('dgsl', 'media',         array['view','create','update']),
  ('dgsl', 'communication', array['view','manage']),
  ('dgsl', 'inventory',     array['view','manage']),
  ('dgsl', 'documents',     array['view','manage']),
  ('dgsl', 'guardians',     array['view','manage']),
  ('dgsl', 'safeguarding',  array['view']),
  ('dgsl', 'health',        array['view']),
  ('dgsl', 'consent',       array['view']),

  -- safeguarding owns consent, including the decision to publish
  ('safety', 'safeguarding', array['view','create','update','manage']),
  ('safety', 'health',       array['view','create','update','manage']),
  ('safety', 'consent',      array['view','manage','approve']),
  ('safety', 'media',        array['view','approve']),
  ('safety', 'reports',      array['view']),
  ('safety', 'documents',    array['view']),

  -- the treasurer executes and records; approval belongs to the GSL. The group's separation of duties
  -- (GSL approves, treasurer executes, a third person reconciles) is the reason finance.approve is
  -- absent here: a treasurer who can approve his own disbursement makes the chain decorative.
  ('finance', 'finance',   array['view','create','update','manage']),
  ('finance', 'reports',   array['view']),
  ('finance', 'documents', array['view']),
  ('finance', 'inventory', array['view']),

  ('media', 'media',         array['view','create','update']),
  ('media', 'communication', array['view','manage']),
  ('media', 'reports',       array['view']),

  ('membership', 'members',      array['view','manage']),
  ('membership', 'applications', array['view','manage']),
  ('membership', 'guardians',    array['view','manage']),
  ('membership', 'progression',  array['view']),
  ('membership', 'reports',      array['view']),

  ('programme', 'activities',  array['view','manage']),
  ('programme', 'curriculum',  array['view','manage']),
  ('programme', 'progression', array['view','manage']),
  ('programme', 'attendance',  array['view']),
  ('programme', 'reports',     array['view']),

  ('logistics', 'inventory', array['view','create','update','manage']),
  ('logistics', 'documents', array['view','manage']),
  ('logistics', 'activities',array['view']),

  -- the unit leader and the activity lead work inside their own scope; the scope itself is enforced
  -- by the functions that take it (can_assign and friends), not by the permission list
  ('unit_leader', 'members',     array['view']),
  ('unit_leader', 'attendance',  array['view','manage']),
  ('unit_leader', 'activities',  array['view','manage']),
  ('unit_leader', 'progression', array['view','manage']),
  ('unit_leader', 'reports',     array['view']),

  ('activity_lead', 'attendance', array['view','manage']),
  ('activity_lead', 'activities', array['view']);

-- Expand to codes, and refuse to run if the plan names something the catalogue does not have.
create temporary table planned_permissions on commit drop as
select p.role_code, p.module || '.' || a.action as permission_code, p.module, a.action
from role_permission_plan p
cross join lateral unnest(p.actions) as a(action);

do $$
declare v_bad text;
begin
  select string_agg(distinct pp.permission_code, ', ') into v_bad
  from planned_permissions pp
  where not exists (select 1 from public.permissions perm where perm.code = pp.permission_code);
  if v_bad is not null then
    raise exception '0039: the plan names permissions that are not in the catalogue: %', v_bad using errcode = '22023';
  end if;
  if exists (select 1 from planned_permissions where action = 'assign') then
    raise exception '0039: assign must not be granted to a role' using errcode = '22023';
  end if;
end $$;

do $$
declare r record;
begin
  for r in
    with inserted as (
      insert into public.role_permissions (role_code, permission_code)
      select role_code, permission_code from planned_permissions
      on conflict do nothing
      returning role_code, permission_code
    )
    select role_code, permission_code from inserted
  loop
    perform app.audit_write('authorization.permission_mapped', 'role_permissions', null, 'insert', 'success',
      jsonb_build_object('role_code', r.role_code, 'permission_code', r.permission_code, 'source', 'migration 0039'),
      'internal', 'functional role permission from the RACI');
  end loop;
end $$;
