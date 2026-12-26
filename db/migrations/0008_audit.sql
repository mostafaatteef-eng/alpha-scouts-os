-- 0008_audit.sql — append-only audit log and the trigger that fills it

create table audit_log (
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  ip inet,
  created_at timestamptz not null default now()
);

create index audit_log_entity_idx on audit_log (entity_type, entity_id, created_at desc);
create index audit_log_actor_idx on audit_log (actor_id, created_at desc);

-- Append-only: no updates, no deletes, for anyone.
create or replace function app.audit_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end;
$$;

create trigger audit_log_no_update before update or delete on audit_log
  for each row execute function app.audit_immutable();

create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  insert into audit_log (actor_id, action, entity_type, entity_id, before, after)
  values (
    app.current_user_id(),
    lower(tg_op),
    tg_table_name,
    coalesce(new.id, old.id),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger members_audit after insert or update or delete on members
  for each row execute function app.audit_row();
create trigger transactions_audit after insert or update or delete on transactions
  for each row execute function app.audit_row();
create trigger user_roles_audit after insert or update or delete on user_roles
  for each row execute function app.audit_row();
create trigger incidents_audit after insert or update on safeguarding_incidents
  for each row execute function app.audit_row();
