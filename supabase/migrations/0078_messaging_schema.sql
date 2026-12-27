-- 0078_messaging_schema.sql — M12: internal messaging, the tables and the walls around them.
--
-- The organisation already tells people things (announcements, 0061) and asks them things (applications, activities).
-- What it had no room for is the middle: one person writing to another, with a record of who said what and who read it.
-- That conversation happened on WhatsApp, and on WhatsApp it has no addressee, no receipt and no history the
-- organisation can stand behind. It happens here instead, and it never leaves the system — no SMS, no email, no push
-- (ADR-019).
--
-- Six rules shape this file, and five of them are walls rather than features:
--
--   1. **Staff only, and the database says who is staff.** `app.is_staff_account` is the only definition: a role other
--      than `member` / `parent` that has not expired, or an appointment that is still running. A scout's account and a
--      guardian's account are not staff, and a trigger on `conversation_participants` refuses to add one even if a
--      function is ever written wrongly. This database holds minors' records; the surest way to keep a child out of a
--      staff conversation is to make the table refuse them.
--   2. **A message is written once.** There is no update and no delete, and a trigger says so rather than a policy
--      that a future migration could drop: correcting yourself is a reply, which is what the record already means.
--   3. **One thread per pair of people.** `pair_key` is the two ids in a fixed order with a unique index, so two
--      people who write to each other twice do not get two histories — the second call finds the first thread.
--   4. **The audience is a snapshot, not a query.** A broadcast records the people who were in its audience on the day
--      it was sent. Someone appointed to the unit next month did not receive last month's message, and the recipient
--      list does not silently grow when the organisation changes.
--   5. **Nothing is readable except by a participant.** There is no "an administrator may read everything" in this
--      version, on purpose: a conversation between two people is theirs, and a supervision feature has to be designed,
--      logged and agreed rather than inherited from a role. That decision is written down in MANIFEST §7.
--   6. **Every write is audited, and the audit does not carry the words.** `app.audit_write` records that a message
--      was sent, by whom, in which conversation — never its body. An audit trail that copies the private text is a
--      second, unmanaged copy of it.

-- ---------------------------------------------------------------- who counts as staff

create or replace function app.is_staff_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select p_user is not null and (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = p_user
        and ur.role_code not in ('member', 'parent')
        and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
    )
    or exists (
      select 1 from public.leadership_positions lp
      where lp.user_id = p_user
        and lp.ended_at is null
        and lp.starts_on <= app.cairo_today()
        and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
    )
  )
$$;

revoke all on function app.is_staff_account(uuid) from public;
grant execute on function app.is_staff_account(uuid) to authenticated;

comment on function app.is_staff_account(uuid) is
  'A role other than member/parent that has not expired, or a running appointment. The one definition of staff (M12).';

-- ---------------------------------------------------------------- the conversation

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  kind text not null check (kind in ('direct', 'broadcast')),
  -- The two ids of a direct conversation in a fixed order, so one pair has one thread. NULL for a broadcast.
  pair_key text,
  -- A broadcast has one audience kind and its one target, the same shape an announcement has and for the same reason:
  -- a row that means two groups cannot be read back as either.
  audience_kind text check (audience_kind in ('unit', 'section', 'leadership')),
  audience_unit_id uuid references units(id) on delete restrict,
  audience_section_id uuid references organizational_sections(id) on delete restrict,
  subject_ar text,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  constraint conversations_kind_ck check (
    (kind = 'direct' and pair_key is not null and audience_kind is null
      and audience_unit_id is null and audience_section_id is null and subject_ar is null)
    or (kind = 'broadcast' and pair_key is null and audience_kind is not null
      and subject_ar is not null and btrim(subject_ar) <> '')
  ),
  constraint conversations_audience_ck check (
    (audience_kind is null and audience_unit_id is null and audience_section_id is null)
    or (audience_kind = 'leadership' and audience_unit_id is null and audience_section_id is null)
    or (audience_kind = 'unit' and audience_unit_id is not null and audience_section_id is null)
    or (audience_kind = 'section' and audience_section_id is not null and audience_unit_id is null)
  )
);

comment on table conversations is
  'One direct thread between two staff accounts, or one broadcast to a unit, a section or the leadership (M12).';
comment on column conversations.pair_key is
  'least(sender,recipient) || least-id first, so a pair has exactly one direct thread. Unique where kind = direct.';
comment on column conversations.audience_kind is
  'The broadcast audience, recorded on the conversation. The recipients themselves are rows in conversation_participants, '
  'written once when the message is sent.';

create unique index if not exists conversations_pair_uidx
  on conversations (pair_key) where kind = 'direct';
create index if not exists conversations_org_idx on conversations (organization_id, created_at desc);

create table if not exists conversation_participants (
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete restrict,
  added_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

comment on table conversation_participants is
  'Who is in a conversation. For a direct thread the two people; for a broadcast the audience as it stood when it was sent.';

create index if not exists conversation_participants_user_idx on conversation_participants (user_id);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete restrict,
  -- The order a thread is read in. A timestamp is not enough: two messages in the same millisecond have no order, and a
  -- thread that reorders itself is a thread that changes what was said.
  seq bigint generated always as identity,
  sender_id uuid not null references profiles(id) on delete restrict,
  body text not null,
  created_at timestamptz not null default now(),
  constraint messages_body_ck check (btrim(body) <> ''),
  constraint messages_body_len_ck check (length(body) <= 4000)
);

comment on table messages is
  'Append-only. There is no edit and no delete: a correction is a reply, which is what the record means (M12).';

create index if not exists messages_conversation_idx on messages (conversation_id, seq);
create index if not exists messages_sender_idx on messages (sender_id);

create table if not exists message_reads (
  message_id uuid not null references messages(id) on delete restrict,
  user_id uuid not null references profiles(id) on delete restrict,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

comment on table message_reads is
  'Who read which message and when. The sender sees this; the unread counter is derived from it, never stored.';

create index if not exists message_reads_user_idx on message_reads (user_id, message_id);

-- ---------------------------------------------------------------- the walls

-- A message is written once. The trigger is the rule; a policy would only be the absence of a grant, which a later
-- migration could hand back by accident.
create or replace function app.messages_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'a message is written once: reply to correct it' using errcode = '42501';
end $$;

drop trigger if exists messages_append_only on messages;
create trigger messages_append_only before update or delete on messages
  for each row execute function app.messages_append_only();

-- Who is in a conversation is written once too: a broadcast's audience is the audience it was sent to, and a direct
-- thread has exactly its two people.
create or replace function app.conversation_participants_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_kind text;
  v_count int;
begin
  if tg_op = 'DELETE' then
    raise exception 'a conversation keeps its participants: a broadcast is the audience it was sent to'
      using errcode = '42501';
  end if;

  -- No member and no guardian reaches a staff conversation, whatever the calling function believes.
  if not app.is_staff_account(new.user_id) then
    raise exception 'not a staff account' using errcode = '42501';
  end if;

  select c.kind into v_kind from conversations c where c.id = new.conversation_id;
  if v_kind = 'direct' then
    select count(*)::int into v_count from conversation_participants cp where cp.conversation_id = new.conversation_id;
    if v_count >= 2 then
      raise exception 'a direct conversation has exactly two participants' using errcode = '23514';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists conversation_participants_guard on conversation_participants;
create trigger conversation_participants_guard before insert or delete on conversation_participants
  for each row execute function app.conversation_participants_guard();

-- A read receipt is a fact about a moment: it is not edited and not withdrawn.
create or replace function app.message_reads_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'a read receipt is not rewritten' using errcode = '42501';
end $$;

drop trigger if exists message_reads_append_only on message_reads;
create trigger message_reads_append_only before update or delete on message_reads
  for each row execute function app.message_reads_append_only();

-- ---------------------------------------------------------------- reading is by participation, nothing else

-- Definer rights on purpose: the policy below asks about the participants table, and a policy that reads its own table
-- would recurse. The function answers for the session's own identity and nothing else.
create or replace function app.is_conversation_participant(p_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select exists (
    select 1 from public.conversation_participants cp
    where cp.conversation_id = p_conversation and cp.user_id = app.current_user_id()
  )
$$;

create or replace function app.message_conversation_is_mine(p_message uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select exists (
    select 1
    from public.messages m
    join public.conversation_participants cp on cp.conversation_id = m.conversation_id
    where m.id = p_message and cp.user_id = app.current_user_id()
  )
$$;

revoke all on function app.is_conversation_participant(uuid) from public;
revoke all on function app.message_conversation_is_mine(uuid) from public;
grant execute on function app.is_conversation_participant(uuid) to authenticated;
grant execute on function app.message_conversation_is_mine(uuid) to authenticated;

alter table conversations enable row level security;
alter table conversation_participants enable row level security;
alter table messages enable row level security;
alter table message_reads enable row level security;

-- Nothing writes these tables directly: every write goes through a function in 0079, so the rules cannot be skipped by
-- a client that talks to the table. Select is the only privilege, and the policies decide which rows.
revoke all on conversations from anon, authenticated;
revoke all on conversation_participants from anon, authenticated;
revoke all on messages from anon, authenticated;
revoke all on message_reads from anon, authenticated;
grant select on conversations to authenticated;
grant select on conversation_participants to authenticated;
grant select on messages to authenticated;
grant select on message_reads to authenticated;

drop policy if exists conversations_participant_read on conversations;
create policy conversations_participant_read on conversations
  for select to authenticated
  using (app.is_conversation_participant(id));

drop policy if exists conversation_participants_read on conversation_participants;
create policy conversation_participants_read on conversation_participants
  for select to authenticated
  using (app.is_conversation_participant(conversation_id));

drop policy if exists messages_participant_read on messages;
create policy messages_participant_read on messages
  for select to authenticated
  using (app.is_conversation_participant(conversation_id));

-- A receipt is visible to the person who read it and to the other side of the conversation: that is the whole point of
-- a receipt. Not to anybody else.
drop policy if exists message_reads_read on message_reads;
create policy message_reads_read on message_reads
  for select to authenticated
  using (user_id = app.current_user_id() or app.message_conversation_is_mine(message_id));
