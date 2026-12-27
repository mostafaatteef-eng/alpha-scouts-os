-- 0109_certificates_issue.sql — the issued record: one row per certificate, a serial that never repeats, and the
-- functions that write it.
--
-- The rule this table exists to keep: **a certificate is a record, not a rendering.** What was printed is stored in
-- `snapshot` at the moment of issue — the member's name, the rank, the activity, the date, the organisation's name —
-- so renaming a member, retiring a badge or editing an activity does not silently rewrite a certificate that is
-- already framed on a wall. The print screen draws the snapshot and never re-reads the member.
--
-- Serial and verification code are two different things:
--   * the **serial** is sequential and human-readable (`ASOS-2027-000042`) — it is how a certificate is filed;
--   * the **code** is ten random characters from an alphabet with no look-alikes (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`,
--     32^10 ≈ 1.1e15). Verification needs both, which is what makes an enumeration attempt pointless: knowing a serial
--     from a photograph tells an attacker nothing they can use.
--
-- Ranks and badges are **read** from M05/M06 here (a name, a level), never written.

-- ---------------------------------------------------------------- the serial, allocated in one place

create table if not exists certificate_serials (
  organization_id uuid not null references organizations(id) on delete cascade,
  year int not null check (year between 2020 and 2100),
  last_value int not null default 0 check (last_value >= 0),
  primary key (organization_id, year)
);

comment on table certificate_serials is
  'The last serial issued per organisation per year. A row is updated with one atomic upsert, so two simultaneous '
  'batches can never take the same number.';

alter table certificate_serials enable row level security;
-- One policy, read-only, for the administrator: the counter is written only by the security-definer function below,
-- and no client role can update it. (A table with row level security on and no policy at all is the shape the
-- encryption key table uses, in the `app` schema; a public table is checked by the gate for having one.)
drop policy if exists certificate_serials_admin on certificate_serials;
create policy certificate_serials_admin on certificate_serials for select to authenticated
  using (app.is_admin());

create or replace function app.certificate_serial_next(p_organization uuid, p_year int)
returns int
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_next int;
begin
  insert into certificate_serials (organization_id, year, last_value)
  values (p_organization, p_year, 1)
  on conflict (organization_id, year)
    do update set last_value = certificate_serials.last_value + 1
  returning last_value into v_next;
  return v_next;
end $$;

revoke all on function app.certificate_serial_next(uuid, int) from public;

/** Ten characters, no look-alikes. A code is a public token (it is printed), not a secret: it only has to be unguessable. */
create or replace function app.certificate_code()
returns text
language plpgsql
volatile
as $$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := gen_random_bytes(10);
  v_out text := '';
  i int;
begin
  for i in 0..9 loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_out;
end $$;

revoke all on function app.certificate_code() from public;

-- ---------------------------------------------------------------- the batch, and the certificate

create table if not exists certificate_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  template_id uuid not null references certificate_templates(id) on delete restrict,
  kind app.certificate_kind not null,
  subject_ar text not null check (btrim(subject_ar) <> ''),
  issued_on date not null,
  issued_by uuid references profiles(id),
  certificate_count int not null default 0 check (certificate_count >= 0),
  created_at timestamptz not null default now()
);

comment on table certificate_batches is
  'One act of issuing: the same design, the same subject and the same day, over a list of members. A batch exists so '
  'that a mistake can be seen as one event and printed as one document.';

create table if not exists certificates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  batch_id uuid references certificate_batches(id) on delete set null,
  template_id uuid not null references certificate_templates(id) on delete restrict,
  -- Globally unique: verification asks by serial alone and must never need to know the organisation first.
  serial text not null unique,
  verification_code text not null check (verification_code ~ '^[A-Z2-9]{10}$'),
  member_id uuid not null references members(id) on delete restrict,
  kind app.certificate_kind not null,
  subject_ar text not null check (btrim(subject_ar) <> ''),
  rank_id uuid references programme_ranks(id) on delete set null,
  badge_id uuid references badges(id) on delete set null,
  activity_id uuid references activities(id) on delete set null,
  issued_on date not null,
  issued_by uuid references profiles(id),
  state app.certificate_state not null default 'issued',
  revoked_on date,
  revoked_by uuid references profiles(id),
  revoke_reason text,
  -- What was printed, frozen. The print screen reads this and never the live member row.
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  constraint certificate_revoked_ck check (
    state <> 'revoked'
    or (revoke_reason is not null and btrim(revoke_reason) <> '' and revoked_on is not null and revoked_by is not null))
);

comment on table certificates is
  'A certificate that was issued. Never deleted: a revoked certificate keeps its row, its reason and its date, because '
  '«this serial was issued and then withdrawn» is what a verifier needs to know.';
comment on column certificates.snapshot is
  'The printed facts at the moment of issue (name, rank, activity, date, organisation). A later rename never changes a '
  'certificate that is already on a wall.';

create index if not exists certificates_member_idx on certificates (member_id, issued_on desc);
create index if not exists certificates_batch_idx on certificates (batch_id);
create index if not exists certificates_state_idx on certificates (state, issued_on desc);
create index if not exists certificates_issued_idx on certificates (issued_on desc, serial);

alter table certificate_batches enable row level security;
alter table certificates enable row level security;

-- Reads go through the functions below, which ask the permission in the member's own unit scope. A direct table read
-- is for the administrator only, so no leader's browser can page the whole register by REST.
drop policy if exists certificate_batches_admin on certificate_batches;
create policy certificate_batches_admin on certificate_batches for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

drop policy if exists certificates_admin on certificates;
create policy certificates_admin on certificates for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

-- ---------------------------------------------------------------- saving a design

/**
 * Creates or updates a design, with its fields, in one transaction.
 *
 * The fields are **replaced** wholesale rather than merged: the editor always sends the complete layout it is showing,
 * and a merge would keep a field the person deleted. Nothing here is a fact about a member, so replacing is safe;
 * a certificate already printed keeps its snapshot either way.
 */
create or replace function app.certificate_template_save(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := app.current_organization_id();
  v_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_code text := btrim(coalesce(p_payload ->> 'code', ''));
  v_name text := btrim(coalesce(p_payload ->> 'name_ar', ''));
  v_field jsonb;
  v_fields jsonb := coalesce(p_payload -> 'fields', '[]'::jsonb);
  v_keys text[] := array[]::text[];
  v_key text;
  v_order int := 0;
begin
  if not (app.is_admin() or app.has_permission('progression.manage', null)) then
    raise exception 'not allowed to change a certificate design' using errcode = '42501';
  end if;

  if v_name = '' then
    perform app.save_problem('template_name_required');
  end if;
  if v_code !~ '^[a-z0-9-]{3,32}$' then
    perform app.save_problem('template_code_invalid', jsonb_build_object('code', v_code));
  end if;
  if jsonb_typeof(v_fields) <> 'array' or jsonb_array_length(v_fields) = 0 then
    perform app.save_problem('template_fields_required');
  end if;

  if v_id is null then
    insert into certificate_templates (
      organization_id, code, name_ar, name_en, orientation, border_style, border_color,
      background_color, accent_color, background_path, seal, logo, is_active, created_by)
    values (
      v_org, v_code, v_name, nullif(btrim(coalesce(p_payload ->> 'name_en', '')), ''),
      coalesce((p_payload ->> 'orientation')::app.certificate_orientation, 'landscape'),
      coalesce(p_payload ->> 'border_style', 'double'),
      coalesce(p_payload ->> 'border_color', '#0f5c53'),
      coalesce(p_payload ->> 'background_color', '#ffffff'),
      coalesce(p_payload ->> 'accent_color', '#b8860b'),
      nullif(btrim(coalesce(p_payload ->> 'background_path', '')), ''),
      coalesce((p_payload ->> 'seal')::boolean, true),
      coalesce((p_payload ->> 'logo')::boolean, true),
      coalesce((p_payload ->> 'is_active')::boolean, true),
      app.current_user_id())
    returning id into v_id;
  else
    if not exists (select 1 from certificate_templates t where t.id = v_id and t.organization_id = v_org) then
      perform app.save_problem('template_not_found');
    end if;
    update certificate_templates t set
      code = v_code,
      name_ar = v_name,
      name_en = nullif(btrim(coalesce(p_payload ->> 'name_en', '')), ''),
      orientation = coalesce((p_payload ->> 'orientation')::app.certificate_orientation, t.orientation),
      border_style = coalesce(p_payload ->> 'border_style', t.border_style),
      border_color = coalesce(p_payload ->> 'border_color', t.border_color),
      background_color = coalesce(p_payload ->> 'background_color', t.background_color),
      accent_color = coalesce(p_payload ->> 'accent_color', t.accent_color),
      background_path = nullif(btrim(coalesce(p_payload ->> 'background_path', t.background_path, '')), ''),
      seal = coalesce((p_payload ->> 'seal')::boolean, t.seal),
      logo = coalesce((p_payload ->> 'logo')::boolean, t.logo),
      is_active = coalesce((p_payload ->> 'is_active')::boolean, t.is_active)
    where t.id = v_id;
  end if;

  delete from certificate_template_fields f where f.template_id = v_id;

  for v_field in select * from jsonb_array_elements(v_fields) loop
    v_key := v_field ->> 'field_key';
    if v_key is null or v_key not in ('member_name', 'subject', 'rank', 'activity', 'date', 'serial',
                                      'verification_code', 'org_name', 'header', 'footer', 'signature', 'custom') then
      perform app.save_problem('field_key_invalid', jsonb_build_object('key', coalesce(v_key, '')));
    end if;
    -- Two placements of the same key would print one value twice in two places; the person editing cannot see which
    -- one the printer will use, so the second is refused rather than silently kept.
    if v_key <> 'custom' and v_key = any(v_keys) then
      perform app.save_problem('field_key_duplicated', jsonb_build_object('key', v_key));
    end if;
    v_keys := v_keys || v_key;
    v_order := v_order + 1;

    insert into certificate_template_fields (
      template_id, field_key, label_ar, label_en, x_pct, y_pct, width_pct,
      font_size, font_weight, align, color, sort_order)
    values (
      v_id, v_key,
      nullif(btrim(coalesce(v_field ->> 'label_ar', '')), ''),
      nullif(btrim(coalesce(v_field ->> 'label_en', '')), ''),
      least(greatest(coalesce((v_field ->> 'x_pct')::numeric, 10), 0), 100),
      least(greatest(coalesce((v_field ->> 'y_pct')::numeric, 10), 0), 100),
      least(greatest(coalesce((v_field ->> 'width_pct')::numeric, 80), 1), 100),
      least(greatest(coalesce((v_field ->> 'font_size')::numeric, 14), 6), 96),
      coalesce((v_field ->> 'font_weight')::smallint, 500),
      coalesce(v_field ->> 'align', 'center'),
      coalesce(v_field ->> 'color', '#12211f'),
      coalesce((v_field ->> 'sort_order')::int, v_order));
  end loop;

  perform app.audit_write('certificate.template_saved', 'certificate_templates', v_id, 'update', 'success',
    jsonb_build_object('code', v_code, 'fields', jsonb_array_length(v_fields)));
  return v_id;
end $$;

revoke all on function app.certificate_template_save(jsonb) from public;
grant execute on function app.certificate_template_save(jsonb) to authenticated;

/**
 * Every design with its fields, active first.
 *
 * One read for the list screen and the editor: a design without its fields is a design nobody can look at, and two
 * calls that can disagree about which is current is the drift this project keeps paying for.
 */
create or replace function app.certificate_templates_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if not (app.is_admin() or app.has_permission('progression.view', null)
          or app.has_permission('progression.manage', null)) then
    raise exception 'not allowed to read certificate designs' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', t.id, 'code', t.code, 'name_ar', t.name_ar, 'name_en', t.name_en,
             'orientation', t.orientation::text, 'border_style', t.border_style,
             'border_color', t.border_color, 'background_color', t.background_color,
             'accent_color', t.accent_color, 'background_path', t.background_path,
             'seal', t.seal, 'logo', t.logo, 'is_active', t.is_active,
             'fields', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'field_key', f.field_key, 'label_ar', f.label_ar, 'label_en', f.label_en,
                        'x_pct', f.x_pct, 'y_pct', f.y_pct, 'width_pct', f.width_pct,
                        'font_size', f.font_size, 'font_weight', f.font_weight,
                        'align', f.align, 'color', f.color, 'sort_order', f.sort_order)
                      order by f.sort_order, f.field_key)
                 from certificate_template_fields f where f.template_id = t.id), '[]'::jsonb))
           order by t.is_active desc, t.name_ar)
      from certificate_templates t
     where t.organization_id = v_org), '[]'::jsonb);
end $$;

revoke all on function app.certificate_templates_list() from public;
grant execute on function app.certificate_templates_list() to authenticated;
