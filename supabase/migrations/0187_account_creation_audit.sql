-- 0187 — creating an account, and granting a role, are recorded.
--
-- The accounts screen creates accounts through app.admin_create_account, and until now that call left no trace: neither
-- audit table held a row for the account it made, nor for any account ever made. An administrator is trusted to create
-- another administrator (owner's decision, ADR 0002), but a decision to trust an action is worth nothing if the action
-- cannot be seen afterwards. This attaches the audit trigger the rest of the schema already uses.
--
-- The write is in the same transaction as the account. If it cannot be inserted the statement fails and the account is
-- not created: an audit that silently skips its own write is worse than none, because it looks like a record.
--
-- Role grants are NOT re-audited here: they already write to audit_events through the appointment trigger, and a second
-- record of the same grant in a second table would be two sources of truth for one fact. Only the staff account row —
-- the account itself, its name and its temporary-password flag — was unrecorded.
--
-- entity_id is the account's user_id — staff_accounts has no id column of its own, so app.audit_row() cannot be used as
-- it stands (it reads coalesce(new.id, old.id)). This variant names the column explicitly.

create or replace function app.audit_account_row() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  insert into audit_log (actor_id, action, entity_type, entity_id, before, after)
  values (
    app.current_user_id(),
    lower(tg_op),
    tg_table_name,
    coalesce(new.user_id, old.user_id),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

comment on function app.audit_account_row() is
  'Records a staff account or a role grant in audit_log, keyed by user_id. Raises if the row cannot be written, so the caller fails with it.';

drop trigger if exists staff_accounts_audit on staff_accounts;
create trigger staff_accounts_audit after insert or update or delete on staff_accounts
  for each row execute function app.audit_account_row();
