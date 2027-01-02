-- 0404 — a parent reads his child's badges and his answers about the meetings.
--
-- The parent portal shows attendance, announcements, fees, certificates and messages. It has never shown what the child
-- earned or what he said about the evenings he attended — the two things a parent asks about first.
--
-- One read, for one child, behind the same door as `app.guardian_child_attendance` (0131): the caller must be that
-- child's guardian, and the refusal is 42501 in the same words. The shapes are the ones the screens already use:
--   * badges, from `member_badges` where the award stands — `approved` with an award date, not revoked;
--   * evaluations, from `meeting_evaluations` (0359), each with the meeting it belongs to.
--
-- A value the data does not have stays null, and the screens say «غير معروف». A zero would be a claim the data never
-- made: no badge yet is not "zero badges awarded to nobody", and an evaluation never written is not a zero score.

begin;

create or replace function app.guardian_child_progress(p_member uuid, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_child jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'member_id', m.id,
           'name', (m.first_name_ar || ' ' || m.last_name_ar)::text,
           'scout_code', m.scout_code,
           'unit_name_ar', u.name_ar,
           'badges', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'badge_id', b.id,
                      'code', b.code,
                      'name_ar', b.name_ar,
                      'name_en', b.name_en,
                      'awarded_at', mb.awarded_at,
                      'evidence', mb.evidence) order by mb.awarded_at desc nulls last)
               from member_badges mb
               join badges b on b.id = mb.badge_id
              where mb.member_id = m.id
                and mb.status = 'approved'
                and mb.awarded_at is not null
                and mb.revoked_at is null
           ), '[]'::jsonb),
           'badges_pending', (
             select count(*)::int from member_badges mb
              where mb.member_id = m.id and mb.status = 'pending' and mb.revoked_at is null
           ),
           'evaluations', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'meeting_id', e.meeting_id,
                      'title_ar', mt.title_ar,
                      'starts_at', mt.starts_at,
                      'satisfaction', e.satisfaction,
                      'gained', e.gained,
                      'note', e.note,
                      'answered_at', e.created_at) order by mt.starts_at desc)
               from (
                 select * from meeting_evaluations ev
                  where ev.member_id = m.id
                  order by ev.created_at desc
                  limit greatest(coalesce(p_limit, 20), 1)
               ) e
               join meetings mt on mt.id = e.meeting_id
           ), '[]'::jsonb)
         )
    into v_child
    from members m
    join units u on u.id = m.unit_id
    join member_guardians mg on mg.member_id = m.id
    join guardians g on g.id = mg.guardian_id
   where m.id = p_member
     and g.user_id = v_user;

  if v_child is null then
    raise exception 'not a guardian of this member' using errcode = '42501';
  end if;

  return v_child;
end $$;

comment on function app.guardian_child_progress(uuid, integer) is
  'One child of the caller: the badges that stand and what he answered about the meetings he attended (0404). Nulls stay '
  'null — a screen says «غير معروف», never a zero the data did not claim.';

revoke all on function app.guardian_child_progress(uuid, integer) from public, anon;
grant execute on function app.guardian_child_progress(uuid, integer) to authenticated;

create or replace function public.guardian_child_progress(p_member uuid, p_limit integer default 20)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_child_progress(p_member, p_limit) $$;

revoke all on function public.guardian_child_progress(uuid, integer) from public, anon;
grant execute on function public.guardian_child_progress(uuid, integer) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0404', 'a_parent_reads_his_childs_badges_and_evaluations', 'asos-agent')
on conflict (version) do nothing;

commit;
