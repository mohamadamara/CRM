-- Money flow: students who pay per lesson, workers on a monthly salary, fixed monthly bills (rent, electricity…)
-- and the owner's own money put into / taken out of the business.
--
-- Student payments are income_records with student_id set; salary and bill payments are expenses with
-- worker_id / bill_id and pay_month set. So every shekel still lives in the one income/expense ledger and is
-- never counted twice. Owner money is kept apart: it is not income and not an expense.

-- ---------------------------------------------------------------- students
create table students (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  name text not null check (length(name) between 1 and 200),
  phone text check (length(phone) <= 40),
  parent_name text check (length(parent_name) <= 200),
  lesson_price_minor bigint not null default 0 check (lesson_price_minor >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  notes text check (length(notes) <= 5000),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create index students_business_name_idx on students (business_id, lower(name));

-- One row = one or more lessons given on a day. Amount owed = lesson_count × price_minor.
create table lessons (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  student_id uuid not null,
  lesson_date date not null,
  lesson_count integer not null default 1 check (lesson_count between 1 and 100),
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  worker_id uuid,
  notes text check (length(notes) <= 1000),
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  foreign key (business_id, student_id) references students (business_id, id)
);
create index lessons_student_idx on lessons (business_id, student_id, lesson_date desc) where archived_at is null;
create index lessons_date_idx on lessons (business_id, lesson_date) where archived_at is null;

-- ---------------------------------------------------------------- workers
create table workers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  name text not null check (length(name) between 1 and 200),
  phone text check (length(phone) <= 40),
  job_title text check (length(job_title) <= 80),
  monthly_salary_minor bigint not null check (monthly_salary_minor >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  pay_day smallint not null default 1 check (pay_day between 1 and 28),
  start_date date not null,
  notes text check (length(notes) <= 5000),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);

alter table lessons add foreign key (business_id, worker_id) references workers (business_id, id);

-- ---------------------------------------------------------------- fixed monthly bills
create table bills (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  name text not null check (length(name) between 1 and 120),
  category text not null default 'Rent' check (length(category) between 1 and 60),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  due_day smallint not null default 1 check (due_day between 1 and 28),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);

-- ---------------------------------------------------------------- owner's own money
create table owner_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete restrict,
  direction text not null check (direction in ('in', 'out')),   -- in = from my pocket into the business
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  happened_on date not null,
  note text check (length(note) <= 1000),
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references users (id)
);
create index owner_tx_business_idx on owner_transactions (business_id, happened_on) where archived_at is null;

-- ---------------------------------------------------------------- links from the ledger
alter table income_records add column student_id uuid;
alter table income_records add foreign key (business_id, student_id) references students (business_id, id);
create index income_student_idx on income_records (business_id, student_id) where student_id is not null;

alter table expenses add column worker_id uuid;
alter table expenses add column bill_id uuid;
alter table expenses add column pay_month date check (pay_month is null or extract(day from pay_month) = 1);
alter table expenses add foreign key (business_id, worker_id) references workers (business_id, id);
alter table expenses add foreign key (business_id, bill_id) references bills (business_id, id);
alter table expenses add check (worker_id is null or bill_id is null);
create index expenses_worker_idx on expenses (business_id, worker_id, pay_month) where worker_id is not null;
create index expenses_bill_idx on expenses (business_id, bill_id, pay_month) where bill_id is not null;

alter table activity_events drop constraint activity_events_entity_type_check;
alter table activity_events add constraint activity_events_entity_type_check check (entity_type in (
  'customer', 'task', 'appointment', 'project', 'income', 'expense', 'invoice', 'document', 'member', 'business',
  'student', 'lesson', 'worker', 'bill', 'owner_money'));

create trigger students_touch before update on students for each row execute function touch_updated_at();
create trigger workers_touch before update on workers for each row execute function touch_updated_at();
create trigger bills_touch before update on bills for each row execute function touch_updated_at();
create trigger owner_tx_no_delete before delete on owner_transactions for each row execute function forbid_delete();
create trigger lessons_no_delete before delete on lessons for each row execute function forbid_delete();

-- ---------------------------------------------------------------- security: money people only
grant select, insert, update on students, lessons, workers, bills, owner_transactions to app_user;

alter table students enable row level security;
create policy students_all on students for all using (app.can_finance(business_id)) with check (app.can_finance(business_id));

alter table lessons enable row level security;
create policy lessons_all on lessons for all using (app.can_finance(business_id))
  with check (app.can_finance(business_id) and created_by = app.uid());

alter table workers enable row level security;
create policy workers_all on workers for all using (app.can_finance(business_id)) with check (app.can_finance(business_id));

alter table bills enable row level security;
create policy bills_all on bills for all using (app.can_finance(business_id)) with check (app.can_finance(business_id));

alter table owner_transactions enable row level security;
create policy owner_tx_all on owner_transactions for all using (app.can_finance(business_id))
  with check (app.can_finance(business_id) and created_by = app.uid());

drop policy activity_select on activity_events;
create policy activity_select on activity_events for select using (
  case
    when entity_type in ('invoice', 'income', 'expense', 'student', 'lesson', 'worker', 'bill', 'owner_money') then app.can_finance(business_id)
    else app.is_staff(business_id) or (app.is_member(business_id) and actor_id = app.uid())
  end);
