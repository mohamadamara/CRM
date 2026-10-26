-- Row Level Security: tenant isolation and role rules enforced by the database itself.
--
-- The application connects with a privileged role, and every request that touches business data runs inside
-- a transaction that does:
--     select set_config('app.user_id', <verified user id>, true);
--     set local role app_user;
-- From that point PostgreSQL only exposes rows allowed by the policies below, regardless of the SQL the
-- application sends. Authentication tables (users, sessions, rate_limits) are never granted to app_user.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin;
  end if;
end $$;

-- The connecting role must be able to switch into app_user.
do $$
begin
  execute format('grant app_user to %I', current_user);
exception when others then
  null; -- superusers (local development) can always switch roles
end $$;

create schema if not exists app;
grant usage on schema app to app_user;
grant usage on schema public to app_user;

-- ---------------------------------------------------------------- helper functions
create or replace function app.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- security definer: these read memberships without being subject to its own policies (avoids recursion).
create or replace function app.member_role(b uuid) returns member_role
language sql stable security definer set search_path = public as $$
  select role from memberships where business_id = b and user_id = app.uid() and status = 'active'
$$;

create or replace function app.is_member(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.member_role(b) is not null
$$;

create or replace function app.is_staff(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app.member_role(b) in ('owner', 'manager'), false)
$$;

create or replace function app.is_owner(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app.member_role(b) = 'owner', false)
$$;

create or replace function app.can_finance(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships
    where business_id = b and user_id = app.uid() and status = 'active'
      and (role = 'owner' or (role = 'manager' and can_view_finances))
  )
$$;

-- An employee sees a project when they are on it or have a task in it.
create or replace function app.can_see_project(b uuid, p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_staff(b)
    or (app.is_member(b) and (
      exists (select 1 from project_members where project_id = p and user_id = app.uid())
      or exists (select 1 from tasks where business_id = b and project_id = p and assignee_id = app.uid() and archived_at is null)
    ))
$$;

-- An employee sees a customer only when they have work for that customer.
create or replace function app.can_see_customer(b uuid, c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_staff(b)
    or (app.is_member(b) and (
      exists (select 1 from tasks where business_id = b and customer_id = c and assignee_id = app.uid() and archived_at is null)
      or exists (select 1 from appointments where business_id = b and customer_id = c and employee_id = app.uid() and status <> 'cancelled')
      or exists (
        select 1 from projects pr join project_members pm on pm.project_id = pr.id
        where pr.business_id = b and pr.customer_id = c and pm.user_id = app.uid() and pr.archived_at is null)
    ))
$$;

grant execute on all functions in schema app to app_user;

-- ---------------------------------------------------------------- grants
grant select, update on businesses to app_user;
grant select, insert, update on memberships, invitations to app_user;
grant select, insert, update on customers, projects, tasks, appointments to app_user;
grant select, insert, delete on project_members to app_user;
grant select, insert, update on invoices, income_records, expenses, documents to app_user;
grant select, insert, update, delete on invoice_items to app_user;
grant delete on invoices to app_user;      -- trigger only allows discarding drafts
grant select, insert on activity_events to app_user;
grant select, update on notifications to app_user;

-- ---------------------------------------------------------------- policies
alter table businesses enable row level security;
create policy businesses_select on businesses for select using (app.is_member(id));
create policy businesses_update on businesses for update using (app.is_owner(id)) with check (app.is_owner(id));

alter table memberships enable row level security;
create policy memberships_select on memberships for select using (app.is_member(business_id));
create policy memberships_insert on memberships for insert with check (app.is_owner(business_id));
create policy memberships_update on memberships for update using (app.is_owner(business_id)) with check (app.is_owner(business_id));

alter table invitations enable row level security;
create policy invitations_all on invitations for all using (app.is_owner(business_id)) with check (app.is_owner(business_id));

alter table customers enable row level security;
create policy customers_select on customers for select using (app.can_see_customer(business_id, id));
create policy customers_insert on customers for insert with check (app.is_staff(business_id));
create policy customers_update on customers for update using (app.is_staff(business_id)) with check (app.is_staff(business_id));

alter table projects enable row level security;
create policy projects_select on projects for select using (app.can_see_project(business_id, id));
create policy projects_insert on projects for insert with check (app.is_staff(business_id));
create policy projects_update on projects for update using (app.is_staff(business_id)) with check (app.is_staff(business_id));

alter table project_members enable row level security;
create policy project_members_select on project_members for select using (app.is_member(business_id));
create policy project_members_insert on project_members for insert with check (app.is_staff(business_id));
create policy project_members_delete on project_members for delete using (app.is_staff(business_id));

alter table tasks enable row level security;
create policy tasks_select on tasks for select
  using (app.is_staff(business_id) or (app.is_member(business_id) and (assignee_id = app.uid() or created_by = app.uid())));
create policy tasks_insert on tasks for insert
  with check (created_by = app.uid() and (app.is_staff(business_id) or (app.is_member(business_id) and assignee_id = app.uid())));
create policy tasks_update on tasks for update
  using (app.is_staff(business_id) or (app.is_member(business_id) and (assignee_id = app.uid() or created_by = app.uid())))
  with check (app.is_staff(business_id) or (app.is_member(business_id) and assignee_id = app.uid()));

alter table appointments enable row level security;
create policy appointments_select on appointments for select
  using (app.is_staff(business_id) or (app.is_member(business_id) and employee_id = app.uid()));
create policy appointments_insert on appointments for insert with check (app.is_staff(business_id) and created_by = app.uid());
create policy appointments_update on appointments for update using (app.is_staff(business_id)) with check (app.is_staff(business_id));

alter table invoices enable row level security;
create policy invoices_select on invoices for select using (app.can_finance(business_id));
create policy invoices_insert on invoices for insert with check (app.can_finance(business_id) and created_by = app.uid());
create policy invoices_update on invoices for update using (app.can_finance(business_id)) with check (app.can_finance(business_id));
create policy invoices_delete on invoices for delete using (app.can_finance(business_id));

alter table invoice_items enable row level security;
create policy invoice_items_all on invoice_items for all using (app.can_finance(business_id)) with check (app.can_finance(business_id));

alter table income_records enable row level security;
create policy income_select on income_records for select using (app.can_finance(business_id));
create policy income_insert on income_records for insert with check (app.can_finance(business_id) and created_by = app.uid());
create policy income_update on income_records for update using (app.can_finance(business_id)) with check (app.can_finance(business_id));

alter table expenses enable row level security;
create policy expenses_select on expenses for select using (app.can_finance(business_id));
create policy expenses_insert on expenses for insert with check (app.can_finance(business_id) and created_by = app.uid());
create policy expenses_update on expenses for update using (app.can_finance(business_id)) with check (app.can_finance(business_id));

alter table documents enable row level security;
create policy documents_select on documents for select using (
  case
    when expense_id is not null then app.can_finance(business_id)
    else app.is_staff(business_id)
      or (app.is_member(business_id) and (
        uploaded_by = app.uid()
        or (project_id is not null and app.can_see_project(business_id, project_id))
        or (customer_id is not null and app.can_see_customer(business_id, customer_id))))
  end);
create policy documents_insert on documents for insert with check (
  uploaded_by = app.uid() and app.is_member(business_id)
  and (expense_id is null or app.can_finance(business_id)));
create policy documents_update on documents for update
  using (app.is_staff(business_id) or (app.is_member(business_id) and uploaded_by = app.uid()))
  with check (app.is_staff(business_id) or (app.is_member(business_id) and uploaded_by = app.uid()));

alter table activity_events enable row level security;
create policy activity_select on activity_events for select using (
  case
    when entity_type in ('invoice', 'income', 'expense') then app.can_finance(business_id)
    else app.is_staff(business_id) or (app.is_member(business_id) and actor_id = app.uid())
  end);
create policy activity_insert on activity_events for insert with check (app.is_member(business_id) and actor_id = app.uid());

alter table notifications enable row level security;
create policy notifications_select on notifications for select using (user_id = app.uid());
create policy notifications_update on notifications for update using (user_id = app.uid()) with check (user_id = app.uid());

-- ---------------------------------------------------------------- column rules employees cannot bypass
-- Employees may move tasks assigned to them through statuses, but only edit the details of tasks they created.
create or replace function tasks_employee_guard() returns trigger language plpgsql as $$
begin
  if app.uid() is not null
     and app.member_role(new.business_id) = 'employee'
     and old.created_by is distinct from app.uid()
     and (new.title is distinct from old.title
       or new.description is distinct from old.description
       or new.assignee_id is distinct from old.assignee_id
       or new.due_date is distinct from old.due_date
       or new.priority is distinct from old.priority
       or new.customer_id is distinct from old.customer_id
       or new.project_id is distinct from old.project_id
       or new.archived_at is distinct from old.archived_at) then
    raise exception 'Employees can only change the status of tasks assigned to them' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger tasks_employee_guard before update on tasks for each row execute function tasks_employee_guard();

-- ---------------------------------------------------------------- privileged helpers callable by members
-- Notifications for other members (e.g. "a task was assigned to you"). The caller must be an active member and
-- the recipient must be an active member of the same business.
create or replace function app.notify(b uuid, recipient uuid, k text, t text, bdy text, lnk text, dk text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app.is_member(b) then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if not exists (select 1 from memberships where business_id = b and user_id = recipient and status = 'active') then
    return;
  end if;
  insert into notifications (business_id, user_id, kind, title, body, link, dedupe_key)
  values (b, recipient, k, left(t, 200), left(bdy, 500), lnk, dk)
  on conflict (user_id, dedupe_key) do nothing;
end $$;
grant execute on function app.notify(uuid, uuid, text, text, text, text, text) to app_user;

-- Keep customers.last_activity_at current from the activity log, whoever the actor is.
create or replace function activity_touch_customer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.customer_id is not null then
    update customers set last_activity_at = new.created_at
    where business_id = new.business_id and id = new.customer_id and last_activity_at < new.created_at;
  end if;
  return new;
end $$;
create trigger activity_touch_customer after insert on activity_events
  for each row execute function activity_touch_customer();
