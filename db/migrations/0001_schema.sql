-- Business OS core schema.
-- Conventions:
--   * Every business-owned table carries business_id and composite foreign keys
--     (business_id, <ref>_id) so a row can never point at another business's data.
--   * Money is stored as bigint minor units (cents) with an explicit ISO currency code.
--   * Important records are archived (archived_at) instead of deleted.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------- identity
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and length(email) between 3 and 254),
  name text not null check (length(name) between 1 and 120),
  password_hash text not null,
  created_at timestamptz not null default now()
);
create unique index users_email_key on users (email);

create table sessions (
  id text primary key,                       -- sha256 of the session token; the raw token only lives in the cookie
  user_id uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_idx on sessions (user_id);

create table rate_limits (
  key text primary key,
  count integer not null,
  reset_at timestamptz not null
);

-- ---------------------------------------------------------------- businesses
create table businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  email text,
  phone text,
  address text,
  default_currency char(3) not null default 'USD' check (default_currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'UTC',
  date_format text not null default 'dd/MM/yyyy' check (date_format in ('dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd')),
  text_direction text not null default 'ltr' check (text_direction in ('ltr', 'rtl')),
  week_starts_on smallint not null default 1 check (week_starts_on between 0 and 6),
  operating_hours jsonb not null default '{
    "0": null,
    "1": {"open": "09:00", "close": "17:00"},
    "2": {"open": "09:00", "close": "17:00"},
    "3": {"open": "09:00", "close": "17:00"},
    "4": {"open": "09:00", "close": "17:00"},
    "5": {"open": "09:00", "close": "17:00"},
    "6": null
  }'::jsonb,
  invoice_prefix text not null default 'INV-' check (length(invoice_prefix) <= 12),
  next_invoice_number integer not null default 1001 check (next_invoice_number > 0),
  default_payment_terms_days integer not null default 14 check (default_payment_terms_days between 0 and 365),
  tax_enabled boolean not null default false,
  tax_name text not null default 'Tax' check (length(tax_name) <= 30),
  tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000),  -- basis points: 1700 = 17%
  invoice_footer text,
  created_by uuid references users (id),
  created_at timestamptz not null default now()
);

create type member_role as enum ('owner', 'manager', 'employee');

create table memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  user_id uuid not null references users (id) on delete restrict,
  role member_role not null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  can_view_finances boolean not null default false,   -- only meaningful for managers; owners always can
  job_title text check (length(job_title) <= 80),
  phone text check (length(phone) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);
create index memberships_user_idx on memberships (user_id) where status = 'active';

create table invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  email text not null check (email = lower(email)),
  role member_role not null check (role <> 'owner'),
  can_view_finances boolean not null default false,
  job_title text,
  token_hash text not null unique,
  invited_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references users (id),
  revoked_at timestamptz
);
create index invitations_business_idx on invitations (business_id);

-- ---------------------------------------------------------------- customers
create table customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  name text not null check (length(name) between 1 and 200),
  phone text check (length(phone) <= 40),
  phone_digits text generated always as (nullif(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), '')) stored,
  email text check (email = lower(email) and length(email) <= 254),
  company text check (length(company) <= 200),
  address text check (length(address) <= 500),
  status text not null default 'active' check (status in ('lead', 'active', 'inactive')),
  tags text[] not null default '{}',
  notes text check (length(notes) <= 10000),
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (business_id, id)
);
create index customers_business_name_idx on customers (business_id, lower(name)) where archived_at is null;
create index customers_business_email_idx on customers (business_id, email) where email is not null;
create index customers_business_phone_idx on customers (business_id, phone_digits) where phone_digits is not null;
create index customers_tags_idx on customers using gin (tags);

-- ---------------------------------------------------------------- projects / jobs
create table projects (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  name text not null check (length(name) between 1 and 200),
  description text check (length(description) <= 10000),
  customer_id uuid,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'waiting', 'completed', 'cancelled')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  start_date date,
  due_date date,
  price_minor bigint check (price_minor >= 0),
  currency char(3) check (currency ~ '^[A-Z]{3}$'),
  notes text check (length(notes) <= 10000),
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (business_id, id),
  foreign key (business_id, customer_id) references customers (business_id, id),
  check (due_date is null or start_date is null or due_date >= start_date),
  check ((price_minor is null) = (currency is null))
);
create index projects_business_status_idx on projects (business_id, status) where archived_at is null;
create index projects_customer_idx on projects (business_id, customer_id);

create table project_members (
  business_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  primary key (project_id, user_id),
  foreign key (business_id, project_id) references projects (business_id, id) on delete cascade,
  foreign key (business_id, user_id) references memberships (business_id, user_id)
);
create index project_members_user_idx on project_members (user_id);

-- ---------------------------------------------------------------- tasks
create table tasks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  title text not null check (length(title) between 1 and 300),
  description text check (length(description) <= 10000),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'waiting', 'completed')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  assignee_id uuid,
  due_date date,
  customer_id uuid,
  project_id uuid,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  archived_at timestamptz,
  unique (business_id, id),
  foreign key (business_id, customer_id) references customers (business_id, id),
  foreign key (business_id, project_id) references projects (business_id, id),
  foreign key (business_id, assignee_id) references memberships (business_id, user_id),
  check ((status = 'completed') = (completed_at is not null))
);
create index tasks_business_status_due_idx on tasks (business_id, status, due_date) where archived_at is null;
create index tasks_assignee_idx on tasks (business_id, assignee_id) where archived_at is null;
create index tasks_customer_idx on tasks (business_id, customer_id);
create index tasks_project_idx on tasks (business_id, project_id);

-- ---------------------------------------------------------------- appointments
create table appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  title text not null check (length(title) between 1 and 200),
  customer_id uuid,
  employee_id uuid,
  project_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled', 'no_show')),
  location text check (length(location) <= 300),
  notes text check (length(notes) <= 5000),
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, customer_id) references customers (business_id, id),
  foreign key (business_id, project_id) references projects (business_id, id),
  foreign key (business_id, employee_id) references memberships (business_id, user_id),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '24 hours'),
  -- Last line of defence against double booking: one employee cannot hold two live appointments at once.
  constraint appointments_no_double_booking exclude using gist (
    business_id with =,
    employee_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (employee_id is not null and status in ('scheduled', 'completed'))
);
create index appointments_business_time_idx on appointments (business_id, starts_at);
create index appointments_customer_idx on appointments (business_id, customer_id);

-- ---------------------------------------------------------------- money
create table invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  number text,                                  -- assigned when the invoice is issued
  customer_id uuid not null,
  project_id uuid,
  status text not null default 'draft' check (status in ('draft', 'issued', 'partially_paid', 'paid', 'void')),
  issue_date date not null,
  due_date date not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_name text,
  tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  amount_paid_minor bigint not null default 0 check (amount_paid_minor >= 0),
  notes text check (length(notes) <= 5000),
  issued_at timestamptz,
  voided_at timestamptz,
  void_reason text,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, number),
  foreign key (business_id, customer_id) references customers (business_id, id),
  foreign key (business_id, project_id) references projects (business_id, id),
  check (due_date >= issue_date),
  check (discount_minor <= subtotal_minor),
  check (total_minor = subtotal_minor - discount_minor + tax_minor),
  check (amount_paid_minor <= total_minor),
  check ((status = 'draft') = (number is null)),
  check (status <> 'paid' or amount_paid_minor = total_minor)
);
create index invoices_business_status_idx on invoices (business_id, status, due_date);
create index invoices_customer_idx on invoices (business_id, customer_id);

create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  invoice_id uuid not null,
  position integer not null,
  description text not null check (length(description) between 1 and 500),
  quantity_milli bigint not null check (quantity_milli > 0),      -- 1.5 units = 1500
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  line_total_minor bigint not null check (line_total_minor >= 0),
  foreign key (business_id, invoice_id) references invoices (business_id, id) on delete cascade,
  unique (invoice_id, position)
);

-- Income records are the single ledger of money actually received.
-- A payment against an invoice IS an income record with invoice_id set, so it is never counted twice.
create table income_records (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  received_on date not null,
  category text not null default 'Sales' check (length(category) between 1 and 60),
  customer_id uuid,
  invoice_id uuid,
  description text check (length(description) <= 1000),
  payment_method text not null default 'other' check (payment_method in ('cash', 'card', 'bank_transfer', 'check', 'mobile', 'other')),
  reference text check (length(reference) <= 120),
  idempotency_key text,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references users (id),
  archive_reason text,
  unique (business_id, id),
  unique (business_id, idempotency_key),
  foreign key (business_id, customer_id) references customers (business_id, id),
  foreign key (business_id, invoice_id) references invoices (business_id, id)
);
create index income_business_date_idx on income_records (business_id, received_on) where archived_at is null;
create index income_invoice_idx on income_records (business_id, invoice_id) where invoice_id is not null;

create table expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  spent_on date not null,
  category text not null default 'General' check (length(category) between 1 and 60),
  supplier text check (length(supplier) <= 200),
  description text check (length(description) <= 1000),
  payment_method text not null default 'other' check (payment_method in ('cash', 'card', 'bank_transfer', 'check', 'mobile', 'other')),
  project_id uuid,
  idempotency_key text,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references users (id),
  archive_reason text,
  unique (business_id, id),
  unique (business_id, idempotency_key),
  foreign key (business_id, project_id) references projects (business_id, id)
);
create index expenses_business_date_idx on expenses (business_id, spent_on) where archived_at is null;

-- ---------------------------------------------------------------- documents
create table documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  file_name text not null check (length(file_name) between 1 and 255),
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  storage_key text not null unique,
  customer_id uuid,
  project_id uuid,
  expense_id uuid,
  uploaded_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  foreign key (business_id, customer_id) references customers (business_id, id),
  foreign key (business_id, project_id) references projects (business_id, id),
  foreign key (business_id, expense_id) references expenses (business_id, id)
);
create index documents_business_idx on documents (business_id, created_at desc) where archived_at is null;

-- ---------------------------------------------------------------- activity + notifications
create table activity_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  actor_id uuid references users (id),
  event_type text not null check (length(event_type) <= 60),
  entity_type text not null check (entity_type in ('customer', 'task', 'appointment', 'project', 'income', 'expense', 'invoice', 'document', 'member', 'business')),
  entity_id uuid,
  customer_id uuid,           -- denormalised link so a customer's timeline is one indexed query
  summary text not null check (length(summary) <= 500),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_business_idx on activity_events (business_id, created_at desc);
create index activity_customer_idx on activity_events (business_id, customer_id, created_at desc) where customer_id is not null;
create index activity_entity_idx on activity_events (business_id, entity_type, entity_id);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text check (link like '/%'),
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on notifications (user_id, business_id, created_at desc);

-- ---------------------------------------------------------------- integrity triggers
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger customers_touch before update on customers for each row execute function touch_updated_at();
create trigger projects_touch before update on projects for each row execute function touch_updated_at();
create trigger tasks_touch before update on tasks for each row execute function touch_updated_at();
create trigger appointments_touch before update on appointments for each row execute function touch_updated_at();
create trigger invoices_touch before update on invoices for each row execute function touch_updated_at();
create trigger income_touch before update on income_records for each row execute function touch_updated_at();
create trigger expenses_touch before update on expenses for each row execute function touch_updated_at();
create trigger memberships_touch before update on memberships for each row execute function touch_updated_at();

-- Issued invoices are financial history: their content can no longer change, only payments and voiding.
create or replace function invoices_guard() returns trigger language plpgsql as $$
begin
  if old.status = 'void' then
    raise exception 'Void invoices cannot be changed' using errcode = 'P0001';
  end if;
  if old.status <> 'draft' and (
       new.customer_id is distinct from old.customer_id or
       new.currency is distinct from old.currency or
       new.subtotal_minor is distinct from old.subtotal_minor or
       new.discount_minor is distinct from old.discount_minor or
       new.tax_minor is distinct from old.tax_minor or
       new.tax_rate_bp is distinct from old.tax_rate_bp or
       new.total_minor is distinct from old.total_minor or
       new.issue_date is distinct from old.issue_date or
       new.number is distinct from old.number) then
    raise exception 'Issued invoices cannot be edited' using errcode = 'P0001';
  end if;
  if new.status = 'draft' and old.status <> 'draft' then
    raise exception 'An issued invoice cannot return to draft' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger invoices_guard before update on invoices for each row execute function invoices_guard();

create or replace function invoice_items_guard() returns trigger language plpgsql as $$
declare
  inv_status text;
begin
  select status into inv_status from invoices where id = coalesce(new.invoice_id, old.invoice_id);
  -- inv_status is null when the parent draft itself is being discarded (cascade).
  if inv_status is not null and inv_status <> 'draft' then
    raise exception 'Line items of an issued invoice cannot be changed' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger invoice_items_guard before insert or update or delete on invoice_items
  for each row execute function invoice_items_guard();

-- Financial records are never hard-deleted.
create or replace function forbid_delete() returns trigger language plpgsql as $$
begin
  raise exception '% records cannot be deleted; archive them instead', tg_table_name using errcode = 'P0001';
end $$;
create trigger income_no_delete before delete on income_records for each row execute function forbid_delete();
create trigger expenses_no_delete before delete on expenses for each row execute function forbid_delete();
create or replace function invoices_forbid_delete() returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' then
    raise exception 'Issued invoices cannot be deleted; void them instead' using errcode = 'P0001';
  end if;
  return old;
end $$;
create trigger invoices_no_delete before delete on invoices for each row execute function invoices_forbid_delete();
create trigger activity_no_delete before delete on activity_events for each row execute function forbid_delete();

-- Audit events are append-only.
create or replace function forbid_update() returns trigger language plpgsql as $$
begin
  raise exception '% records are read-only', tg_table_name using errcode = 'P0001';
end $$;
create trigger activity_no_update before update on activity_events for each row execute function forbid_update();
