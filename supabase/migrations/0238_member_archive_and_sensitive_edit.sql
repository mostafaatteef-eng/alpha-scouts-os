-- 0238_member_archive_and_sensitive_edit.sql — archiving a child's record and editing what identifies them are the
-- owner's acts, not a role's convenience.
--
-- Owner's instruction (relayed by main 2026-12-28): delete and edit of a member's identifying data are his alone.
--
-- What that does NOT mean, and this is why `members.update` stays on the `leader` role:
--   * app.member_save (0059) gates editing an existing member on members.update.
--   * app.member_distribution (0094) gates moving a member between units on members.update.
--   * app.my_capabilities (0076, 0084) reports membersUpdate, which shows or hides the edit and distribution
--     controls on every leader screen.
--   Withdrawing members.update would stop a leader moving a scout between units and editing an ordinary field —
--   their daily work — to protect two things the owner meant specifically. So the permission is untouched and the
--   two sensitive acts get their own gate instead: `members.archive`, which already exists in the catalogue and is
--   held by the `admin` role only. The next person to read this file should not "fix" members.update.
--
-- No hard delete exists and none is added: an archived row stays, with who archived it, when, and why, and the
-- audit log carries the same facts.
--
-- Sensitive edit: identity fields only — the names a child is identified by, date of birth, gender. national_id_enc
-- is deliberately NOT writable here: it is encrypted at rest and writing it needs the encryption path, not a plain
-- update. Contact details live on `guardians`, not `members`, so they are not in this function either.

begin;

alter table members add column if not exists archived_at timestamptz;
alter table members add column if not exists archived_by uuid references profiles(id);
alter table members add column if not exists archive_reason text;

comment on column members.archived_at is
  'When the owner archived this record. Null means live. An archived member is never deleted and never hidden from the register.';

create index if not exists members_archived_idx on members (archived_at) where archived_at is not null;

-- ---------------------------------------------------------------- archive / restore

create or replace function app.member_archive(p_member uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not (app.is_admin() or app.has_permission('members.archive', null)) then
    raise exception 'member_archive: not allowed' using errcode = '42501';
  end if;
  if v_reason = '' then
    raise exception 'member_archive: a reason is required' using errcode = '22023';
  end if;

  select * into v_member from members m where m.id = p_member and m.organization_id = app.current_organization_id();
  if not found then
    raise exception 'member_archive: member not found in this organization' using errcode = '22023';
  end if;
  if v_member.archived_at is not null then
    raise exception 'member_archive: already archived' using errcode = '22023';
  end if;

  update members
     set archived_at = now(), archived_by = app.current_user_id(), archive_reason = v_reason
   where id = p_member;

  perform app.audit_write(
    'member.archived', 'members', p_member, 'archive', 'success',
    jsonb_build_object('reason', v_reason, 'scout_code', v_member.scout_code), 'confidential');
end $$;

create or replace function app.member_restore(p_member uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not (app.is_admin() or app.has_permission('members.archive', null)) then
    raise exception 'member_restore: not allowed' using errcode = '42501';
  end if;
  if v_reason = '' then
    raise exception 'member_restore: a reason is required' using errcode = '22023';
  end if;

  select * into v_member from members m where m.id = p_member and m.organization_id = app.current_organization_id();
  if not found then
    raise exception 'member_restore: member not found in this organization' using errcode = '22023';
  end if;
  if v_member.archived_at is null then
    raise exception 'member_restore: not archived' using errcode = '22023';
  end if;

  update members
     set archived_at = null, archived_by = null, archive_reason = null
   where id = p_member;

  perform app.audit_write(
    'member.restored', 'members', p_member, 'restore', 'success',
    jsonb_build_object('reason', v_reason, 'scout_code', v_member.scout_code), 'confidential');
end $$;

-- ---------------------------------------------------------------- sensitive edit

create or replace function app.member_sensitive_update(p_member uuid, p_fields jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_allowed text[] := array['first_name_ar','first_name_en','last_name_ar','last_name_en',
                            'father_name_ar','father_name_en','grandfather_name_ar','grandfather_name_en',
                            'birth_date','gender'];
  v_key text;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_unknown text[];
begin
  if not (app.is_admin() or app.has_permission('members.archive', null)) then
    raise exception 'member_sensitive_update: not allowed' using errcode = '42501';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then
    raise exception 'member_sensitive_update: no fields given' using errcode = '22023';
  end if;

  select array_agg(k) into v_unknown from jsonb_object_keys(p_fields) k where k <> all(v_allowed);
  if v_unknown is not null then
    raise exception 'member_sensitive_update: field(s) not editable here: %', array_to_string(v_unknown, ', ')
      using errcode = '22023';
  end if;

  select * into v_member from members m where m.id = p_member and m.organization_id = app.current_organization_id();
  if not found then
    raise exception 'member_sensitive_update: member not found in this organization' using errcode = '22023';
  end if;

  for v_key in select jsonb_object_keys(p_fields) loop
    v_before := v_before || jsonb_build_object(v_key, to_jsonb(v_member) -> v_key);
    v_after := v_after || jsonb_build_object(v_key, p_fields -> v_key);
  end loop;

  update members m
     set first_name_ar = case when p_fields ? 'first_name_ar' then p_fields->>'first_name_ar' else m.first_name_ar end,
         first_name_en = case when p_fields ? 'first_name_en' then p_fields->>'first_name_en' else m.first_name_en end,
         last_name_ar = case when p_fields ? 'last_name_ar' then p_fields->>'last_name_ar' else m.last_name_ar end,
         last_name_en = case when p_fields ? 'last_name_en' then p_fields->>'last_name_en' else m.last_name_en end,
         father_name_ar = case when p_fields ? 'father_name_ar' then p_fields->>'father_name_ar' else m.father_name_ar end,
         father_name_en = case when p_fields ? 'father_name_en' then p_fields->>'father_name_en' else m.father_name_en end,
         grandfather_name_ar = case when p_fields ? 'grandfather_name_ar' then p_fields->>'grandfather_name_ar' else m.grandfather_name_ar end,
         grandfather_name_en = case when p_fields ? 'grandfather_name_en' then p_fields->>'grandfather_name_en' else m.grandfather_name_en end,
         birth_date = case when p_fields ? 'birth_date' then (p_fields->>'birth_date')::date else m.birth_date end,
         gender = case when p_fields ? 'gender' then (p_fields->>'gender')::app.gender else m.gender end
   where m.id = p_member;

  perform app.audit_write(
    'member.identity_edited', 'members', p_member, 'update', 'success',
    jsonb_build_object('before', v_before, 'after', v_after, 'scout_code', v_member.scout_code), 'confidential');

  return jsonb_build_object('ok', true, 'changed', (select jsonb_object_keys(p_fields)::text limit 1) is not null);
end $$;

-- ---------------------------------------------------------------- what the client calls

create or replace function public.member_archive(p_member uuid, p_reason text)
returns void language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_archive(p_member, p_reason) $$;

create or replace function public.member_restore(p_member uuid, p_reason text)
returns void language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_restore(p_member, p_reason) $$;

create or replace function public.member_sensitive_update(p_member uuid, p_fields jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_sensitive_update(p_member, p_fields) $$;

revoke all on function app.member_archive(uuid, text) from public;
revoke all on function app.member_restore(uuid, text) from public;
revoke all on function app.member_sensitive_update(uuid, jsonb) from public;
grant execute on function app.member_archive(uuid, text) to authenticated;
grant execute on function app.member_restore(uuid, text) to authenticated;
grant execute on function app.member_sensitive_update(uuid, jsonb) to authenticated;

revoke all on function public.member_archive(uuid, text) from public, anon;
revoke all on function public.member_restore(uuid, text) from public, anon;
revoke all on function public.member_sensitive_update(uuid, jsonb) from public, anon;
grant execute on function public.member_archive(uuid, text) to authenticated;
grant execute on function public.member_restore(uuid, text) to authenticated;
grant execute on function public.member_sensitive_update(uuid, jsonb) to authenticated;

commit;
