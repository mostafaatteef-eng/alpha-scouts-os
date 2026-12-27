-- 0061_announcements.sql — M11: announcements, inside the application only.
--
-- An announcement is a sentence the organisation wants read by a defined group of people: everyone, one stage, one
-- unit, or the holders of one role. It is written here, it is read here, and it never leaves the system — no SMS, no
-- email, no WhatsApp (ADR-019). The table holds no attachment: file storage belongs to the documents module, and an
-- announcement that carries a file would need that module's consent and retention rules to say anything about it.
--
-- Six rules shape this file:
--
--   1. **A state is computed once, in one place.** `app.announcement_state` answers draft / scheduled / live /
--      expired / archived from the row's own columns, and both the staff list and the reader's feed ask it. The
--      screen translates the code; it never re-derives it from dates, because two computations of one state
--      disagree the first time a timezone changes.
--   2. **"Live today" is a Cairo day.** `publish_on` and `expires_on` are dates, compared with `app.cairo_today()`,
--      so an announcement published for today is visible from the start of today in Cairo and an expiry date is
--      inclusive — the last day it is still shown. A date computed in the server's local time would appear a day
--      early or a day late for the whole organisation.
--   3. **The audience decides who reads it, and the database answers the question.** `app.announcement_audience_ok`
--      is the only implementation: a member by their own stage and unit, a guardian by their children's, a role by
--      the grant or the appointment that is active today. No screen filters an audience in the browser.
--   4. **A refusal is a code and its parameters.** Every refusal raises `22023` with `message` = a code and
--      `detail` = its parameters as JSON (the shape 0058 set for imports and 0059 for the member form), so the
--      Arabic sentence lives in the locales and a wording change is never a migration.
--   5. **Archiving is final and keeps its reason.** An archived announcement is out of every list, cannot be edited
--      back into life, and says who archived it and why — the check constraint refuses the state without them.
--   6. **The permission is the module's own.** `announcements.view` and `announcements.manage` are granted to the
--      four roles that own communication today (admin, gsl, dgsl, media). Additive only: no existing permission,
--      grant or function is altered, and `public.has_permission` is untouched.

-- ---------------------------------------------------------------- the table

create table if not exists announcements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  title_ar text not null,
  title_en text,
  body_ar text not null,
  body_en text,
  -- The audience is one kind and its one target. A row cannot say "stage Baraem and also the leaders": that is two
  -- announcements, and one row with two meanings cannot be read back as either.
  audience_kind text not null check (audience_kind in ('all', 'stage', 'unit', 'role')),
  audience_stage_id uuid references scout_stages(id) on delete restrict,
  audience_unit_id uuid references units(id) on delete restrict,
  audience_role text references roles(code) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  -- Dates, not timestamps: the organisation publishes for a day, and a day is the same day for everyone in Cairo.
  publish_on date not null,
  expires_on date,
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  archived_at timestamptz,
  archived_by uuid references profiles(id),
  archive_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint announcements_title_ck check (btrim(title_ar) <> ''),
  constraint announcements_body_ck check (btrim(body_ar) <> ''),
  constraint announcements_audience_ck check (
    (audience_kind = 'all'   and audience_stage_id is null and audience_unit_id is null and audience_role is null)
    or (audience_kind = 'stage' and audience_stage_id is not null and audience_unit_id is null and audience_role is null)
    or (audience_kind = 'unit'  and audience_unit_id is not null and audience_stage_id is null and audience_role is null)
    or (audience_kind = 'role'  and audience_role is not null and audience_stage_id is null and audience_unit_id is null)
  ),
  -- An expiry equal to the publication day is a one-day announcement, and it is allowed.
  constraint announcements_window_ck check (expires_on is null or expires_on >= publish_on),
  constraint announcements_archived_ck check (
    status <> 'archived'
    or (archived_at is not null and archived_by is not null
        and archive_reason is not null and btrim(archive_reason) <> '')
  )
);

comment on table announcements is
  'In-app announcements (M11). One audience per row, a Cairo publication day, an optional inclusive expiry day.';
comment on column announcements.publish_on is
  'The first Cairo day the announcement is shown. A future date is a scheduled announcement, not a visible one.';
comment on column announcements.expires_on is
  'The last Cairo day the announcement is shown, inclusive. NULL means it does not expire.';

create index if not exists announcements_feed_idx on announcements (organization_id, status, publish_on desc);
create index if not exists announcements_audience_idx
  on announcements (audience_kind, audience_stage_id, audience_unit_id, audience_role);

drop trigger if exists announcements_touch on announcements;
create trigger announcements_touch before update on announcements
  for each row execute function app.touch_updated_at();

alter table announcements enable row level security;

-- The table is read by staff and written by nobody: every write goes through a function below, so the rules cannot be
-- skipped by a client that talks to the table directly.
revoke all on announcements from anon, authenticated;
grant select on announcements to authenticated;

drop policy if exists announcements_staff_read on announcements;
create policy announcements_staff_read on announcements
  for select to authenticated
  using (app.is_admin() or app.has_permission('announcements.view'));

-- ---------------------------------------------------------------- the permission

insert into permissions (code, module, description) values
  ('announcements.view',   'announcements', 'Announcements - see the list, including drafts'),
  ('announcements.manage', 'announcements', 'Announcements - create, edit and archive')
on conflict (code) do nothing;

-- The four roles that already own communication: the two group leaders and the media commissioner hold
-- `communication.manage` from 0039, and `admin` carries the catalogue's template. Nothing is removed here.
insert into role_permissions (role_code, permission_code)
select r.code, p.code
from (values ('admin'), ('gsl'), ('dgsl'), ('media')) as r(code)
cross join (values ('announcements.view'), ('announcements.manage')) as p(code)
where exists (select 1 from roles ro where ro.code = r.code)
on conflict do nothing;

-- ---------------------------------------------------------------- the state, computed once

create or replace function app.announcement_state(p_status text, p_publish_on date, p_expires_on date)
returns text
language sql
stable
as $$
  select case
    when p_status = 'archived' then 'archived'
    when p_status = 'draft' then 'draft'
    when p_publish_on > app.cairo_today() then 'scheduled'
    when p_expires_on is not null and p_expires_on < app.cairo_today() then 'expired'
    else 'live'
  end
$$;

revoke all on function app.announcement_state(text, date, date) from public;

comment on function app.announcement_state(text, date, date) is
  'draft | scheduled | live | expired | archived, from the row and the Cairo day. The one implementation.';

-- ---------------------------------------------------------------- who an announcement is for

-- A member's own stages and the stages of the children they are a guardian of. A guardian reads what concerns their
-- child, which is the same reason the parent portal exists.
create or replace function app.person_stage_ids(p_user uuid)
returns table (stage_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select m.stage_id from public.members m where m.user_id = p_user
  union
  select m.stage_id from public.members m
    join public.member_guardians mg on mg.member_id = m.id
    join public.guardians g on g.id = mg.guardian_id
   where g.user_id = p_user
$$;

create or replace function app.person_unit_ids(p_user uuid)
returns table (unit_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select m.unit_id from public.members m where m.user_id = p_user
  union
  select m.unit_id from public.members m
    join public.member_guardians mg on mg.member_id = m.id
    join public.guardians g on g.id = mg.guardian_id
   where g.user_id = p_user
$$;

-- Not `app.has_role`: that answers "does this user hold the admin role", reads only `user_roles`, and ignores both an
-- expiry date and an appointment. An audience asks a different question — is this person in this group today — so the
-- answer covers a grant that has not expired and an appointment that is still running (0042).
create or replace function app.holds_role(p_user uuid, p_role text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_user and ur.role_code = p_role
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
  ) or exists (
    select 1 from public.leadership_positions lp
      join public.position_definitions pd on pd.id = lp.position_definition_id
    where lp.user_id = p_user and pd.role_code = p_role
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
  )
$$;

create or replace function app.announcement_audience_ok(
  p_kind text,
  p_stage uuid,
  p_unit uuid,
  p_role text,
  p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case p_kind
    when 'all' then p_user is not null
    when 'stage' then p_user is not null and exists (select 1 from app.person_stage_ids(p_user) s where s.stage_id = p_stage)
    when 'unit' then p_user is not null and exists (select 1 from app.person_unit_ids(p_user) u where u.unit_id = p_unit)
    when 'role' then p_user is not null and app.holds_role(p_user, p_role)
    else false
  end
$$;

revoke all on function app.person_stage_ids(uuid) from public;
revoke all on function app.person_unit_ids(uuid) from public;
revoke all on function app.holds_role(uuid, text) from public;
revoke all on function app.announcement_audience_ok(text, uuid, uuid, text, uuid) from public;

-- ---------------------------------------------------------------- what the staff screen reads

create or replace function app.announcements_admin(p_organization uuid)
returns table (
  id uuid,
  title_ar text,
  title_en text,
  body_ar text,
  body_en text,
  audience_kind text,
  audience_stage_id uuid,
  audience_unit_id uuid,
  audience_role text,
  stage_name_ar text,
  unit_name_ar text,
  role_name_ar text,
  status text,
  state text,
  publish_on date,
  expires_on date,
  created_by_name text,
  created_at timestamptz,
  updated_at timestamptz,
  archived_at timestamptz,
  archive_reason text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('announcements.view')) then
    raise exception 'not allowed to read the announcements list' using errcode = '42501';
  end if;

  return query
    select a.id, a.title_ar, a.title_en, a.body_ar, a.body_en,
           a.audience_kind, a.audience_stage_id, a.audience_unit_id, a.audience_role,
           st.name_ar, u.name_ar, r.name_ar,
           a.status, app.announcement_state(a.status, a.publish_on, a.expires_on),
           a.publish_on, a.expires_on,
           p.full_name_ar, a.created_at, a.updated_at, a.archived_at, a.archive_reason
    from announcements a
    left join scout_stages st on st.id = a.audience_stage_id
    left join units u on u.id = a.audience_unit_id
    left join roles r on r.code = a.audience_role
    left join profiles p on p.id = a.created_by
    where a.organization_id = p_organization
    order by a.created_at desc;
end $$;

revoke all on function app.announcements_admin(uuid) from public;
grant execute on function app.announcements_admin(uuid) to authenticated;

-- ---------------------------------------------------------------- what the form needs

-- The three lists the audience picker offers, in one answer and behind one permission: a person who may write an
-- announcement may choose its audience without also being granted `roles.view` or the organisation module.
create or replace function app.announcement_options(p_organization uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_body jsonb;
begin
  if not (app.is_admin() or app.has_permission('announcements.manage')) then
    raise exception 'not allowed to write an announcement' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'stages', coalesce((
      select jsonb_agg(jsonb_build_object('id', st.id, 'code', st.code, 'name_ar', st.name_ar, 'gender', st.gender::text)
                       order by st.sort_order, st.name_ar)
      from scout_stages st where st.organization_id = p_organization), '[]'::jsonb),
    'units', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'code', u.code, 'name_ar', u.name_ar,
                                          'stage_id', u.stage_id, 'section_name_ar', s.name_ar)
                       order by s.sort_order, u.name_ar)
      from units u join organizational_sections s on s.id = u.section_id
      where s.organization_id = p_organization), '[]'::jsonb),
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('code', r.code, 'name_ar', r.name_ar) order by r.name_ar)
      from roles r), '[]'::jsonb)
  ) into v_body;

  return v_body;
end $$;

revoke all on function app.announcement_options(uuid) from public;
grant execute on function app.announcement_options(uuid) to authenticated;

-- ---------------------------------------------------------------- writing one

create or replace function app.announcement_save(
  p_organization uuid,
  p_payload jsonb,
  p_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_title_ar text;
  v_title_en text;
  v_body_ar text;
  v_body_en text;
  v_kind text;
  v_stage uuid;
  v_unit uuid;
  v_role text;
  v_status text;
  v_publish text;
  v_expires text;
  v_row announcements%rowtype;
  v_state text;
begin
  if not (app.is_admin() or app.has_permission('announcements.manage')) then
    raise exception 'not allowed to write an announcement' using errcode = '42501';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    perform app.save_problem('announcement_missing');
  end if;

  v_title_ar := btrim(coalesce(p_payload ->> 'title_ar', ''));
  v_title_en := nullif(btrim(coalesce(p_payload ->> 'title_en', '')), '');
  v_body_ar := btrim(coalesce(p_payload ->> 'body_ar', ''));
  v_body_en := nullif(btrim(coalesce(p_payload ->> 'body_en', '')), '');
  v_kind := lower(btrim(coalesce(p_payload ->> 'audience_kind', '')));
  v_stage := nullif(btrim(coalesce(p_payload ->> 'audience_stage_id', '')), '')::uuid;
  v_unit := nullif(btrim(coalesce(p_payload ->> 'audience_unit_id', '')), '')::uuid;
  v_role := nullif(btrim(coalesce(p_payload ->> 'audience_role', '')), '');
  v_status := lower(btrim(coalesce(p_payload ->> 'status', 'draft')));
  v_publish := btrim(coalesce(p_payload ->> 'publish_on', ''));
  v_expires := btrim(coalesce(p_payload ->> 'expires_on', ''));

  if v_title_ar = '' then perform app.save_problem('title_required'); end if;
  if v_body_ar = '' then perform app.save_problem('body_required'); end if;

  if v_status not in ('draft', 'published') then
    perform app.save_problem('status_invalid', jsonb_build_object('status', v_status));
  end if;

  if v_publish = '' then
    perform app.save_problem('publish_date_required');
  elsif v_publish !~ '^\d{4}-\d{2}-\d{2}$' then
    perform app.save_problem('publish_date_format');
  else
    begin
      perform v_publish::date;
    exception when others then
      perform app.save_problem('publish_date_invalid');
    end;
  end if;

  if v_expires <> '' then
    if v_expires !~ '^\d{4}-\d{2}-\d{2}$' then
      perform app.save_problem('expiry_date_format');
    else
      begin
        perform v_expires::date;
      exception when others then
        perform app.save_problem('expiry_date_invalid');
      end;
    end if;
    if v_expires::date < v_publish::date then
      perform app.save_problem('expiry_before_publish');
    end if;
  end if;

  -- One kind, one target. The other two targets are dropped here rather than refused, because a form that switched
  -- from "unit" to "stage" still holds the unit it no longer means.
  if v_kind = 'all' then
    v_stage := null; v_unit := null; v_role := null;
  elsif v_kind = 'stage' then
    v_unit := null; v_role := null;
    if v_stage is null then perform app.save_problem('audience_target_required', jsonb_build_object('kind', v_kind)); end if;
    if not exists (select 1 from scout_stages st where st.id = v_stage and st.organization_id = p_organization) then
      perform app.save_problem('stage_not_found');
    end if;
  elsif v_kind = 'unit' then
    v_stage := null; v_role := null;
    if v_unit is null then perform app.save_problem('audience_target_required', jsonb_build_object('kind', v_kind)); end if;
    if not exists (
      select 1 from units u join organizational_sections s on s.id = u.section_id
      where u.id = v_unit and s.organization_id = p_organization) then
      perform app.save_problem('unit_not_found');
    end if;
  elsif v_kind = 'role' then
    v_stage := null; v_unit := null;
    if v_role is null then perform app.save_problem('audience_target_required', jsonb_build_object('kind', v_kind)); end if;
    if not exists (select 1 from roles r where r.code = v_role) then
      perform app.save_problem('role_not_found', jsonb_build_object('role', v_role));
    end if;
  else
    perform app.save_problem('audience_kind_invalid', jsonb_build_object('kind', v_kind));
  end if;

  if p_id is null then
    insert into announcements (organization_id, title_ar, title_en, body_ar, body_en,
                               audience_kind, audience_stage_id, audience_unit_id, audience_role,
                               status, publish_on, expires_on, created_by)
    values (p_organization, v_title_ar, v_title_en, v_body_ar, v_body_en,
            v_kind, v_stage, v_unit, v_role,
            v_status, v_publish::date, nullif(v_expires, '')::date, app.current_user_id())
    returning * into v_row;
  else
    select * into v_row from announcements a
      where a.id = p_id and a.organization_id = p_organization for update;
    if not found then
      perform app.save_problem('announcement_not_found');
    end if;
    -- Archiving is final: a withdrawn announcement is not edited back into life, it is written again.
    if v_row.status = 'archived' then
      perform app.save_problem('announcement_archived');
    end if;

    update announcements a set
      title_ar = v_title_ar,
      title_en = v_title_en,
      body_ar = v_body_ar,
      body_en = v_body_en,
      audience_kind = v_kind,
      audience_stage_id = v_stage,
      audience_unit_id = v_unit,
      audience_role = v_role,
      status = v_status,
      publish_on = v_publish::date,
      expires_on = nullif(v_expires, '')::date,
      updated_by = app.current_user_id()
    where a.id = p_id
    returning * into v_row;
  end if;

  v_state := app.announcement_state(v_row.status, v_row.publish_on, v_row.expires_on);

  perform app.audit_write(
    case when p_id is null then 'announcements.created' else 'announcements.updated' end,
    'announcements', v_row.id, case when p_id is null then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'audience_kind', v_row.audience_kind,
                       'status', v_row.status, 'state', v_state),
    'internal');

  return jsonb_build_object('announcement_id', v_row.id, 'status', v_row.status, 'state', v_state);
end $$;

revoke all on function app.announcement_save(uuid, jsonb, uuid) from public;
grant execute on function app.announcement_save(uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- archiving one

create or replace function app.announcement_archive(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row announcements%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not (app.is_admin() or app.has_permission('announcements.manage')) then
    raise exception 'not allowed to archive an announcement' using errcode = '42501';
  end if;

  select * into v_row from announcements a where a.id = p_id for update;
  if not found then
    perform app.save_problem('announcement_not_found');
  end if;
  if v_row.status = 'archived' then
    perform app.save_problem('already_archived');
  end if;
  if v_reason = '' then
    perform app.save_problem('reason_required');
  end if;

  update announcements a set
    status = 'archived',
    archived_at = now(),
    archived_by = app.current_user_id(),
    archive_reason = v_reason
  where a.id = p_id;

  perform app.audit_write('announcements.archived', 'announcements', p_id, 'archive', 'success',
    jsonb_build_object('organization_id', v_row.organization_id, 'audience_kind', v_row.audience_kind),
    'internal');

  return jsonb_build_object('announcement_id', p_id, 'state', 'archived');
end $$;

revoke all on function app.announcement_archive(uuid, text) from public;
grant execute on function app.announcement_archive(uuid, text) to authenticated;

-- ---------------------------------------------------------------- what a person reads

-- The feed. No permission is asked: an announcement is addressed to an audience, and belonging to that audience is the
-- whole entitlement. A draft is never returned, an expired one is never returned, and one scheduled for tomorrow is
-- not returned today — all three from `app.announcement_state`, so the list and the state chip cannot disagree.
create or replace function app.my_announcements(p_organization uuid)
returns table (
  id uuid,
  title_ar text,
  title_en text,
  body_ar text,
  body_en text,
  audience_kind text,
  publish_on date,
  expires_on date
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_user uuid := app.current_user_id();
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  return query
    select a.id, a.title_ar, a.title_en, a.body_ar, a.body_en, a.audience_kind, a.publish_on, a.expires_on
    from announcements a
    where a.organization_id = p_organization
      and app.announcement_state(a.status, a.publish_on, a.expires_on) = 'live'
      and app.announcement_audience_ok(a.audience_kind, a.audience_stage_id, a.audience_unit_id, a.audience_role, v_user)
    order by a.publish_on desc, a.created_at desc;
end $$;

revoke all on function app.my_announcements(uuid) from public;
grant execute on function app.my_announcements(uuid) to authenticated;

-- ---------------------------------------------------------------- public wrappers
-- Invoker rights: the identity stays the session's, and every rule above still runs inside the definer function.

create or replace function public.announcements_admin(p_organization uuid)
returns table (
  id uuid, title_ar text, title_en text, body_ar text, body_en text,
  audience_kind text, audience_stage_id uuid, audience_unit_id uuid, audience_role text,
  stage_name_ar text, unit_name_ar text, role_name_ar text,
  status text, state text, publish_on date, expires_on date,
  created_by_name text, created_at timestamptz, updated_at timestamptz,
  archived_at timestamptz, archive_reason text
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.announcements_admin(p_organization) $$;

create or replace function public.announcement_options(p_organization uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.announcement_options(p_organization) $$;

create or replace function public.announcement_save(p_organization uuid, p_payload jsonb, p_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.announcement_save(p_organization, p_payload, p_id) $$;

create or replace function public.announcement_archive(p_id uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.announcement_archive(p_id, p_reason) $$;

create or replace function public.my_announcements(p_organization uuid)
returns table (
  id uuid, title_ar text, title_en text, body_ar text, body_en text,
  audience_kind text, publish_on date, expires_on date
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_announcements(p_organization) $$;

revoke all on function public.announcements_admin(uuid) from public, anon;
revoke all on function public.announcement_options(uuid) from public, anon;
revoke all on function public.announcement_save(uuid, jsonb, uuid) from public, anon;
revoke all on function public.announcement_archive(uuid, text) from public, anon;
revoke all on function public.my_announcements(uuid) from public, anon;
grant execute on function public.announcements_admin(uuid) to authenticated;
grant execute on function public.announcement_options(uuid) to authenticated;
grant execute on function public.announcement_save(uuid, jsonb, uuid) to authenticated;
grant execute on function public.announcement_archive(uuid, text) to authenticated;
grant execute on function public.my_announcements(uuid) to authenticated;
