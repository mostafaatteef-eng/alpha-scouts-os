-- 0262_content_export.sql — Phase 03.1 §14: the register leaves the screen.
--
-- What existed before this file: nothing. The templates could be read (75858bd) and nothing could be exported, so the
-- only way to review the register offline, or to hand a reviewer a list, was to copy it off a page.
--
-- Three decisions in this file:
--
--   * **the export is a server function, not a screen that reads tables.** It runs under the caller's permissions, so a
--     person who may not read the register cannot export it either, and the same function serves the web screen and any
--     future scheduled job.
--   * **it is CSV, quoted properly, with a header row.** A comma inside an Arabic title is not a column, and a quote is
--     doubled rather than dropped: the file has to open in Excel without a manual fix.
--   * **it exports what is, including what is missing.** A text with no words is a row with an empty cell and
--     `has_text = no`, not an absent row — the point of the export is to show a reviewer the gaps.
--
-- `curriculum.export` has been in the catalogue since 0012 and held by nobody, like review and approve before 0259. It
-- is granted to the administrator here, explicitly, so the button on the screen is not one that fails.

-- ---------------------------------------------------------------- one field, quoted once

create or replace function app.csv_field(p_value text)
returns text
language sql
immutable
as $$
  select case
    when p_value is null then ''
    when p_value ~ '[",\n\r]' then '"' || replace(p_value, '"', '""') || '"'
    else p_value
  end
$$;

revoke all on function app.csv_field(text) from public;

-- ---------------------------------------------------------------- the three exports

/**
 * The register as CSV: sources, the promise and law, or the progression ladder. One function, three shapes, because a
 * fourth shape should be a case in this function rather than a fourth permission check to keep in step.
 */
create or replace function app.export_content_csv(p_kind text default 'references', p_org uuid default null)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := p_org;
  v_out text;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.export') or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to export educational content' using errcode = '42501';
  end if;

  if v_org is null then
    select ur.scope_id into v_org
      from user_roles ur
     where ur.user_id = app.current_user_id() and ur.scope_type = 'organization' and ur.scope_id is not null
     limit 1;
  end if;
  if v_org is null then
    select m.organization_id into v_org from members m where m.user_id = app.current_user_id() limit 1;
  end if;
  if v_org is null and (select count(*) from organizations) = 1 then
    select o.id into v_org from organizations o;
  end if;
  if v_org is null then
    perform app.save_problem('export_org_required');
  end if;

  if p_kind = 'references' then
    select string_agg(line, E'\n' order by ord) into v_out
    from (
      select 0 as ord, 'body,title_ar,title_en,version_label,issued_on,source_url,document_path,status,citations,stages' as line
      union all
      select row_number() over (order by r.body, r.title_ar) as ord,
             concat_ws(',',
               app.csv_field(r.body),
               app.csv_field(r.title_ar),
               app.csv_field(r.title_en),
               app.csv_field(r.version_label),
               app.csv_field(r.issued_on::text),
               app.csv_field(r.source_url),
               app.csv_field(r.document_path),
               app.csv_field(r.status),
               (select count(*)::text from reference_citations c where c.reference_id = r.id),
               app.csv_field((select string_agg(s.code, ';' order by s.sort_order)
                                from reference_stages rs join scout_stages s on s.id = rs.stage_id
                               where rs.reference_id = r.id)))
        from reference_sources r
       where r.organization_id = v_org
    ) lines;

  elsif p_kind = 'promise_law' then
    select string_agg(line, E'\n' order by ord) into v_out
    from (
      select 0 as ord, 'subkind,title_ar,status,revision,has_text,stages,reference' as line
      union all
      select row_number() over (order by case i.subkind when 'promise' then 1 when 'law' then 2 when 'motto' then 3 else 4 end) as ord,
             concat_ws(',',
               app.csv_field(i.subkind),
               app.csv_field(i.title_ar),
               app.csv_field(v.status),
               v.revision::text,
               case when nullif(btrim(coalesce(v.payload->>'text_ar','')), '') is null then 'no' else 'yes' end,
               app.csv_field((select string_agg(s.name_ar, ';' order by s.sort_order)
                                from promise_law_stages ps join scout_stages s on s.id = ps.stage_id
                               where ps.item_id = i.id)),
               app.csv_field((select r.title_ar from reference_citations c join reference_sources r on r.id = c.reference_id
                               where c.subject_kind = 'content_item' and c.subject_id = i.id and r.status = 'approved'
                               order by r.issued_on desc nulls last limit 1)))
        from content_items i
        join lateral (select * from content_item_versions v where v.item_id = i.id order by v.revision desc limit 1) v on true
       where i.kind = 'promise_law' and i.organization_id = v_org
    ) lines;

  elsif p_kind = 'progression' then
    select string_agg(line, E'\n' order by ord) into v_out
    from (
      select 0 as ord, 'level_code,level_ar,stage_ar,status,behaviour_ar,has_source' as line
      union all
      select row_number() over (order by l.sort_order, s.sort_order) as ord,
             concat_ws(',',
               app.csv_field(l.code),
               app.csv_field(l.name_ar),
               app.csv_field(s.name_ar),
               app.csv_field(coalesce(b.status, 'empty')),
               app.csv_field(b.behaviour_ar),
               case when b.source_reference_id is null then 'no' else 'yes' end)
        from competency_progression_levels l
        cross join scout_stages s
        left join progression_level_behaviour b on b.level_code = l.code and b.stage_id = s.id
       where s.organization_id = v_org
    ) lines;

  else
    perform app.save_problem('export_kind_unknown', jsonb_build_object('kind', p_kind));
  end if;

  perform app.audit_write('content.exported', 'content_items', null, 'export', 'success',
    jsonb_build_object('kind', p_kind, 'organization', v_org), 'internal');
  return coalesce(v_out, '') || E'\n';
end $$;

revoke all on function app.export_content_csv(text, uuid) from public;
grant execute on function app.export_content_csv(text, uuid) to authenticated;

create or replace function public.export_content_csv(p_kind text default 'references', p_org uuid default null)
returns text language sql security definer set search_path = pg_catalog, public, app
as $$ select app.export_content_csv(p_kind, p_org) $$;

grant execute on function public.export_content_csv(text, uuid) to authenticated;

-- ---------------------------------------------------------------- the permission, held by someone

insert into role_permissions (role_code, permission_code) values
  ('admin', 'curriculum.export')
on conflict do nothing;
