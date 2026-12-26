-- 0012_permission_catalog.sql — permission catalogue, role templates, and the
-- effective-permission resolver that powers the matrix and the preview screen.
--
-- The owner's action set is fixed: view, create, update, archive, submit, review,
-- approve, reject, export, assign, manage. Nothing is inherited implicitly: a
-- permission is granted explicitly or not at all.

-- Permission codes are namespaced with a dot (module.action), so widen the
-- identifier pattern from 0002 to allow it.
alter table permissions drop constraint if exists permissions_code_check;
alter table permissions add constraint permissions_code_check check (code ~ '^[a-z0-9_.]{3,64}$');

insert into permissions (code, module, description)
select m.code || '.' || a.action, m.code, m.name_en || ' - ' || a.action
from (values
  ('organization','Organization'), ('members','Members'), ('applications','Membership applications'),
  ('guardians','Guardians'), ('attendance','Attendance'), ('activities','Activities'),
  ('finance','Finance'), ('inventory','Inventory'), ('curriculum','Curriculum'),
  ('progression','Badges and progression'), ('tasks','Tasks and RACI'), ('meetings','Meetings'),
  ('safeguarding','Safeguarding'), ('health','Health records'), ('consent','Consent'),
  ('documents','Documents'), ('reports','Reports'), ('communication','Communication'),
  ('media','Media'), ('audit','Audit log'), ('users','Users and roles'), ('settings','Settings')
) as m(code, name_en)
cross join (values
  ('view'),('create'),('update'),('archive'),('submit'),
  ('review'),('approve'),('reject'),('export'),('assign'),('manage')
) as a(action)
on conflict (code) do nothing;

-- System roles. Seeded here so a fresh database has the roles the templates use.
insert into roles (code, name_ar, name_en, is_system) values
  ('admin','مدير النظام','Administrator',true),
  ('leader','قائد','Leader',true),
  ('member','عضو','Member',true),
  ('parent','ولي أمر','Guardian',true),
  ('finance','مسؤول مالي','Finance officer',true),
  ('safety','مسؤول حماية','Safeguarding officer',true)
on conflict (code) do nothing;

-- Role templates, deliberately narrow.
insert into role_permissions (role_code, permission_code)
select r.role_code, p.code
from (values
  ('admin','organization'), ('admin','members'), ('admin','applications'), ('admin','guardians'),
  ('admin','attendance'), ('admin','activities'), ('admin','finance'), ('admin','inventory'),
  ('admin','curriculum'), ('admin','progression'), ('admin','tasks'), ('admin','meetings'),
  ('admin','consent'), ('admin','documents'), ('admin','reports'), ('admin','communication'),
  ('admin','media'), ('admin','audit'), ('admin','users'), ('admin','settings'),
  ('leader','members'), ('leader','attendance'), ('leader','activities'), ('leader','progression'),
  ('leader','tasks'), ('leader','meetings'), ('leader','reports'), ('leader','consent'),
  ('finance','finance'), ('finance','reports'), ('finance','inventory'),
  ('safety','safeguarding'), ('safety','health'), ('safety','consent'),
  ('member','documents'), ('parent','consent'), ('parent','documents')
) as r(role_code, module)
join permissions p on p.module = r.module
where (p.code like '%.view' or p.code like '%.create' or p.code like '%.update')
  -- Safeguarding case management is never granted by template: assigning a case is an
  -- explicit, recorded override, so access to a child's case is always attributable.
  -- Excluded in the filter rather than inserted then deleted, so re-running this
  -- migration can never remove a hand-granted row.
  and p.code <> 'safeguarding.manage'
on conflict do nothing;

create or replace function app.effective_permissions(p_user uuid)
returns table (permission_code text, module text, source text, scope_type app.scope_type, scope_id uuid)
language sql stable security definer set search_path = public, app as $$
  with denied as (
    select o.permission_code from permission_overrides o
    where o.user_id = p_user and o.effect = 'deny'
      and (o.expires_at is null or o.expires_at > now())
  ),
  allowed as (
    select o.permission_code, 'override'::text as source, o.scope_type, o.scope_id
    from permission_overrides o
    where o.user_id = p_user and o.effect = 'allow'
      and (o.expires_at is null or o.expires_at > now())
  ),
  delegated as (
    select rp.permission_code, 'delegation'::text as source, d.scope_type, d.scope_id
    from delegations d
    join role_permissions rp on rp.role_code = d.role_code
    where d.to_user_id = p_user and d.revoked_at is null
      and now() between d.starts_at and d.ends_at
  ),
  roled as (
    select rp.permission_code, 'role:' || ur.role_code as source, ur.scope_type, ur.scope_id
    from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    where ur.user_id = p_user and (ur.expires_on is null or ur.expires_on >= current_date)
  )
  select u.permission_code, p.module, u.source, u.scope_type, u.scope_id
  from (select * from allowed union all select * from delegated union all select * from roled) u
  join permissions p on p.code = u.permission_code
  where u.permission_code not in (select permission_code from denied)
$$;

grant execute on function app.effective_permissions(uuid) to authenticated;
