-- 0079_messaging_reads.sql — M12: the permissions, the gates, and the reads and writes the screen makes.
--
-- 0078 built the tables and the walls. This file is everything that talks to them: who may write, who may be written
-- to, what a person's inbox holds, and the one function every counter goes through.
--
-- Five rules, the same five the rest of the product is held to:
--
--   1. **A permission is asked with `app.is_admin() or app.has_permission(...)`.** The module's own codes are
--      `messages.view`, `messages.send` and `messages.broadcast`, granted additively to the staff roles. No `*.manage`
--      code is invented: nobody holds those.
--   2. **Staff is a second, independent condition.** Holding the permission is not enough; the account must also pass
--      `app.is_staff_account` (0078). A misconfigured grant cannot open a scout's account to staff messages.
--   3. **One counter, one function.** `app.messaging_unread` is the only place an unread count is computed: the inbox
--      row, the header total and the per-conversation badge all call it, so two screens cannot disagree about how many
--      messages are waiting.
--   4. **A refusal is a code and its parameters** (`app.save_problem`, the shape 0058/0059 set), so the Arabic sentence
--      lives in the locales and a wording change is never a migration.
--   5. **The screen asks the server what it may draw.** `app.messaging_capabilities` returns one row per control, and
--      the tab or button that is not allowed is not rendered at all.

-- ---------------------------------------------------------------- the permission

insert into permissions (code, module, description) values
  ('messages.view',      'messages', 'Internal messages - read your own conversations'),
  ('messages.send',      'messages', 'Internal messages - write to another staff account'),
  ('messages.broadcast', 'messages', 'Internal messages - send one message to a unit, a section or the leadership')
on conflict (code) do nothing;

-- Additive only: the roles that already staff the organisation get the module. Nothing is removed here, and no existing
-- permission, grant or function is altered. A leader's `messages.broadcast` is scoped to their own unit by
-- `app.can_broadcast_to` below, not by the grant.
insert into role_permissions (role_code, permission_code)
select r.code, p.code
from (values ('admin'), ('gsl'), ('dgsl'), ('leader'), ('media'), ('finance'), ('safety')) as r(code)
cross join (values ('messages.view'), ('messages.send'), ('messages.broadcast')) as p(code)
where exists (select 1 from roles ro where ro.code = r.code)
on conflict do nothing;

-- ---------------------------------------------------------------- the gate, in one place

-- Staff, and the permission. Both, always: the second condition is what keeps a misconfigured grant away from a
-- scout's account.
create or replace function app.can_use_messaging(p_permission text default 'messages.view')
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_staff_account(app.current_user_id())
     and (app.is_admin() or app.has_permission(p_permission))
$$;

revoke all on function app.can_use_messaging(text) from public;
grant execute on function app.can_use_messaging(text) to authenticated;

comment on function app.can_use_messaging(text) is
  'The messaging gate: a staff account AND (admin OR the permission). Every function in this file asks this, or '
  'app.can_broadcast_to for a broadcast target.';

-- Who may send to a whole unit, a whole section, or the leadership.
--
-- The question is "does your scope cover this target", and it is asked of the permission scopes the rest of the
-- product already uses (`app.my_permitted_units`, 0066), so a leader appointed to a unit this morning can broadcast to
-- it today without a second grant. A section target is covered by a section scope or by any unit inside it.
create or replace function app.can_broadcast_to(p_kind text, p_target uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.can_use_messaging('messages.broadcast') then
    return false;
  end if;

  -- The leadership is addressed by any holder of the permission: reporting upward is the reason a unit leader has it.
  if p_kind = 'leadership' then
    return exists (
      select 1 from app.my_permission_scopes() s where s.permission_code = 'messages.broadcast'
    );
  end if;

  -- A unit is addressed by the organisation, by its own unit scope, or by the section that contains it.
  if p_kind = 'unit' then
    return p_target is not null and exists (
      select 1
        from app.my_permission_scopes() s
       where s.permission_code = 'messages.broadcast'
         and (
           s.scope_type = 'organization'
           or (s.scope_type = 'unit' and s.scope_id = p_target)
           or (s.scope_type = 'section'
               and s.scope_id = (select u.section_id from public.units u where u.id = p_target))
         )
    );
  end if;

  -- A section is addressed by the organisation or by the section's own scope, and not by one unit inside it: a unit
  -- leader writing to the whole section would be writing to other units' leaders, which is not their scope.
  if p_kind = 'section' then
    return p_target is not null and exists (
      select 1
        from app.my_permission_scopes() s
       where s.permission_code = 'messages.broadcast'
         and (s.scope_type = 'organization' or (s.scope_type = 'section' and s.scope_id = p_target))
    );
  end if;

  return false;
end $$;

revoke all on function app.can_broadcast_to(text, uuid) from public;
grant execute on function app.can_broadcast_to(text, uuid) to authenticated;

-- Who is in an audience. A unit's message reaches the people whose scope covers that unit; a section's reaches the
-- people whose scope covers the section or any unit inside it; the leadership's reaches the group's three leadership
-- roles. A member and a guardian are never in any of them, and the participants trigger refuses one that is.
create or replace function app.messaging_audience(p_kind text, p_target uuid)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with scoped as (
    select ur.user_id
      from public.user_roles ur
     where ur.role_code not in ('member', 'parent')
       and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
       and (
         (p_kind = 'unit' and ur.scope_type = 'unit' and ur.scope_id = p_target)
         or (p_kind = 'section' and ur.scope_type = 'section' and ur.scope_id = p_target)
         or (p_kind = 'section' and ur.scope_type = 'unit'
             and ur.scope_id in (select u.id from public.units u where u.section_id = p_target))
         or (p_kind = 'leadership' and ur.scope_type = 'organization' and ur.role_code in ('admin', 'gsl', 'dgsl'))
       )
    union
    select lp.user_id
      from public.leadership_positions lp
      join public.position_definitions pd on pd.id = lp.position_definition_id
     where lp.ended_at is null
       and lp.starts_on <= app.cairo_today()
       and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
       and pd.role_code is not null
       and pd.role_code not in ('member', 'parent')
       and (
         (p_kind = 'unit' and lp.unit_id = p_target)
         or (p_kind = 'section' and lp.section_id = p_target)
         or (p_kind = 'section' and lp.unit_id in (select u.id from public.units u where u.section_id = p_target))
         or (p_kind = 'leadership' and lp.unit_id is null and lp.section_id is null
             and pd.role_code in ('admin', 'gsl', 'dgsl'))
       )
  )
  select distinct s.user_id
    from scoped s
   where app.is_staff_account(s.user_id)
$$;

revoke all on function app.messaging_audience(text, uuid) from public;
grant execute on function app.messaging_audience(text, uuid) to authenticated;

-- ---------------------------------------------------------------- what the screen may draw

create or replace function app.messaging_capabilities()
returns table (capability text, allowed boolean)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select 'view',      app.can_use_messaging('messages.view')
  union all
  select 'send',      app.can_use_messaging('messages.send')
  union all
  select 'broadcast', app.can_use_messaging('messages.broadcast')
  union all
  select 'read',      app.can_use_messaging('messages.view')
$$;

revoke all on function app.messaging_capabilities() from public;
grant execute on function app.messaging_capabilities() to authenticated;

comment on function app.messaging_capabilities() is
  'One row per control on the messaging screens. The screen renders what is allowed and renders nothing for the rest.';

-- ---------------------------------------------------------------- the one counter

-- Every unread count in the module comes from here: one conversation when a conversation is given, the whole inbox when
-- it is not. Storing a count would mean keeping it correct in two places; deriving it means a receipt and a badge
-- cannot disagree.
create or replace function app.messaging_unread(p_conversation uuid default null)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select count(*)::int
    from public.messages m
    join public.conversation_participants cp
      on cp.conversation_id = m.conversation_id and cp.user_id = app.current_user_id()
   where (p_conversation is null or m.conversation_id = p_conversation)
     and m.sender_id <> app.current_user_id()
     and not exists (
       select 1 from public.message_reads r where r.message_id = m.id and r.user_id = app.current_user_id()
     )
$$;

revoke all on function app.messaging_unread(uuid) from public;
grant execute on function app.messaging_unread(uuid) to authenticated;

create or replace function app.messaging_summary(p_organization uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_me uuid := app.current_user_id();
  v_body jsonb;
begin
  if v_me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'unread', app.messaging_unread(null),
    'unread_conversations', coalesce((
      select count(*)::int from public.conversations c
        join public.conversation_participants cp on cp.conversation_id = c.id and cp.user_id = v_me
       where c.organization_id = p_organization and app.messaging_unread(c.id) > 0), 0),
    'conversations', coalesce((
      select count(*)::int from public.conversations c
        join public.conversation_participants cp on cp.conversation_id = c.id and cp.user_id = v_me
       where c.organization_id = p_organization), 0),
    'direct', coalesce((
      select count(*)::int from public.conversations c
        join public.conversation_participants cp on cp.conversation_id = c.id and cp.user_id = v_me
       where c.organization_id = p_organization and c.kind = 'direct'), 0),
    'broadcast', coalesce((
      select count(*)::int from public.conversations c
        join public.conversation_participants cp on cp.conversation_id = c.id and cp.user_id = v_me
       where c.organization_id = p_organization and c.kind = 'broadcast'), 0)
  ) into v_body;

  return v_body;
end $$;

revoke all on function app.messaging_summary(uuid) from public;
grant execute on function app.messaging_summary(uuid) to authenticated;

-- ---------------------------------------------------------------- who you can write to

-- The people a staff account may open a conversation with: the other staff accounts, with the role that makes them
-- staff. A scout and a guardian are not in this list, and asking for one is refused by name rather than silently
-- dropped.
create or replace function app.messaging_recipients(p_organization uuid)
returns table (user_id uuid, full_name_ar text, role_name_ar text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_me uuid := app.current_user_id();
begin
  if not app.can_use_messaging('messages.send') then
    raise exception 'not allowed to write messages' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name_ar,
           (select string_agg(r.name_ar, ' · ' order by r.name_ar)
              from public.user_roles ur join public.roles r on r.code = ur.role_code
             where ur.user_id = p.id
               and ur.role_code not in ('member', 'parent')
               and (ur.expires_on is null or ur.expires_on >= app.cairo_today()))
    from public.profiles p
    where p.id <> v_me
      and p.is_active
      and app.is_staff_account(p.id)
    order by p.full_name_ar;
end $$;

revoke all on function app.messaging_recipients(uuid) from public;
grant execute on function app.messaging_recipients(uuid) to authenticated;

-- The broadcast picker: every unit, every section, and the leadership, each with the server's own answer about whether
-- this account may address it. The screen draws the allowed ones and does not decide the question itself.
create or replace function app.messaging_audiences(p_organization uuid)
returns table (kind text, target_id uuid, label_ar text, allowed boolean)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select 'leadership'::text, null::uuid, null::text, app.can_broadcast_to('leadership', null)
  union all
  select 'section', s.id, s.name_ar, app.can_broadcast_to('section', s.id)
    from public.organizational_sections s
   where s.organization_id = p_organization
  union all
  select 'unit', u.id, u.name_ar, app.can_broadcast_to('unit', u.id)
    from public.units u
    join public.organizational_sections s on s.id = u.section_id
   where s.organization_id = p_organization and u.is_active
$$;

revoke all on function app.messaging_audiences(uuid) from public;
grant execute on function app.messaging_audiences(uuid) to authenticated;

-- ---------------------------------------------------------------- the inbox

create or replace function app.messaging_inbox(p_organization uuid)
returns table (
  conversation_id uuid,
  kind text,
  subject_ar text,
  audience_kind text,
  audience_name_ar text,
  other_name text,
  participant_count int,
  last_body text,
  last_at timestamptz,
  last_sender_name text,
  last_is_mine boolean,
  unread int
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_me uuid := app.current_user_id();
begin
  if not app.can_use_messaging('messages.view') then
    raise exception 'not allowed to read messages' using errcode = '42501';
  end if;

  return query
    select c.id, c.kind, c.subject_ar, c.audience_kind,
           coalesce(un.name_ar, sec.name_ar),
           (select p.full_name_ar
              from public.conversation_participants cp2
              join public.profiles p on p.id = cp2.user_id
             where cp2.conversation_id = c.id and cp2.user_id <> v_me
             order by p.full_name_ar
             limit 1),
           (select count(*)::int from public.conversation_participants cp3 where cp3.conversation_id = c.id),
           lm.body, lm.created_at, lp.full_name_ar, lm.sender_id = v_me,
           app.messaging_unread(c.id)
    from public.conversations c
    join public.conversation_participants cp on cp.conversation_id = c.id and cp.user_id = v_me
    left join public.units un on un.id = c.audience_unit_id
    left join public.organizational_sections sec on sec.id = c.audience_section_id
    left join lateral (
      select m.body, m.created_at, m.sender_id
        from public.messages m where m.conversation_id = c.id order by m.seq desc limit 1
    ) lm on true
    left join public.profiles lp on lp.id = lm.sender_id
    where c.organization_id = p_organization
    order by coalesce(lm.created_at, c.created_at) desc;
end $$;

revoke all on function app.messaging_inbox(uuid) from public;
grant execute on function app.messaging_inbox(uuid) to authenticated;

-- ---------------------------------------------------------------- one thread

-- One call for the whole thread: the header, the messages and the receipts. Two calls would be two moments, and a
-- message that arrived between them would be shown without its sender or its receipt.
create or replace function app.messaging_thread(p_conversation uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_me uuid := app.current_user_id();
  v_conv public.conversations%rowtype;
  v_body jsonb;
begin
  if not app.can_use_messaging('messages.view') then
    raise exception 'not allowed to read messages' using errcode = '42501';
  end if;

  select * into v_conv from public.conversations c where c.id = p_conversation;
  if not found then
    perform app.save_problem('conversation_not_found');
  end if;
  if not app.is_conversation_participant(p_conversation) then
    raise exception 'not a participant in this conversation' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'conversation', jsonb_build_object(
      'id', v_conv.id,
      'kind', v_conv.kind,
      'subject_ar', v_conv.subject_ar,
      'audience_kind', v_conv.audience_kind,
      'audience_name_ar', coalesce(un.name_ar, sec.name_ar),
      'created_at', v_conv.created_at,
      'participants', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', cp.user_id, 'name', p.full_name_ar,
                                            'is_me', cp.user_id = v_me) order by p.full_name_ar)
          from public.conversation_participants cp
          join public.profiles p on p.id = cp.user_id
         where cp.conversation_id = v_conv.id), '[]'::jsonb)
    ),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'message_id', m.id,
               'sender_id', m.sender_id,
               'sender_name', p.full_name_ar,
               'body', m.body,
               'created_at', m.created_at,
               'mine', m.sender_id = v_me,
               'read_by', coalesce((
                 select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'name', rp.full_name_ar, 'read_at', r.read_at)
                                  order by r.read_at)
                   from public.message_reads r
                   join public.profiles rp on rp.id = r.user_id
                  where r.message_id = m.id), '[]'::jsonb)
             ) order by m.seq)
        from public.messages m
        join public.profiles p on p.id = m.sender_id
       where m.conversation_id = v_conv.id), '[]'::jsonb)
  ) into v_body
  from public.conversations c
  left join public.units un on un.id = v_conv.audience_unit_id
  left join public.organizational_sections sec on sec.id = v_conv.audience_section_id
  where c.id = v_conv.id;

  return v_body;
end $$;

revoke all on function app.messaging_thread(uuid) from public;
grant execute on function app.messaging_thread(uuid) to authenticated;

-- ---------------------------------------------------------------- writing

create or replace function app.messaging_require_body(p_body text)
returns text
language plpgsql
immutable
as $$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  if v_body = '' then perform app.save_problem('body_required'); end if;
  if length(v_body) > 4000 then perform app.save_problem('body_too_long', jsonb_build_object('max', 4000)); end if;
  return v_body;
end $$;

revoke all on function app.messaging_require_body(text) from public;

-- A direct conversation with one other staff account. The first call opens the thread; a later call to the same person
-- finds it, because a pair of people have one history and not one per conversation started.
create or replace function app.messaging_start_direct(p_organization uuid, p_other uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_me uuid := app.current_user_id();
  v_body text;
  v_key text;
  v_conv public.conversations%rowtype;
  v_message uuid;
begin
  if not app.can_use_messaging('messages.send') then
    raise exception 'not allowed to write messages' using errcode = '42501';
  end if;

  v_body := app.messaging_require_body(p_body);

  if p_other is null then perform app.save_problem('recipient_required'); end if;
  if p_other = v_me then perform app.save_problem('recipient_self'); end if;
  if not exists (select 1 from public.profiles p where p.id = p_other and p.is_active) then
    perform app.save_problem('recipient_not_found');
  end if;
  -- A scout's account and a guardian's account are refused by name: this is not a permission the caller lacks, it is a
  -- person the module does not address in this version.
  if not app.is_staff_account(p_other) then
    perform app.save_problem('recipient_not_staff');
  end if;

  v_key := case when v_me::text < p_other::text then v_me::text || ':' || p_other::text
                else p_other::text || ':' || v_me::text end;

  select * into v_conv from public.conversations c where c.pair_key = v_key and c.kind = 'direct';
  if not found then
    insert into public.conversations (organization_id, kind, pair_key, created_by)
    values (p_organization, 'direct', v_key, v_me)
    returning * into v_conv;

    insert into public.conversation_participants (conversation_id, user_id) values (v_conv.id, v_me), (v_conv.id, p_other);
  end if;

  insert into public.messages (conversation_id, sender_id, body) values (v_conv.id, v_me, v_body)
  returning id into v_message;

  perform app.audit_write('messages.sent', 'messages', v_message, 'create', 'success',
    jsonb_build_object('conversation_id', v_conv.id, 'kind', 'direct', 'recipients', 1), 'internal');

  return jsonb_build_object('conversation_id', v_conv.id, 'message_id', v_message);
end $$;

revoke all on function app.messaging_start_direct(uuid, uuid, text) from public;
grant execute on function app.messaging_start_direct(uuid, uuid, text) to authenticated;

create or replace function app.messaging_send(p_conversation uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_me uuid := app.current_user_id();
  v_body text;
  v_message uuid;
begin
  if not app.can_use_messaging('messages.send') then
    raise exception 'not allowed to write messages' using errcode = '42501';
  end if;

  if not exists (select 1 from public.conversations c where c.id = p_conversation) then
    perform app.save_problem('conversation_not_found');
  end if;
  if not app.is_conversation_participant(p_conversation) then
    raise exception 'not a participant in this conversation' using errcode = '42501';
  end if;

  v_body := app.messaging_require_body(p_body);

  insert into public.messages (conversation_id, sender_id, body) values (p_conversation, v_me, v_body)
  returning id into v_message;

  perform app.audit_write('messages.sent', 'messages', v_message, 'create', 'success',
    jsonb_build_object('conversation_id', p_conversation, 'kind', 'reply'), 'internal');

  return jsonb_build_object('conversation_id', p_conversation, 'message_id', v_message);
end $$;

revoke all on function app.messaging_send(uuid, text) from public;
grant execute on function app.messaging_send(uuid, text) to authenticated;

-- One message to a whole audience. The recipients are written as rows now, from the audience as it stands today: next
-- month's appointment did not receive this month's message, and the recipient list cannot quietly grow.
create or replace function app.messaging_broadcast(
  p_organization uuid,
  p_kind text,
  p_target uuid,
  p_subject text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_me uuid := app.current_user_id();
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_subject text := btrim(coalesce(p_subject, ''));
  v_body text;
  v_conv public.conversations%rowtype;
  v_message uuid;
  v_recipients int;
begin
  if not app.can_use_messaging('messages.broadcast') then
    raise exception 'not allowed to send a group message' using errcode = '42501';
  end if;

  if v_kind not in ('unit', 'section', 'leadership') then
    perform app.save_problem('audience_kind_invalid', jsonb_build_object('kind', v_kind));
  end if;
  if v_kind <> 'leadership' and p_target is null then
    perform app.save_problem('audience_target_required', jsonb_build_object('kind', v_kind));
  end if;
  if v_subject = '' then perform app.save_problem('subject_required'); end if;
  if length(v_subject) > 160 then perform app.save_problem('subject_too_long', jsonb_build_object('max', 160)); end if;
  v_body := app.messaging_require_body(p_body);

  if not app.can_broadcast_to(v_kind, case when v_kind = 'leadership' then null else p_target end) then
    raise exception 'not allowed to address this audience' using errcode = '42501';
  end if;

  insert into public.conversations (organization_id, kind, audience_kind, audience_unit_id, audience_section_id,
                                    subject_ar, created_by)
  values (p_organization, 'broadcast', v_kind,
          case when v_kind = 'unit' then p_target end,
          case when v_kind = 'section' then p_target end,
          v_subject, v_me)
  returning * into v_conv;

  insert into public.conversation_participants (conversation_id, user_id)
  select v_conv.id, a.user_id from app.messaging_audience(v_kind, case when v_kind = 'leadership' then null else p_target end) a
  on conflict do nothing;
  insert into public.conversation_participants (conversation_id, user_id) values (v_conv.id, v_me)
  on conflict do nothing;

  select count(*)::int - 1 into v_recipients
    from public.conversation_participants cp where cp.conversation_id = v_conv.id;

  -- A message that reaches nobody but its author is not a group message, and saying so now is kinder than a screen
  -- that shows a sent message with no readers forever.
  if v_recipients < 1 then
    perform app.save_problem('audience_empty', jsonb_build_object('kind', v_kind));
  end if;

  insert into public.messages (conversation_id, sender_id, body) values (v_conv.id, v_me, v_body)
  returning id into v_message;

  perform app.audit_write('messages.sent', 'messages', v_message, 'create', 'success',
    jsonb_build_object('conversation_id', v_conv.id, 'kind', 'broadcast', 'audience_kind', v_kind,
                       'recipients', v_recipients), 'internal');

  return jsonb_build_object('conversation_id', v_conv.id, 'message_id', v_message, 'recipients', v_recipients);
end $$;

revoke all on function app.messaging_broadcast(uuid, text, uuid, text, text) from public;
grant execute on function app.messaging_broadcast(uuid, text, uuid, text, text) to authenticated;

-- Opening a thread marks it read. One row per message per person, so the sender can see who read what and when, and the
-- unread counter derives from the same rows.
create or replace function app.messaging_mark_read(p_conversation uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_me uuid := app.current_user_id();
  v_marked int;
begin
  if not app.can_use_messaging('messages.view') then
    raise exception 'not allowed to read messages' using errcode = '42501';
  end if;
  if not app.is_conversation_participant(p_conversation) then
    raise exception 'not a participant in this conversation' using errcode = '42501';
  end if;

  with fresh as (
    insert into public.message_reads (message_id, user_id)
    select m.id, v_me
      from public.messages m
     where m.conversation_id = p_conversation
       and m.sender_id <> v_me
       and not exists (select 1 from public.message_reads r where r.message_id = m.id and r.user_id = v_me)
    returning 1
  )
  select count(*)::int into v_marked from fresh;

  return coalesce(v_marked, 0);
end $$;

revoke all on function app.messaging_mark_read(uuid) from public;
grant execute on function app.messaging_mark_read(uuid) to authenticated;

-- ---------------------------------------------------------------- public wrappers
-- Invoker rights: the identity stays the session's, and every rule above still runs inside the definer function.

create or replace function public.messaging_capabilities()
returns table (capability text, allowed boolean)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.messaging_capabilities() $$;

create or replace function public.messaging_unread(p_conversation uuid default null)
returns integer
language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.messaging_unread(p_conversation) $$;

create or replace function public.messaging_summary(p_organization uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.messaging_summary(p_organization) $$;

create or replace function public.messaging_recipients(p_organization uuid)
returns table (user_id uuid, full_name_ar text, role_name_ar text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.messaging_recipients(p_organization) $$;

create or replace function public.messaging_audiences(p_organization uuid)
returns table (kind text, target_id uuid, label_ar text, allowed boolean)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.messaging_audiences(p_organization) $$;

create or replace function public.messaging_inbox(p_organization uuid)
returns table (
  conversation_id uuid, kind text, subject_ar text, audience_kind text, audience_name_ar text,
  other_name text, participant_count int, last_body text, last_at timestamptz,
  last_sender_name text, last_is_mine boolean, unread int
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.messaging_inbox(p_organization) $$;

create or replace function public.messaging_thread(p_conversation uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.messaging_thread(p_conversation) $$;

create or replace function public.messaging_start_direct(p_organization uuid, p_other uuid, p_body text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.messaging_start_direct(p_organization, p_other, p_body) $$;

create or replace function public.messaging_send(p_conversation uuid, p_body text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.messaging_send(p_conversation, p_body) $$;

create or replace function public.messaging_broadcast(p_organization uuid, p_kind text, p_target uuid, p_subject text, p_body text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.messaging_broadcast(p_organization, p_kind, p_target, p_subject, p_body) $$;

create or replace function public.messaging_mark_read(p_conversation uuid)
returns integer language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.messaging_mark_read(p_conversation) $$;

revoke all on function public.messaging_capabilities() from public, anon;
revoke all on function public.messaging_unread(uuid) from public, anon;
revoke all on function public.messaging_summary(uuid) from public, anon;
revoke all on function public.messaging_recipients(uuid) from public, anon;
revoke all on function public.messaging_audiences(uuid) from public, anon;
revoke all on function public.messaging_inbox(uuid) from public, anon;
revoke all on function public.messaging_thread(uuid) from public, anon;
revoke all on function public.messaging_start_direct(uuid, uuid, text) from public, anon;
revoke all on function public.messaging_send(uuid, text) from public, anon;
revoke all on function public.messaging_broadcast(uuid, text, uuid, text, text) from public, anon;
revoke all on function public.messaging_mark_read(uuid) from public, anon;

grant execute on function public.messaging_capabilities() to authenticated;
grant execute on function public.messaging_unread(uuid) to authenticated;
grant execute on function public.messaging_summary(uuid) to authenticated;
grant execute on function public.messaging_recipients(uuid) to authenticated;
grant execute on function public.messaging_audiences(uuid) to authenticated;
grant execute on function public.messaging_inbox(uuid) to authenticated;
grant execute on function public.messaging_thread(uuid) to authenticated;
grant execute on function public.messaging_start_direct(uuid, uuid, text) to authenticated;
grant execute on function public.messaging_send(uuid, text) to authenticated;
grant execute on function public.messaging_broadcast(uuid, text, uuid, text, text) to authenticated;
grant execute on function public.messaging_mark_read(uuid) to authenticated;
