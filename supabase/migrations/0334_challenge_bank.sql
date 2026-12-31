-- 0334_challenge_bank.sql — the repeated challenges the reports record, grouped so the recurring ones surface.
--
-- The owner asked (2026-12-29) for a cumulative record of the problems leaders meet, "analysed to find the recurring
-- ones, to identify training and support needs" — a troubleshooting and continuous-improvement system rather than each
-- problem handled alone. 0332 records the reasons a part was not executed, the meeting's own reasons, its obstacles and
-- the support it needed; this file is the read that turns them into that record.
--
-- How a challenge is grouped, and what that is honest about: two entries are the same challenge when their text is the
-- same after trimming, collapsing whitespace and lowering the case. That groups what a leader wrote twice and what two
-- leaders wrote the same way, and it does **not** claim to know that "الوقت ما كفاش" and "مفيش وقت" are one thing. A
-- semantic grouping needs a vocabulary of challenges that nobody has written down yet; until it exists, the bank shows
-- the counts it can defend and names the limit in its own answer (`grouping`), so the screen can say so.
--
-- A meeting's leader is the person who prepared it (`meetings.prepared_by`), because the product has no other named
-- owner of a meeting yet.

create or replace function app.challenge_bank(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app, extensions
as $$
declare
  v_result jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'a period needs a start and an end, and the end cannot precede the start' using errcode = '22023';
  end if;

  if not (app.is_admin() or app.has_permission('members.view')) then
    raise exception 'not allowed to read the challenge bank' using errcode = '42501';
  end if;

  with entries as (
    -- A part that was planned and not executed: the reason the report gave for it.
    select 'part'::text as kind,
           lower(btrim(regexp_replace(o.reason_ar, '\s+', ' ', 'g'))) as challenge,
           btrim(o.reason_ar) as wording,
           m.id as meeting_id,
           m.unit_id,
           m.prepared_by as leader_id,
           m.starts_at::date as seen_on,
           nullif(btrim(coalesce(r.support_ar, '')), '') as support
      from public.meeting_part_outcomes o
      join public.meeting_agenda_items a on a.id = o.agenda_item_id
      join public.meetings m on m.id = a.meeting_id
      left join public.meeting_reports r on r.meeting_id = m.id
     where o.executed = false
       and nullif(btrim(coalesce(o.reason_ar, '')), '') is not null
       and m.starts_at::date between p_from and p_to
    union all
    -- The meeting's own reasons, and separately its obstacles: two different questions, so two kinds.
    select 'meeting', lower(btrim(regexp_replace(r.reasons_ar, '\s+', ' ', 'g'))), btrim(r.reasons_ar),
           m.id, m.unit_id, m.prepared_by, m.starts_at::date, nullif(btrim(coalesce(r.support_ar, '')), '')
      from public.meeting_reports r
      join public.meetings m on m.id = r.meeting_id
     where nullif(btrim(coalesce(r.reasons_ar, '')), '') is not null
       and m.starts_at::date between p_from and p_to
    union all
    select 'obstacle', lower(btrim(regexp_replace(r.obstacles_ar, '\s+', ' ', 'g'))), btrim(r.obstacles_ar),
           m.id, m.unit_id, m.prepared_by, m.starts_at::date, nullif(btrim(coalesce(r.support_ar, '')), '')
      from public.meeting_reports r
      join public.meetings m on m.id = r.meeting_id
     where nullif(btrim(coalesce(r.obstacles_ar, '')), '') is not null
       and m.starts_at::date between p_from and p_to
  ),
  grouped as (
    select challenge,
           (array_agg(wording order by seen_on desc))[1] as wording,
           count(*)::int as occurrences,
           count(distinct meeting_id)::int as meetings,
           count(distinct unit_id)::int as units,
           count(distinct leader_id)::int as leaders,
           max(seen_on) as last_seen,
           (array_agg(kind order by seen_on desc))[1] as kind,
           (array_agg(support order by seen_on desc) filter (where support is not null))[1] as support
      from entries
     group by challenge
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'grouping', 'the same text after trimming and collapsing spaces; two different sentences are two challenges',
    'entries', (select count(*)::int from entries),
    'challenges', coalesce((
      select jsonb_agg(jsonb_build_object(
               'challenge', challenge,
               'wording', wording,
               'kind', kind,
               'occurrences', occurrences,
               'meetings', meetings,
               'units', units,
               'leaders', leaders,
               'lastSeen', last_seen,
               'support', support
             ) order by occurrences desc, last_seen desc)
        from grouped), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end $$;

revoke all on function app.challenge_bank(date, date) from public, anon;
grant execute on function app.challenge_bank(date, date) to authenticated;

create or replace function public.challenge_bank(p_from date, p_to date)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.challenge_bank(p_from, p_to) $$;

revoke all on function public.challenge_bank(date, date) from public, anon;
grant execute on function public.challenge_bank(date, date) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0334', 'challenge_bank', 'asos-agent')
on conflict (version) do nothing;
