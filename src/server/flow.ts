import { z } from "zod";
import { withTenant, type Tx } from "./db";
import type { Ctx } from "./types";
import { logActivity } from "./activity";
import { PAYMENT_METHOD_VALUES } from "./finance";
import { can } from "@/lib/permissions";
import { AppError, forbidden, invalid, notFound } from "@/lib/errors";
import { dateString, optionalPhone, optionalText, optionalUuid, parseInput, requiredText, uuid } from "@/lib/validation";
import { formatMoney, parseMoney } from "@/lib/money";
import { endOfMonth, isValidDate, todayIn } from "@/lib/time";

// Money flow: students (pay per lesson), workers (monthly salary), fixed monthly bills and the owner's own money.
// Student payments are income records and salary / bill payments are expenses, so the Money pages, reports and
// overview keep counting everything exactly once. Owner money is kept apart from income and expenses.

export const STUDENT_PAYMENT_CATEGORY = "Student payments";
export const SALARY_CATEGORY = "Salaries";
export { BILL_CATEGORIES } from "@/lib/categories";

function assertFinance(ctx: Ctx) {
  if (!can(ctx, "finance.manage")) throw forbidden("You don't have access to money records.");
}

function amount(ctx: Ctx, input: string, label = "amount", allowZero = false) {
  const cur = ctx.business.defaultCurrency;
  const minor = parseMoney(input, cur);
  if (minor === null || minor < 0 || (!allowZero && minor === 0)) {
    throw invalid(`Enter a valid ${label}, e.g. 250 or 250.50`, { [label === "amount" ? "amount" : label]: "Invalid amount" });
  }
  return minor;
}

/** "2026-10" (or anything else) -> first day of that month, defaulting to the current month. */
export function monthStart(ctx: Ctx, month?: string | null): string {
  if (month && /^\d{4}-\d{2}$/.test(month) && isValidDate(month + "-01")) return month + "-01";
  return todayIn(ctx.business.timezone).slice(0, 7) + "-01";
}

const moneyField = z.string({ error: "Amount is required" });
const paymentMethod = z.enum(PAYMENT_METHOD_VALUES).default("cash");

// ------------------------------------------------------------------ students

export type StudentRow = {
  id: string;
  name: string;
  phone: string | null;
  parentName: string | null;
  lessonPriceMinor: number;
  currency: string;
  notes: string | null;
  status: "active" | "inactive";
  lessonsTotalMinor: number;
  paidTotalMinor: number;
  balanceMinor: number; // > 0: the student owes you; < 0: paid in advance
  lessonsThisMonth: number;
  lastLessonOn: string | null;
};

const studentSchema = z.object({
  name: requiredText(200, "Name"),
  phone: optionalPhone,
  parentName: optionalText(200, "Parent name"),
  lessonPrice: z.string().default("0"),
  notes: optionalText(5000, "Notes"),
  status: z.enum(["active", "inactive"]).default("active"),
});

async function studentRows(tx: Tx, ctx: Ctx, opts: { id?: string; q?: string; status?: string; month: string }) {
  const q = (opts.q ?? "").trim().slice(0, 100);
  const like = "%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%";
  return tx<StudentRow[]>`
    select s.id, s.name, s.phone, s.parent_name, s.lesson_price_minor, s.currency, s.notes, s.status,
      coalesce(l.total, 0)::bigint as lessons_total_minor,
      coalesce(p.total, 0)::bigint as paid_total_minor,
      (coalesce(l.total, 0) - coalesce(p.total, 0))::bigint as balance_minor,
      coalesce(l.this_month, 0)::int as lessons_this_month,
      l.last_on as last_lesson_on
    from students s
    left join lateral (
      select sum(lesson_count * price_minor) as total,
        sum(lesson_count) filter (where lesson_date between ${opts.month}::date and ${endOfMonth(opts.month)}::date) as this_month,
        max(lesson_date) as last_on
      from lessons where business_id = s.business_id and student_id = s.id and archived_at is null
    ) l on true
    left join lateral (
      select sum(amount_minor) as total from income_records
      where business_id = s.business_id and student_id = s.id and archived_at is null
    ) p on true
    where s.business_id = ${ctx.businessId}
      ${opts.id ? tx`and s.id = ${opts.id}` : tx``}
      ${opts.status === "active" || opts.status === "inactive" ? tx`and s.status = ${opts.status}` : tx``}
      ${q ? tx`and (s.name ilike ${like} or s.phone ilike ${like} or s.parent_name ilike ${like})` : tx``}
    order by s.status, lower(s.name)`;
}

export async function listStudents(ctx: Ctx, opts: { q?: string; status?: string } = {}) {
  assertFinance(ctx);
  const month = monthStart(ctx);
  return withTenant(ctx, (tx) => studentRows(tx, ctx, { ...opts, month }));
}

export type LessonRow = {
  id: string;
  lessonDate: string;
  lessonCount: number;
  priceMinor: number;
  currency: string;
  workerName: string | null;
  notes: string | null;
};

export type StudentPaymentRow = {
  id: string;
  amountMinor: number;
  currency: string;
  receivedOn: string;
  paymentMethod: string;
  description: string | null;
};

export async function getStudent(ctx: Ctx, id: string) {
  assertFinance(ctx);
  if (!z.uuid().safeParse(id).success) return null;
  return withTenant(ctx, async (tx) => {
    const [student] = await studentRows(tx, ctx, { id, month: monthStart(ctx) });
    if (!student) return null;
    const lessons = await tx<LessonRow[]>`
      select l.id, l.lesson_date, l.lesson_count, l.price_minor, l.currency, w.name as worker_name, l.notes
      from lessons l left join workers w on w.id = l.worker_id
      where l.business_id = ${ctx.businessId} and l.student_id = ${id} and l.archived_at is null
      order by l.lesson_date desc, l.created_at desc limit 500`;
    const payments = await tx<StudentPaymentRow[]>`
      select id, amount_minor, currency, received_on, payment_method, description from income_records
      where business_id = ${ctx.businessId} and student_id = ${id} and archived_at is null
      order by received_on desc, created_at desc limit 500`;
    return { student, lessons, payments };
  });
}

export async function saveStudent(ctx: Ctx, id: string | null, input: unknown): Promise<string> {
  assertFinance(ctx);
  const data = parseInput(studentSchema, input);
  const price = amount(ctx, data.lessonPrice || "0", "lessonPrice", true);
  return withTenant(ctx, async (tx) => {
    if (id) {
      const studentId = parseInput(uuid, id);
      const [row] = await tx<{ id: string }[]>`
        update students set name = ${data.name}, phone = ${data.phone}, parent_name = ${data.parentName},
          lesson_price_minor = ${price}, notes = ${data.notes}, status = ${data.status}
        where id = ${studentId} and business_id = ${ctx.businessId} returning id`;
      if (!row) throw notFound("Student");
      return row.id;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into students (business_id, name, phone, parent_name, lesson_price_minor, currency, notes, status, created_by)
      values (${ctx.businessId}, ${data.name}, ${data.phone}, ${data.parentName}, ${price}, ${ctx.business.defaultCurrency},
        ${data.notes}, ${data.status}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, { type: "student.created", entityType: "student", entityId: row.id, summary: `Added student ${data.name}` });
    return row.id;
  });
}

const lessonSchema = z.object({
  studentId: uuid,
  lessonDate: dateString("Lesson date"),
  lessonCount: z.coerce.number({ error: "Number of lessons is required" }).int().min(1, { error: "At least 1 lesson" }).max(100),
  price: moneyField,
  workerId: optionalUuid,
  notes: optionalText(1000, "Notes"),
});

export async function addLessons(ctx: Ctx, input: unknown) {
  assertFinance(ctx);
  const data = parseInput(lessonSchema, input);
  const price = amount(ctx, data.price, "price", true);
  return withTenant(ctx, async (tx) => {
    const [student] = await tx<{ name: string; currency: string }[]>`
      select name, currency from students where id = ${data.studentId} and business_id = ${ctx.businessId}`;
    if (!student) throw notFound("Student");
    const [row] = await tx<{ id: string }[]>`
      insert into lessons (business_id, student_id, lesson_date, lesson_count, price_minor, currency, worker_id, notes, created_by)
      values (${ctx.businessId}, ${data.studentId}, ${data.lessonDate}, ${data.lessonCount}, ${price}, ${student.currency.trim()},
        ${data.workerId}, ${data.notes}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, {
      type: "lesson.added",
      entityType: "lesson",
      entityId: row.id,
      summary: `${data.lessonCount} lesson${data.lessonCount === 1 ? "" : "s"} for ${student.name} (${formatMoney(price * data.lessonCount, student.currency.trim())})`,
    });
    return row.id;
  });
}

export async function archiveLesson(ctx: Ctx, id: string) {
  assertFinance(ctx);
  const lessonId = parseInput(uuid, id);
  await withTenant(ctx, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      update lessons set archived_at = now() where id = ${lessonId} and business_id = ${ctx.businessId} and archived_at is null returning id`;
    if (!row) throw notFound("Lesson");
    await logActivity(tx, ctx, { type: "lesson.removed", entityType: "lesson", entityId: lessonId, summary: "Removed a lesson" });
  });
}

const studentPaymentSchema = z.object({
  studentId: uuid,
  amount: moneyField,
  receivedOn: dateString("Date received"),
  paymentMethod,
  description: optionalText(1000, "Note"),
  idempotencyKey: z.string().max(100).optional().nullable(),
});

export async function recordStudentPayment(ctx: Ctx, input: unknown): Promise<{ id: string; duplicate: boolean }> {
  assertFinance(ctx);
  const data = parseInput(studentPaymentSchema, input);
  const minor = amount(ctx, data.amount);
  return withTenant(ctx, async (tx) => {
    if (data.idempotencyKey) {
      const [dup] = await tx<{ id: string }[]>`
        select id from income_records where business_id = ${ctx.businessId} and idempotency_key = ${data.idempotencyKey}`;
      if (dup) return { id: dup.id, duplicate: true };
    }
    const [student] = await tx<{ name: string; currency: string }[]>`
      select name, currency from students where id = ${data.studentId} and business_id = ${ctx.businessId}`;
    if (!student) throw notFound("Student");
    const currency = student.currency.trim();
    const [row] = await tx<{ id: string }[]>`
      insert into income_records (business_id, amount_minor, currency, received_on, category, student_id, description,
        payment_method, idempotency_key, created_by)
      values (${ctx.businessId}, ${minor}, ${currency}, ${data.receivedOn}, ${STUDENT_PAYMENT_CATEGORY}, ${data.studentId},
        ${data.description ?? `Payment from ${student.name}`}, ${data.paymentMethod}, ${data.idempotencyKey ?? null}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, {
      type: "income.recorded",
      entityType: "income",
      entityId: row.id,
      summary: `${student.name} paid ${formatMoney(minor, currency)}`,
      metadata: { amountMinor: minor, currency, category: STUDENT_PAYMENT_CATEGORY },
    });
    return { id: row.id, duplicate: false };
  });
}

// ------------------------------------------------------------------ workers

export type WorkerRow = {
  id: string;
  name: string;
  phone: string | null;
  jobTitle: string | null;
  monthlySalaryMinor: number;
  currency: string;
  payDay: number;
  startDate: string;
  notes: string | null;
  status: "active" | "inactive";
  paidThisMonthMinor: number;
  dueThisMonthMinor: number; // salary still to pay for the chosen month (0 when not due)
};

const workerSchema = z.object({
  name: requiredText(200, "Name"),
  phone: optionalPhone,
  jobTitle: optionalText(80, "Job"),
  salary: moneyField,
  payDay: z.coerce.number().int().min(1).max(28).default(1),
  startDate: dateString("Start date"),
  notes: optionalText(5000, "Notes"),
  status: z.enum(["active", "inactive"]).default("active"),
});

export async function listWorkers(ctx: Ctx, month?: string | null) {
  assertFinance(ctx);
  const m = monthStart(ctx, month);
  return withTenant(ctx, (tx) => workerRows(tx, ctx, m));
}

function workerRows(tx: Tx, ctx: Ctx, m: string) {
  return tx<WorkerRow[]>`
    select w.id, w.name, w.phone, w.job_title, w.monthly_salary_minor, w.currency, w.pay_day, w.start_date, w.notes, w.status,
      coalesce(p.total, 0)::bigint as paid_this_month_minor,
      (case when w.status = 'active' and w.start_date <= ${endOfMonth(m)}::date
        then greatest(w.monthly_salary_minor - coalesce(p.total, 0), 0) else 0 end)::bigint as due_this_month_minor
    from workers w
    left join lateral (
      select sum(amount_minor) as total from expenses
      where business_id = w.business_id and worker_id = w.id and pay_month = ${m}::date and archived_at is null
    ) p on true
    where w.business_id = ${ctx.businessId}
    order by w.status, lower(w.name)`;
}

export async function saveWorker(ctx: Ctx, id: string | null, input: unknown): Promise<string> {
  assertFinance(ctx);
  const data = parseInput(workerSchema, input);
  const salary = amount(ctx, data.salary, "salary", true);
  return withTenant(ctx, async (tx) => {
    if (id) {
      const workerId = parseInput(uuid, id);
      const [row] = await tx<{ id: string }[]>`
        update workers set name = ${data.name}, phone = ${data.phone}, job_title = ${data.jobTitle}, monthly_salary_minor = ${salary},
          pay_day = ${data.payDay}, start_date = ${data.startDate}, notes = ${data.notes}, status = ${data.status}
        where id = ${workerId} and business_id = ${ctx.businessId} returning id`;
      if (!row) throw notFound("Worker");
      return row.id;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into workers (business_id, name, phone, job_title, monthly_salary_minor, currency, pay_day, start_date, notes, status, created_by)
      values (${ctx.businessId}, ${data.name}, ${data.phone}, ${data.jobTitle}, ${salary}, ${ctx.business.defaultCurrency},
        ${data.payDay}, ${data.startDate}, ${data.notes}, ${data.status}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, { type: "worker.created", entityType: "worker", entityId: row.id, summary: `Added worker ${data.name}` });
    return row.id;
  });
}

// ------------------------------------------------------------------ bills (rent etc.)

export type BillRow = {
  id: string;
  name: string;
  category: string;
  amountMinor: number;
  currency: string;
  dueDay: number;
  status: "active" | "inactive";
  paidThisMonthMinor: number;
  dueThisMonthMinor: number;
};

const billSchema = z.object({
  name: requiredText(120, "Name"),
  category: requiredText(60, "Category"),
  amount: moneyField,
  dueDay: z.coerce.number().int().min(1).max(28).default(1),
  status: z.enum(["active", "inactive"]).default("active"),
});

function billRows(tx: Tx, ctx: Ctx, m: string) {
  return tx<BillRow[]>`
    select b.id, b.name, b.category, b.amount_minor, b.currency, b.due_day, b.status,
      coalesce(p.total, 0)::bigint as paid_this_month_minor,
      (case when b.status = 'active' then greatest(b.amount_minor - coalesce(p.total, 0), 0) else 0 end)::bigint as due_this_month_minor
    from bills b
    left join lateral (
      select sum(amount_minor) as total from expenses
      where business_id = b.business_id and bill_id = b.id and pay_month = ${m}::date and archived_at is null
    ) p on true
    where b.business_id = ${ctx.businessId}
    order by b.status, b.due_day, lower(b.name)`;
}

export async function listBills(ctx: Ctx, month?: string | null) {
  assertFinance(ctx);
  const m = monthStart(ctx, month);
  return withTenant(ctx, (tx) => billRows(tx, ctx, m));
}

export async function saveBill(ctx: Ctx, id: string | null, input: unknown): Promise<string> {
  assertFinance(ctx);
  const data = parseInput(billSchema, input);
  const minor = amount(ctx, data.amount);
  return withTenant(ctx, async (tx) => {
    if (id) {
      const billId = parseInput(uuid, id);
      const [row] = await tx<{ id: string }[]>`
        update bills set name = ${data.name}, category = ${data.category}, amount_minor = ${minor}, due_day = ${data.dueDay}, status = ${data.status}
        where id = ${billId} and business_id = ${ctx.businessId} returning id`;
      if (!row) throw notFound("Bill");
      return row.id;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into bills (business_id, name, category, amount_minor, currency, due_day, status, created_by)
      values (${ctx.businessId}, ${data.name}, ${data.category}, ${minor}, ${ctx.business.defaultCurrency}, ${data.dueDay}, ${data.status}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, { type: "bill.created", entityType: "bill", entityId: row.id, summary: `Added monthly bill ${data.name}` });
    return row.id;
  });
}

// ------------------------------------------------------------------ paying a worker or a bill

const payoutSchema = z.object({
  workerId: optionalUuid,
  billId: optionalUuid,
  payMonth: z.string().regex(/^\d{4}-\d{2}$/, { error: "Choose the month this payment is for" }),
  amount: moneyField,
  paidOn: dateString("Date paid"),
  paymentMethod,
  description: optionalText(1000, "Note"),
  idempotencyKey: z.string().max(100).optional().nullable(),
});

export async function recordPayout(ctx: Ctx, input: unknown): Promise<{ id: string; duplicate: boolean }> {
  assertFinance(ctx);
  const data = parseInput(payoutSchema, input);
  if (!!data.workerId === !!data.billId) throw invalid("Choose a worker or a bill to pay.");
  const minor = amount(ctx, data.amount);
  const payMonth = data.payMonth + "-01";
  return withTenant(ctx, async (tx) => {
    if (data.idempotencyKey) {
      const [dup] = await tx<{ id: string }[]>`
        select id from expenses where business_id = ${ctx.businessId} and idempotency_key = ${data.idempotencyKey}`;
      if (dup) return { id: dup.id, duplicate: true };
    }
    const [target] = data.workerId
      ? await tx<{ name: string; currency: string; category: string }[]>`
          select name, currency, ${SALARY_CATEGORY} as category from workers where id = ${data.workerId} and business_id = ${ctx.businessId}`
      : await tx<{ name: string; currency: string; category: string }[]>`
          select name, currency, category from bills where id = ${data.billId} and business_id = ${ctx.businessId}`;
    if (!target) throw notFound(data.workerId ? "Worker" : "Bill");
    const currency = target.currency.trim();
    const [row] = await tx<{ id: string }[]>`
      insert into expenses (business_id, amount_minor, currency, spent_on, category, supplier, description, payment_method,
        worker_id, bill_id, pay_month, idempotency_key, created_by)
      values (${ctx.businessId}, ${minor}, ${currency}, ${data.paidOn}, ${target.category}, ${target.name},
        ${data.description ?? (data.workerId ? `Salary for ${data.payMonth}` : `${target.name} for ${data.payMonth}`)},
        ${data.paymentMethod}, ${data.workerId}, ${data.billId}, ${payMonth}, ${data.idempotencyKey ?? null}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, {
      type: "expense.recorded",
      entityType: "expense",
      entityId: row.id,
      summary: `Paid ${target.name} ${formatMoney(minor, currency)} for ${data.payMonth}`,
      metadata: { amountMinor: minor, currency, category: target.category },
    });
    return { id: row.id, duplicate: false };
  });
}

// ------------------------------------------------------------------ owner's own money

export type OwnerMoneyRow = {
  id: string;
  direction: "in" | "out";
  amountMinor: number;
  currency: string;
  happenedOn: string;
  note: string | null;
};

const ownerSchema = z.object({
  direction: z.enum(["in", "out"]),
  amount: moneyField,
  happenedOn: dateString("Date"),
  note: optionalText(1000, "Note"),
});

export async function listOwnerMoney(ctx: Ctx) {
  assertFinance(ctx);
  return withTenant(ctx, async (tx) => {
    const rows = await tx<OwnerMoneyRow[]>`
      select id, direction, amount_minor, currency, happened_on, note from owner_transactions
      where business_id = ${ctx.businessId} and archived_at is null
      order by happened_on desc, created_at desc limit 1000`;
    const [t] = await tx<{ putIn: number; tookOut: number }[]>`
      select coalesce(sum(amount_minor) filter (where direction = 'in'), 0)::bigint as put_in,
        coalesce(sum(amount_minor) filter (where direction = 'out'), 0)::bigint as took_out
      from owner_transactions where business_id = ${ctx.businessId} and archived_at is null and currency = ${ctx.business.defaultCurrency}`;
    return { rows, putInMinor: t.putIn, tookOutMinor: t.tookOut };
  });
}

export async function addOwnerMoney(ctx: Ctx, input: unknown) {
  assertFinance(ctx);
  const data = parseInput(ownerSchema, input);
  const minor = amount(ctx, data.amount);
  const cur = ctx.business.defaultCurrency;
  return withTenant(ctx, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into owner_transactions (business_id, direction, amount_minor, currency, happened_on, note, created_by)
      values (${ctx.businessId}, ${data.direction}, ${minor}, ${cur}, ${data.happenedOn}, ${data.note}, ${ctx.userId})
      returning id`;
    await logActivity(tx, ctx, {
      type: data.direction === "in" ? "owner.put_in" : "owner.took_out",
      entityType: "owner_money",
      entityId: row.id,
      summary: data.direction === "in" ? `Owner put in ${formatMoney(minor, cur)}` : `Owner took out ${formatMoney(minor, cur)}`,
    });
    return row.id;
  });
}

export async function archiveOwnerMoney(ctx: Ctx, id: string) {
  assertFinance(ctx);
  const rowId = parseInput(uuid, id);
  await withTenant(ctx, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      update owner_transactions set archived_at = now(), archived_by = ${ctx.userId}
      where id = ${rowId} and business_id = ${ctx.businessId} and archived_at is null returning id`;
    if (!row) throw new AppError("not_found", "Record not found.");
    await logActivity(tx, ctx, { type: "owner.removed", entityType: "owner_money", entityId: rowId, summary: "Removed an owner money record" });
  });
}

// ------------------------------------------------------------------ the whole picture

export type MoneyFlow = {
  month: string; // first day of the month
  currency: string;
  in: { studentsMinor: number; otherMinor: number; totalMinor: number };
  out: { salariesMinor: number; billsMinor: number; otherMinor: number; totalMinor: number; otherByCategory: { category: string; totalMinor: number }[] };
  profitMinor: number;
  owner: { putInMinor: number; tookOutMinor: number; allTimePutInMinor: number; allTimeTookOutMinor: number };
  cashNowMinor: number; // all-time: income − expenses + owner in − owner out
  lessonsThisMonth: number;
  lessonsValueMinor: number;
  studentsOweMinor: number;
  studentsOwing: { id: string; name: string; balanceMinor: number }[];
  toPay: { kind: "worker" | "bill"; id: string; name: string; detail: string; dueDay: number; dueMinor: number }[];
  toPayTotalMinor: number;
  workers: WorkerRow[];
  bills: BillRow[];
  months: { month: string; inMinor: number; outMinor: number; ownerInMinor: number }[];
};

export async function getMoneyFlow(ctx: Ctx, month?: string | null): Promise<MoneyFlow> {
  assertFinance(ctx);
  const m = monthStart(ctx, month);
  const end = endOfMonth(m);
  const cur = ctx.business.defaultCurrency;
  return withTenant(ctx, async (tx) => {
    const [inc] = await tx<{ students: number; other: number }[]>`
      select coalesce(sum(amount_minor) filter (where student_id is not null), 0)::bigint as students,
        coalesce(sum(amount_minor) filter (where student_id is null), 0)::bigint as other
      from income_records where business_id = ${ctx.businessId} and archived_at is null and currency = ${cur}
        and received_on between ${m} and ${end}`;
    const [exp] = await tx<{ salaries: number; bills: number; other: number }[]>`
      select coalesce(sum(amount_minor) filter (where worker_id is not null), 0)::bigint as salaries,
        coalesce(sum(amount_minor) filter (where bill_id is not null), 0)::bigint as bills,
        coalesce(sum(amount_minor) filter (where worker_id is null and bill_id is null), 0)::bigint as other
      from expenses where business_id = ${ctx.businessId} and archived_at is null and currency = ${cur}
        and spent_on between ${m} and ${end}`;
    const otherByCategory = await tx<{ category: string; totalMinor: number }[]>`
      select category, sum(amount_minor)::bigint as total_minor from expenses
      where business_id = ${ctx.businessId} and archived_at is null and currency = ${cur} and spent_on between ${m} and ${end}
        and worker_id is null and bill_id is null
      group by 1 order by 2 desc`;
    const [own] = await tx<{ putIn: number; tookOut: number; allIn: number; allOut: number }[]>`
      select
        coalesce(sum(amount_minor) filter (where direction = 'in' and happened_on between ${m} and ${end}), 0)::bigint as put_in,
        coalesce(sum(amount_minor) filter (where direction = 'out' and happened_on between ${m} and ${end}), 0)::bigint as took_out,
        coalesce(sum(amount_minor) filter (where direction = 'in'), 0)::bigint as all_in,
        coalesce(sum(amount_minor) filter (where direction = 'out'), 0)::bigint as all_out
      from owner_transactions where business_id = ${ctx.businessId} and archived_at is null and currency = ${cur}`;
    const [cash] = await tx<{ inc: number; exp: number }[]>`
      select
        (select coalesce(sum(amount_minor), 0) from income_records where business_id = ${ctx.businessId} and archived_at is null and currency = ${cur})::bigint as inc,
        (select coalesce(sum(amount_minor), 0) from expenses where business_id = ${ctx.businessId} and archived_at is null and currency = ${cur})::bigint as exp`;
    const [les] = await tx<{ count: number; value: number }[]>`
      select coalesce(sum(lesson_count), 0)::int as count, coalesce(sum(lesson_count * price_minor), 0)::bigint as value
      from lessons where business_id = ${ctx.businessId} and archived_at is null and currency = ${cur} and lesson_date between ${m} and ${end}`;
    const students = await studentRows(tx, ctx, { month: m });
    const workers = await workerRows(tx, ctx, m);
    const bills = await billRows(tx, ctx, m);
    const months = await tx<{ month: string; inMinor: number; outMinor: number; ownerInMinor: number }[]>`
      with ms as (select generate_series(${m}::date - interval '5 months', ${m}::date, interval '1 month')::date as month)
      select to_char(ms.month, 'YYYY-MM') as month,
        (select coalesce(sum(amount_minor), 0) from income_records where business_id = ${ctx.businessId} and archived_at is null
          and currency = ${cur} and date_trunc('month', received_on) = ms.month)::bigint as in_minor,
        (select coalesce(sum(amount_minor), 0) from expenses where business_id = ${ctx.businessId} and archived_at is null
          and currency = ${cur} and date_trunc('month', spent_on) = ms.month)::bigint as out_minor,
        (select coalesce(sum(amount_minor), 0) from owner_transactions where business_id = ${ctx.businessId} and archived_at is null
          and direction = 'in' and currency = ${cur} and date_trunc('month', happened_on) = ms.month)::bigint as owner_in_minor
      from ms order by ms.month`;

    const owing = students.filter((s) => s.balanceMinor > 0 && s.currency.trim() === cur).sort((a, b) => b.balanceMinor - a.balanceMinor);
    const toPay: MoneyFlow["toPay"] = [
      ...workers
        .filter((w) => w.dueThisMonthMinor > 0 && w.currency.trim() === cur)
        .map((w) => ({ kind: "worker" as const, id: w.id, name: w.name, detail: w.jobTitle ?? "Salary", dueDay: w.payDay, dueMinor: w.dueThisMonthMinor })),
      ...bills
        .filter((b) => b.dueThisMonthMinor > 0 && b.currency.trim() === cur)
        .map((b) => ({ kind: "bill" as const, id: b.id, name: b.name, detail: b.category, dueDay: b.dueDay, dueMinor: b.dueThisMonthMinor })),
    ].sort((a, b) => a.dueDay - b.dueDay);

    const inTotal = inc.students + inc.other;
    const outTotal = exp.salaries + exp.bills + exp.other;
    return {
      month: m,
      currency: cur,
      in: { studentsMinor: inc.students, otherMinor: inc.other, totalMinor: inTotal },
      out: { salariesMinor: exp.salaries, billsMinor: exp.bills, otherMinor: exp.other, totalMinor: outTotal, otherByCategory },
      profitMinor: inTotal - outTotal,
      owner: { putInMinor: own.putIn, tookOutMinor: own.tookOut, allTimePutInMinor: own.allIn, allTimeTookOutMinor: own.allOut },
      cashNowMinor: cash.inc - cash.exp + own.allIn - own.allOut,
      lessonsThisMonth: les.count,
      lessonsValueMinor: les.value,
      studentsOweMinor: owing.reduce((a, s) => a + s.balanceMinor, 0),
      studentsOwing: owing.slice(0, 8).map((s) => ({ id: s.id, name: s.name, balanceMinor: s.balanceMinor })),
      toPay,
      toPayTotalMinor: toPay.reduce((a, t) => a + t.dueMinor, 0),
      workers,
      bills,
      months,
    };
  });
}

// ------------------------------------------------------------------ history: every movement of money in one list

export type HistoryRow = {
  source: "income" | "expense" | "owner";
  id: string;
  direction: "in" | "out";
  happenedOn: string;
  amountMinor: number;
  currency: string;
  title: string;
  detail: string | null;
  paymentMethod: string | null;
};

export async function listHistory(ctx: Ctx, opts: { month?: string | null; show?: string | null; q?: string | null }) {
  assertFinance(ctx);
  const m = monthStart(ctx, opts.month);
  const end = endOfMonth(m);
  const show = opts.show === "in" || opts.show === "out" || opts.show === "owner" ? opts.show : "all";
  const q = (opts.q ?? "").trim().slice(0, 100).toLowerCase();
  return withTenant(ctx, async (tx) => {
    const rows = await tx<HistoryRow[]>`
      select * from (
        select 'income' as source, r.id, 'in' as direction, r.received_on as happened_on, r.amount_minor, r.currency,
          coalesce(s.name, nullif(r.description, ''), r.category) as title,
          case when s.id is not null then 'Student payment' else r.category end as detail, r.payment_method, r.created_at
        from income_records r left join students s on s.id = r.student_id
        where r.business_id = ${ctx.businessId} and r.archived_at is null and r.received_on between ${m} and ${end}
        union all
        select 'expense', e.id, 'out', e.spent_on, e.amount_minor, e.currency,
          coalesce(nullif(e.supplier, ''), nullif(e.description, ''), e.category),
          case when e.worker_id is not null then 'Salary' else e.category end, e.payment_method, e.created_at
        from expenses e
        where e.business_id = ${ctx.businessId} and e.archived_at is null and e.spent_on between ${m} and ${end}
        union all
        select 'owner', o.id, o.direction, o.happened_on, o.amount_minor, o.currency,
          case when o.direction = 'in' then 'I put money in' else 'I took money out' end, o.note, null, o.created_at
        from owner_transactions o
        where o.business_id = ${ctx.businessId} and o.archived_at is null and o.happened_on between ${m} and ${end}
      ) h
      order by happened_on desc, created_at desc`;
    const totals = {
      inMinor: rows.filter((r) => r.source === "income").reduce((a, r) => a + r.amountMinor, 0),
      outMinor: rows.filter((r) => r.source === "expense").reduce((a, r) => a + r.amountMinor, 0),
      ownerInMinor: rows.filter((r) => r.source === "owner" && r.direction === "in").reduce((a, r) => a + r.amountMinor, 0),
      ownerOutMinor: rows.filter((r) => r.source === "owner" && r.direction === "out").reduce((a, r) => a + r.amountMinor, 0),
    };
    const filtered = rows.filter((r) => {
      if (show === "in" && r.source !== "income") return false;
      if (show === "out" && r.source !== "expense") return false;
      if (show === "owner" && r.source !== "owner") return false;
      return !q || `${r.title} ${r.detail ?? ""}`.toLowerCase().includes(q);
    });
    return { month: m, show, rows: filtered, totals };
  });
}
