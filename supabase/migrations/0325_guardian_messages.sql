-- 0325 - a message the organisation sends to every guardian, read by the guardians themselves.
--
-- Why: the guardian portal has attendance, announcements and (0324) certificates, and the one thing a parent asks next
-- is what the group wrote to them. The messaging module cannot carry it as it stands: every recipient is a
-- `conversation_participants` row, and `app.conversation_participants_guard()` refuses a non-staff account by name -
-- deliberately, because a staff conversation must never acquire a member or a guardian as a party.
--
-- The decision this migration implements (the owner's, through the parent, 2026-12-30): a guardian is NOT a party to a
-- conversation. A broadcast addressed to `guardians` has exactly one participant - the staff account that wrote it, so
-- it appears in their own inbox like any other broadcast - and the guardians read it through their own function,
-- `app.guardian_messages()`, which answers for the caller's own children's organisation. Nothing about the
-- conversation model changes: no participant rows for guardians, no new table, and the guard trigger is left exactly
-- as it is, which is why no guardian can ever end up in `conversation_participants`.
--
-- The one thing this shape does not carry is "who read it": read receipts are participant rows, and a guardian is not a
-- participant. That was accepted for this version; a broadcast to guardians has no read receipt, and the admin's screen
-- says so rather than showing a count of zero as if nobody had opened it.
--
-- The assertions below check the shape this migration produced - the constraints, the two functions' own definitions,
-- and who may execute them - never a row in production.

begin;

-- The audience kind gains one value, and the pairing rule gains one line: a guardians broadcast names no unit and no
-- section, because it is addressed to the organisation.
alter table public.conversations drop constraint conversations_audience_kind_check;
alter table public.conversations add constraint conversations_audience_kind_check
  check (audience_kind = any (array['unit'::text, 'section'::text, 'leadership'::text, 'guardians'::text]));

alter table public.conversations drop constraint conversations_audience_ck;
alter table public.conversations add constraint conversations_audience_ck
  check (
    (audience_kind is null and audience_unit_id is null and audience_section_id is null)
    or (audience_kind = 'leadership'::text and audience_unit_id is null and audience_section_id is null)
    or (audience_kind = 'guardians'::text and audience_unit_id is null and audience_section_id is null)
    or (audience_kind = 'unit'::text and audience_unit_id is not null and audience_section_id is null)
    or (audience_kind = 'section'::text and audience_section_id is not null and audience_unit_id is null)
  );

-- Who may address the guardians: the organisation, and only the organisation. This audience is the people outside the
-- staff, so it is not a unit leader's to send - the same reasoning that stops a unit leader writing to a whole section.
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

  -- Every guardian of the organisation: organisation scope only.
  if p_kind = 'guardians' then
    return exists (
      select 1
        from app.my_permission_scopes() s
       where s.permission_code = 'messages.broadcast'
         and s.scope_type = 'organization'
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

create or replace function app.messaging_broadcast(p_organization uuid, p_kind text, p_target uuid, p_subject text, p_body text)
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

  if v_kind not in ('unit', 'section', 'leadership', 'guardians') then
    perform app.save_problem('audience_kind_invalid', jsonb_build_object('kind', v_kind));
  end if;
  if v_kind not in ('leadership', 'guardians') and p_target is null then
    perform app.save_problem('audience_target_required', jsonb_build_object('kind', v_kind));
  end if;
  if v_subject = '' then perform app.save_problem('subject_required'); end if;
  if length(v_subject) > 160 then perform app.save_problem('subject_too_long', jsonb_build_object('max', 160)); end if;
  v_body := app.messaging_require_body(p_body);

  if not app.can_broadcast_to(v_kind, case when v_kind in ('leadership', 'guardians') then null else p_target end) then
    raise exception 'not allowed to address this audience' using errcode = '42501';
  end if;

  insert into public.conversations (organization_id, kind, audience_kind, audience_unit_id, audience_section_id,
                                    subject_ar, created_by)
  values (p_organization, 'broadcast', v_kind,
          case when v_kind = 'unit' then p_target end,
          case when v_kind = 'section' then p_target end,
          v_subject, v_me)
  returning * into v_conv;

  -- The author is a participant of their own broadcast either way: it is the copy that appears in their inbox.
  insert into public.conversation_participants (conversation_id, user_id) values (v_conv.id, v_me)
  on conflict do nothing;

  if v_kind = 'guardians' then
    -- No participant rows for the audience, on purpose: a guardian is not a party to a conversation (see the header).
    -- The count is the number of guardians who can actually read it - the ones with an account.
    select count(distinct g.user_id)::int into v_recipients
      from public.guardians g
      join public.member_guardians mg on mg.guardian_id = g.id
      join public.members m on m.id = mg.member_id
     where g.user_id is not null
       and m.organization_id = p_organization;
  else
    insert into public.conversation_participants (conversation_id, user_id)
    select v_conv.id, a.user_id
      from app.messaging_audience(v_kind, case when v_kind = 'leadership' then null else p_target end) a
    on conflict do nothing;

    select count(*)::int - 1 into v_recipients
      from public.conversation_participants cp where cp.conversation_id = v_conv.id;
  end if;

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

-- The guardian's own read. No argument: the organisation comes from the children the guardian link records, so the
-- screen cannot be pointed at somebody else's group.
create or replace function app.guardian_messages()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_orgs uuid[];
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not app.is_guardian() then
    raise exception 'this account is not linked to a scout as a guardian' using errcode = '42501';
  end if;

  select array_agg(distinct m.organization_id) into v_orgs
    from public.member_guardians mg
    join public.guardians g on g.id = mg.guardian_id and g.user_id = v_user
    join public.members m on m.id = mg.member_id;

  return jsonb_build_object('messages', coalesce((
    select jsonb_agg(jsonb_build_object(
             'conversation_id', c.id,
             'subject_ar', c.subject_ar,
             'body', msg.body,
             'sent_at', msg.created_at,
             'sender_name', coalesce(p.full_name_ar, p.full_name_en))
           order by msg.created_at desc)
      from public.conversations c
      join public.messages msg on msg.conversation_id = c.id
      left join public.profiles p on p.id = msg.sender_id
     where c.audience_kind = 'guardians'
       and c.organization_id = any (v_orgs)
  ), '[]'::jsonb));
end $$;

revoke all on function app.guardian_messages() from public;
grant execute on function app.guardian_messages() to authenticated;

create or replace function public.guardian_messages()
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_messages() $$;

revoke all on function public.guardian_messages() from public, anon;
grant execute on function public.guardian_messages() to authenticated;

-- The values this migration produced, asserted on the objects themselves.
do $$
declare
  v_broadcast text := pg_get_functiondef('app.messaging_broadcast(uuid,text,uuid,text,text)'::regprocedure);
  v_can text := pg_get_functiondef('app.can_broadcast_to(text,uuid)'::regprocedure);
  v_read text := pg_get_functiondef('app.guardian_messages()'::regprocedure);
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.conversations'::regclass
       and conname = 'conversations_audience_kind_check'
       and pg_get_constraintdef(oid) like '%guardians%') then
    raise exception 'the audience kind constraint does not allow guardians';
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.conversations'::regclass
       and conname = 'conversations_audience_ck'
       and pg_get_constraintdef(oid) like '%guardians%') then
    raise exception 'the audience pairing constraint does not allow guardians';
  end if;
  if strpos(v_can, '''guardians''') = 0 or strpos(v_can, 'scope_type = ''organization''') = 0 then
    raise exception 'can_broadcast_to does not restrict the guardians audience to the organisation';
  end if;
  if strpos(v_broadcast, '''guardians''') = 0 then
    raise exception 'messaging_broadcast does not know the guardians audience';
  end if;
  if strpos(v_broadcast, 'conversation_participants') = 0 then
    raise exception 'messaging_broadcast no longer writes the author as a participant';
  end if;
  if strpos(v_read, 'audience_kind = ''guardians''') = 0 then
    raise exception 'guardian_messages does not read the guardians audience';
  end if;
  if (select prosecdef from pg_proc where oid = 'app.guardian_messages()'::regprocedure) is not true then
    raise exception 'guardian_messages is not security definer';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.guardian_messages()'::regprocedure) is true then
    raise exception 'the public wrapper must run with the caller''s own rights';
  end if;
  if has_function_privilege('anon', 'public.guardian_messages()', 'execute') then
    raise exception 'anon can execute guardian_messages';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0325', 'guardian_messages', 'asos-agent', now())
on conflict (version) do nothing;

commit;
