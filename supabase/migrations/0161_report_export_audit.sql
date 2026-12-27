-- 0161_report_export_audit.sql — a report that leaves the system leaves a trace.
--
-- A report is member data assembled into one file: names, arrears, attendance, who is late with a book. The screen
-- already asks a permission to show it; once it is a file on somebody's laptop, the permission no longer applies to it,
-- and the only honest answer to "who took this out" is an audit row written at the moment of export.
--
-- The export itself happens in the browser (an .xlsx written by `src/core/reports/xlsx.ts`, or the printed page saved
-- as PDF), so this function records the event rather than performing it. It asks the **same** permission the report
-- itself asks — a person who may read the report may record that they exported it, and nobody else may.
--
-- No new permission code: the export of a report is a reading of that report, and `reports.export` (which the role
-- templates never granted to anyone) is deliberately not used here. A code nobody holds is a door nobody can open.

create or replace function app.report_export_log(
  p_organization uuid,
  p_kind text,
  p_from date,
  p_to date,
  p_stage uuid,
  p_unit uuid,
  p_rows integer,
  p_format text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_format text := lower(btrim(coalesce(p_format, '')));
  v_allowed boolean := false;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  if v_kind = 'attendance' then
    v_allowed := app.is_admin() or app.has_permission('attendance.view', null)
                 or app.has_permission('attendance.update', null);
  elsif v_kind = 'fees' then
    v_allowed := app.is_admin() or app.has_permission('finance.view', null)
                 or app.has_permission('finance.create', null) or app.has_permission('finance.update', null);
  elsif v_kind = 'progression' then
    v_allowed := app.is_admin() or app.has_permission('progression.view', null);
  elsif v_kind = 'activities' then
    v_allowed := app.is_admin() or app.has_permission('activities.view', null);
  elsif v_kind = 'library' then
    v_allowed := app.is_admin() or app.has_permission('inventory.view', null);
  else
    perform app.save_problem('report_unknown', jsonb_build_object('kind', coalesce(p_kind, '')));
  end if;

  if not v_allowed then
    raise exception 'not allowed to export this report' using errcode = '42501';
  end if;

  if v_format not in ('xlsx', 'pdf') then
    perform app.save_problem('format_unknown', jsonb_build_object('format', coalesce(p_format, '')));
  end if;

  perform app.audit_write(
    'report.exported', 'report', null, 'export', 'success',
    jsonb_build_object(
      'kind', v_kind, 'from', p_from, 'to', p_to, 'stage_id', p_stage, 'unit_id', p_unit,
      'rows', greatest(coalesce(p_rows, 0), 0), 'format', v_format, 'organization_id', p_organization
    ),
    'internal');

  return jsonb_build_object('logged', true);
end $$;

revoke all on function app.report_export_log(uuid, text, date, date, uuid, uuid, integer, text) from public;
grant execute on function app.report_export_log(uuid, text, date, date, uuid, uuid, integer, text) to authenticated;

create or replace function public.report_export_log(
  p_organization uuid,
  p_kind text,
  p_from date,
  p_to date,
  p_stage uuid,
  p_unit uuid,
  p_rows integer,
  p_format text
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app
as $$ select app.report_export_log(p_organization, p_kind, p_from, p_to, p_stage, p_unit, p_rows, p_format) $$;

revoke all on function public.report_export_log(uuid, text, date, date, uuid, uuid, integer, text) from public, anon;
grant execute on function public.report_export_log(uuid, text, date, date, uuid, uuid, integer, text) to authenticated;
