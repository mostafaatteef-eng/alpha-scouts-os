-- 0090_consent_texts.sql — the guardian consent text, versioned, with the owner's own wording as version 1.
--
-- M09's acceptance criteria name the thing this file exists for: *the consent text version is stored with the
-- consent*, and *consent is immutable once given (new version = new consent)*. A sentence kept in a component
-- cannot satisfy either. So the text is a row, it is versioned, and a recorded consent pins the version it was
-- given against:
--
--   1. **The wording is the owner's, stored as he sent it.** Not drafted here, not reworded, not translated.
--      The message it came from is recorded in `source_ref`, so the sentence in the database can be traced back
--      to the sentence in his hand. `body_text` is the whole message; `structure` is only a table of contents
--      into it — section headings, the paragraph under each heading, and the exact label of every choice.
--   2. **A published version is never edited.** A trigger refuses any change to the body, the structure or the
--      version number. A wording change is a new version, and the old one stays readable for the consents that
--      pinned it. Editing version 1 in place would rewrite what a parent actually agreed to, which is the one
--      thing a consent record must never do.
--   3. **The structure cannot quote what the text does not say.** `app.consent_structure_missing` returns every
--      fragment the structure claims and the body does not contain, and publishing refuses while the list is
--      non-empty. A heading invented by the screen and a clause dropped from the text are the same defect: the
--      parent reads one thing and the record keeps another.
--   4. **One published version per organisation.** A partial unique index, not a convention: two "current"
--      texts is a form that shows one wording and records the other.
--
-- A field marked `from_text: false` is a field the form needs and the owner's text does not list. There is
-- exactly one today — the member's date of birth, which is open decision OD-1 — and marking it this way keeps
-- the exception visible in the data instead of hiding it inside the wording.

create table if not exists consent_texts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  version integer not null check (version > 0),
  status text not null default 'published' check (status in ('published', 'superseded')),
  -- The owner's message, character for character. This is the legal sentence, not a rendering of it.
  body_text text not null,
  -- A table of contents into `body_text`: headings, paragraphs and the exact label of every choice.
  structure jsonb not null,
  -- Where the wording came from, so the row can be traced to the sentence the owner wrote.
  source_ref text,
  change_reason text not null,
  published_by uuid references profiles(id),
  published_at timestamptz not null default now(),
  supersedes_id uuid references consent_texts(id),
  created_at timestamptz not null default now(),
  unique (organization_id, version),
  constraint consent_texts_body_ck check (length(btrim(body_text)) > 200),
  constraint consent_texts_structure_ck check (jsonb_typeof(structure) = 'object' and structure ? 'sections')
);

comment on table consent_texts is
  'The guardian consent wording, one row per version. A recorded consent pins the version it was given against, so a later wording change never rewrites an earlier agreement.';

create unique index if not exists consent_texts_one_published
  on consent_texts (organization_id) where status = 'published';

create index if not exists consent_texts_version_idx on consent_texts (organization_id, version desc);

-- ---------------------------------------------------------------- a published text is final

create or replace function app.consent_text_immutable()
returns trigger
language plpgsql
as $$
begin
  if new.body_text <> old.body_text
     or new.structure <> old.structure
     or new.version <> old.version
     or new.organization_id <> old.organization_id then
    raise exception 'a published consent text is never edited' using errcode = '42501';
  end if;

  if old.status = 'superseded' then
    raise exception 'a superseded consent text is final' using errcode = '42501';
  end if;

  -- published -> superseded is the only move, and it happens when the next version is published.
  if new.status <> 'superseded' then
    raise exception 'the only change a published consent text allows is being superseded' using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists consent_texts_immutable on consent_texts;
create trigger consent_texts_immutable before update on consent_texts
  for each row execute function app.consent_text_immutable();

alter table consent_texts enable row level security;
revoke all on consent_texts from anon, authenticated;
grant select on consent_texts to authenticated;

drop policy if exists consent_texts_read on consent_texts;
create policy consent_texts_read on consent_texts for select to authenticated
  using (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null));

-- ---------------------------------------------------------------- the structure against the text

-- Every fragment the structure quotes that the body does not contain. Empty array = the structure is a faithful
-- table of contents. A field the owner's text does not list carries `from_text: false` and is not checked,
-- because it is not a quotation.
create or replace function app.consent_structure_missing(p_body text, p_structure jsonb)
returns text[]
language sql
immutable
as $$
  with sections as (
    select value as s from jsonb_array_elements(coalesce(p_structure -> 'sections', '[]'::jsonb))
  ),
  fragments as (
    select p_structure ->> 'title' as fragment where coalesce(p_structure ->> 'title', '') <> ''
    union all
    select p_structure ->> 'description_heading' where coalesce(p_structure ->> 'description_heading', '') <> ''
    union all
    select p_structure ->> 'description' where coalesce(p_structure ->> 'description', '') <> ''
    union all
    select p_structure ->> 'note_heading' where coalesce(p_structure ->> 'note_heading', '') <> ''
    union all
    select p_structure ->> 'note' where coalesce(p_structure ->> 'note', '') <> ''
    union all
    select s ->> 'heading' from sections where coalesce((s ->> 'from_text')::boolean, true)
    union all
    select s ->> 'body' from sections where coalesce((s ->> 'from_text')::boolean, true)
    union all
    select s ->> 'note' from sections where coalesce((s ->> 'from_text')::boolean, true)
    union all
    select f ->> 'label'
      from sections, jsonb_array_elements(coalesce(s -> 'fields', '[]'::jsonb)) f
     where coalesce((f ->> 'from_text')::boolean, true)
    union all
    select o ->> 'label'
      from sections, jsonb_array_elements(coalesce(s -> 'options', '[]'::jsonb)) o
     where coalesce((o ->> 'from_text')::boolean, true)
  )
  select coalesce(array_agg(fragment), array[]::text[])
    from fragments
   where fragment is not null and fragment <> '' and strpos(p_body, fragment) = 0
$$;

revoke all on function app.consent_structure_missing(text, jsonb) from public;
grant execute on function app.consent_structure_missing(text, jsonb) to authenticated;

-- ---------------------------------------------------------------- publishing a version

create or replace function app.consent_text_publish(
  p_body_text text,
  p_structure jsonb,
  p_change_reason text,
  p_source_ref text default null,
  p_organization uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  -- The organisation is a parameter with the caller's organisation as its default: the wording belongs to an
  -- organisation, and "the first organisation in the table" is not the same answer once there is more than one.
  v_org uuid := coalesce(p_organization, app.current_organization_id());
  v_body text := btrim(coalesce(p_body_text, ''));
  v_reason text := btrim(coalesce(p_change_reason, ''));
  v_missing text[];
  v_current consent_texts%rowtype;
  v_next integer;
  v_id uuid;
begin
  if not (app.is_admin() or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to publish a consent text' using errcode = '42501';
  end if;

  if v_org is null then
    perform app.save_problem('organization_missing');
  end if;
  if length(v_reason) < 3 then
    perform app.save_problem('reason_required');
  end if;
  if length(v_body) <= 200 then
    perform app.save_problem('consent_text_too_short');
  end if;

  v_missing := app.consent_structure_missing(v_body, p_structure);
  if coalesce(array_length(v_missing, 1), 0) > 0 then
    perform app.save_problem('consent_structure_mismatch', jsonb_build_object('fragments', to_jsonb(v_missing)));
  end if;

  select * into v_current from consent_texts t where t.organization_id = v_org and t.status = 'published';
  select coalesce(max(t.version), 0) + 1 into v_next from consent_texts t where t.organization_id = v_org;

  update consent_texts t set status = 'superseded' where t.organization_id = v_org and t.status = 'published';

  insert into consent_texts (organization_id, version, status, body_text, structure, source_ref,
                             change_reason, published_by, supersedes_id)
  values (v_org, v_next, 'published', v_body, p_structure, nullif(btrim(coalesce(p_source_ref, '')), ''),
          v_reason, app.current_user_id(), v_current.id)
  returning id into v_id;

  perform app.audit_write('consent.text_published', 'consent_texts', v_id, 'create', 'success',
    jsonb_build_object('organization_id', v_org, 'version', v_next,
                       'superseded_version', v_current.version, 'reason', v_reason), 'internal');

  return jsonb_build_object('id', v_id, 'version', v_next, 'superseded_version', v_current.version);
end $$;

revoke all on function app.consent_text_publish(text, jsonb, text, text, uuid) from public;
grant execute on function app.consent_text_publish(text, jsonb, text, text, uuid) to authenticated;

create or replace function public.consent_text_publish(
  p_body_text text, p_structure jsonb, p_change_reason text, p_source_ref text default null,
  p_organization uuid default null
)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_text_publish(p_body_text, p_structure, p_change_reason, p_source_ref, p_organization) $$;

revoke all on function public.consent_text_publish(text, jsonb, text, text, uuid) from public, anon;
grant execute on function public.consent_text_publish(text, jsonb, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------- reading it

create or replace function app.consent_text_current()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_org uuid := app.current_organization_id(); v_row consent_texts%rowtype;
begin
  if not (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to read the consent text' using errcode = '42501';
  end if;

  select * into v_row from consent_texts t where t.organization_id = v_org and t.status = 'published';
  if not found then
    return jsonb_build_object('version', null);
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'version', v_row.version,
    'body_text', v_row.body_text,
    'structure', v_row.structure,
    'published_at', v_row.published_at,
    'source_ref', v_row.source_ref
  );
end $$;

revoke all on function app.consent_text_current() from public;
grant execute on function app.consent_text_current() to authenticated;

create or replace function app.consent_text_versions(p_organization uuid default null)
returns table (version integer, status text, published_at timestamptz, change_reason text, source_ref text,
               consents_recorded bigint)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to read the consent text' using errcode = '42501';
  end if;

  return query
    select t.version, t.status, t.published_at, t.change_reason, t.source_ref,
           (select count(*) from guardian_consents c where c.text_id = t.id)
      from consent_texts t
     where t.organization_id = coalesce(p_organization, app.current_organization_id())
     order by t.version desc;
end $$;

revoke all on function app.consent_text_versions(uuid) from public;
grant execute on function app.consent_text_versions(uuid) to authenticated;

create or replace function public.consent_text_current()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_text_current() $$;

create or replace function public.consent_text_versions(p_organization uuid default null)
returns table (version integer, status text, published_at timestamptz, change_reason text, source_ref text,
               consents_recorded bigint)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.consent_text_versions(p_organization) $$;

revoke all on function public.consent_text_current() from public, anon;
revoke all on function public.consent_text_versions(uuid) from public, anon;
grant execute on function public.consent_text_current() to authenticated;
grant execute on function public.consent_text_versions(uuid) to authenticated;

-- ---------------------------------------------------------------- version 1: the owner's own text

-- Idempotent, and callable by the reference seed: a migration runs before any organisation exists on a fresh
-- database, so the same function is what the seed calls once there is one. It never overwrites a later version.
create or replace function app.consent_text_seed(p_organization uuid default null)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  -- The organisation is a parameter with the caller's organisation as its default. A seed that could only ever
  -- reach "the first organisation in the table" is a seed a second organisation can never have, and the tests
  -- would pass on the wrong row.
  v_org uuid := coalesce(p_organization, app.current_organization_id());
  v_author uuid;
  v_id uuid;
begin
  if v_org is null then
    return null;
  end if;
  if exists (select 1 from consent_texts t where t.organization_id = v_org) then
    return (select t.version from consent_texts t where t.organization_id = v_org and t.status = 'published');
  end if;

  -- The publisher is a real holder of consent.update; with nobody holding it the row is still stored, with no
  -- signature invented for it.
  select ur.user_id into v_author
    from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
   where rp.permission_code = 'consent.update'
     and ur.scope_type = 'organization'
     and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
   order by ur.user_id
   limit 1;

  insert into consent_texts (organization_id, version, status, body_text, structure, source_ref,
                             change_reason, published_by)
  values (v_org, 1, 'published',
          $consent_body$ALPHA SCOUTS
موافقة ولي الأمر الإلكترونية
PARENTAL DIGITAL CONSENT

وصف النموذج
نرجو من ولي الأمر استكمال هذا النموذج للموافقة على تسجيل بيانات العضو وإدارتها إلكترونيًا، وتنظيم عضويته وتوزيعه على الوحدات ومتابعة حضوره ومشاركته في الأنشطة الكشفية.

القسم الأول — بيانات العضو
 • الاسم الرباعي للعضو *
 • كود العضوية (إن وجد)
 • المرحلة الكشفية *
 • اسم ولي الأمر *
 • صلة القرابة *
 • رقم الهاتف المحمول *
 • البريد الإلكتروني (اختياري)

القسم الثاني — الموافقة على معالجة البيانات
أقر بأنني ولي الأمر أو الممثل القانوني للعضو، وأوافق على تسجيل بياناته الأساسية وبيانات التواصل الضرورية، واستخدامها في إدارة العضوية وتوزيع الوحدات ومتابعة الحضور والغياب والأنشطة والتواصل بشأن سلامة العضو.
موافقة مطلوبة لإتمام التسجيل الإلكتروني
أوافق على تسجيل وإدارة بيانات العضو وفق التوضيح أعلاه.
لا أوافق.

القسم الثالث — البيانات الصحية والطوارئ
أوافق بصورة مستقلة على استخدام المعلومات الصحية الضرورية التي أقدمها للمجموعة، بالقدر اللازم لاتخاذ احتياطات السلامة والاستجابة للطوارئ.
أوافق على معالجة البيانات الصحية الضرورية لهذا الغرض.
لا أوافق على معالجة بيانات صحية إضافية.

القسم الرابع — التصوير والنشر الإعلامي
أوافق على التصوير والنشر في القنوات الرسمية للمجموعة.
أوافق على التوثيق الداخلي فقط دون النشر العام.
لا أوافق على التصوير أو النشر.

القسم الخامس — الإقرار النهائي
أقر بصحة البيانات التي أدخلتها، وبأنني اطلعت على أغراض جمع البيانات واستخدامها وحقوقي في طلب تصحيحها أو سحب الموافقة وفق الإجراءات المعتمدة.
أؤكد أنني ولي الأمر أو الممثل القانوني للعضو، وأقر بصحة البيانات والموافقات التي اخترتها.

نسخ اختيارات إعداد النموذج
معاينة توضيحية للنموذج، وليست نموذجًا منشورًا أو وسيلة لإرسال الموافقة فعليًا.$consent_body$,
          $consent_structure${
  "title": "ALPHA SCOUTS\nموافقة ولي الأمر الإلكترونية\nPARENTAL DIGITAL CONSENT",
  "description_heading": "وصف النموذج",
  "description": "نرجو من ولي الأمر استكمال هذا النموذج للموافقة على تسجيل بيانات العضو وإدارتها إلكترونيًا، وتنظيم عضويته وتوزيعه على الوحدات ومتابعة حضوره ومشاركته في الأنشطة الكشفية.",
  "sections": [
    {
      "key": "member",
      "heading": "القسم الأول — بيانات العضو",
      "fields": [
        {
          "key": "full_name",
          "label": "الاسم الرباعي للعضو *",
          "required": true
        },
        {
          "key": "scout_code",
          "label": "كود العضوية (إن وجد)",
          "required": false
        },
        {
          "key": "stage",
          "label": "المرحلة الكشفية *",
          "required": true
        },
        {
          "key": "birth_date",
          "label": "تاريخ الميلاد",
          "required": false,
          "from_text": false,
          "decision": "OD-1"
        },
        {
          "key": "guardian_name",
          "label": "اسم ولي الأمر *",
          "required": true
        },
        {
          "key": "relation",
          "label": "صلة القرابة *",
          "required": true
        },
        {
          "key": "phone",
          "label": "رقم الهاتف المحمول *",
          "required": true
        },
        {
          "key": "email",
          "label": "البريد الإلكتروني (اختياري)",
          "required": false
        }
      ]
    },
    {
      "key": "data",
      "heading": "القسم الثاني — الموافقة على معالجة البيانات",
      "body": "أقر بأنني ولي الأمر أو الممثل القانوني للعضو، وأوافق على تسجيل بياناته الأساسية وبيانات التواصل الضرورية، واستخدامها في إدارة العضوية وتوزيع الوحدات ومتابعة الحضور والغياب والأنشطة والتواصل بشأن سلامة العضو.",
      "note": "موافقة مطلوبة لإتمام التسجيل الإلكتروني",
      "options": [
        {
          "value": "granted",
          "label": "أوافق على تسجيل وإدارة بيانات العضو وفق التوضيح أعلاه."
        },
        {
          "value": "refused",
          "label": "لا أوافق."
        }
      ]
    },
    {
      "key": "health",
      "heading": "القسم الثالث — البيانات الصحية والطوارئ",
      "body": "أوافق بصورة مستقلة على استخدام المعلومات الصحية الضرورية التي أقدمها للمجموعة، بالقدر اللازم لاتخاذ احتياطات السلامة والاستجابة للطوارئ.",
      "options": [
        {
          "value": "essential",
          "label": "أوافق على معالجة البيانات الصحية الضرورية لهذا الغرض."
        },
        {
          "value": "none",
          "label": "لا أوافق على معالجة بيانات صحية إضافية."
        }
      ]
    },
    {
      "key": "media",
      "heading": "القسم الرابع — التصوير والنشر الإعلامي",
      "options": [
        {
          "value": "public",
          "label": "أوافق على التصوير والنشر في القنوات الرسمية للمجموعة."
        },
        {
          "value": "internal",
          "label": "أوافق على التوثيق الداخلي فقط دون النشر العام."
        },
        {
          "value": "none",
          "label": "لا أوافق على التصوير أو النشر."
        }
      ]
    },
    {
      "key": "declaration",
      "heading": "القسم الخامس — الإقرار النهائي",
      "body": "أقر بصحة البيانات التي أدخلتها، وبأنني اطلعت على أغراض جمع البيانات واستخدامها وحقوقي في طلب تصحيحها أو سحب الموافقة وفق الإجراءات المعتمدة.",
      "options": [
        {
          "value": "confirmed",
          "label": "أؤكد أنني ولي الأمر أو الممثل القانوني للعضو، وأقر بصحة البيانات والموافقات التي اخترتها."
        }
      ]
    }
  ]
}$consent_structure$::jsonb,
          'Telegram message 272047639 — the owner''s own text, 2026-12-27',
          'الإصدار الأول: نص ولي الأمر كما أرسله، بدون أي تعديل',
          v_author)
  returning id into v_id;

  perform app.audit_write('consent.text_seeded', 'consent_texts', v_id, 'create', 'success',
    jsonb_build_object('organization_id', v_org, 'version', 1), 'internal');

  return 1;
end $$;

revoke all on function app.consent_text_seed(uuid) from public;
grant execute on function app.consent_text_seed(uuid) to service_role;

do $$
begin
  perform app.consent_text_seed();
exception when others then
  -- No organisation yet on a fresh database: the reference seed applies version 1 once one exists.
  raise notice 'consent text version 1 is applied by the reference seed';
end $$;
