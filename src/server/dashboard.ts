import { withTenant } from "./db";
import type { Ctx } from "./types";
import { listActivity, type ActivityRow } from "./activity";
import { can } from "@/lib/permissions";
import { addDays, daysBetween, endOfMonth, startOfMonth, startOfWeek, todayIn, zonedTimeToUtc } from "@/lib/time";

export type Period = "today" | "week" | "month" | "custom";

export function resolvePeriod(ctx: Ctx, period: string | undefined, from?: string, to?: string) {
  const today = todayIn(ctx.business.timezone);
  const valid = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (period === "today") return { period: "today" as Period, from: today, to: today };
  if (period === "week") {
    const start = startOfWeek(today, ctx.business.weekStartsOn);
    return { period: "week" as Period, from: start, to: addDays(start, 6) };
  }
  if (period === "custom" && valid(from) && valid(to) && from! <= to! && daysBetween(from!, to!) <= 366 * 3) {
    return { period: "custom" as Period, from: from!, to: to! };
  }
  return { period: "month" as Period, from: startOfMonth(today), to: endOfMonth(today) };
}

export type Money = { currency: string; amountMinor: number };

export type Dashboard = {
  today: string;
  range: { from: string; to: string };
  finance: null | {
    revenue: Money[]; // money received in the period (income records incl. invoice payments)
    expenses: Money[];
    outstanding: Money[]; // what students still owe (lessons given − payments), all dates
    chart: { bucket: string; incomeMinor: number; expenseMinor: number }[]; // default currency only
    chartGranularity: "day" | "month";
  };
  activeCustomers: number | null;
  tasksDueToday: number;
  overdueTasks: number;
  upcomingAppointments: { id: string; title: string; startsAt: Date; customerName: string | null; employeeName: string | null }[];
  needsAttention: { kind: string; title: string; detail: string; href: string; tone: "danger" | "warning" }[];
  myTasks: { id: string; title: string; dueDate: string | null; priority: string; status: string; customerName: string | null }[];
  activity: ActivityRow[];
};

export async function getDashboard(ctx: Ctx, range: { from: string; to: string }): Promise<Dashboard> {
  const tz = ctx.business.timezone;
  const today = todayIn(tz);
  const finance = can(ctx, "finance.view");
  const staff = can(ctx, "tasks.manage");
  const nowUtc = new Date();
  const weekAheadUtc = zonedTimeToUtc(addDays(today, 8), "00:00", tz);
  const granularity: "day" | "month" = daysBetween(range.from, range.to) > 62 ? "month" : "day";
  const currency = ctx.business.defaultCurrency;

  return withTenant(ctx, async (tx) => {
    const taskScope = staff ? tx`` : tx`and assignee_id = ${ctx.userId}`;
    const [[taskCounts], appointments, myTasks, activity, customers] = await Promise.all([
      tx<{ dueToday: number; overdue: number }[]>`
        select count(*) filter (where due_date = ${today})::int as due_today,
               count(*) filter (where due_date < ${today})::int as overdue
        from tasks where business_id = ${ctx.businessId} and archived_at is null and status <> 'completed' ${taskScope}`,
      tx<Dashboard["upcomingAppointments"]>`
        select a.id, a.title, a.starts_at, c.name as customer_name, e.name as employee_name
        from appointments a left join customers c on c.id = a.customer_id left join people e on e.id = a.employee_id
        where a.business_id = ${ctx.businessId} and a.status = 'scheduled' and a.ends_at > ${nowUtc} and a.starts_at < ${weekAheadUtc}
          ${staff ? tx`` : tx`and a.employee_id = ${ctx.userId}`}
        order by a.starts_at limit 8`,
      tx<Dashboard["myTasks"]>`
        select t.id, t.title, t.due_date, t.priority, t.status, c.name as customer_name
        from tasks t left join customers c on c.id = t.customer_id
        where t.business_id = ${ctx.businessId} and t.archived_at is null and t.status <> 'completed' and t.assignee_id = ${ctx.userId}
        order by t.due_date nulls last, case t.priority when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end
        limit 8`,
      listActivity(tx, { limit: 12 }),
      staff
        ? tx<{ n: number }[]>`select count(*)::int as n from customers where business_id = ${ctx.businessId} and archived_at is null and status = 'active'`
        : Promise.resolve(null),
    ]);

    let financeBlock: Dashboard["finance"] = null;
    const needsAttention: Dashboard["needsAttention"] = [];

    if (finance) {
      const [revenue, expenses, outstanding, chart] = await Promise.all([
        tx<Money[]>`
          select currency, sum(amount_minor)::bigint as amount_minor from income_records
          where business_id = ${ctx.businessId} and archived_at is null and received_on between ${range.from} and ${range.to}
          group by currency order by (currency = ${currency}) desc, currency`,
        tx<Money[]>`
          select currency, sum(amount_minor)::bigint as amount_minor from expenses
          where business_id = ${ctx.businessId} and archived_at is null and spent_on between ${range.from} and ${range.to}
          group by currency order by (currency = ${currency}) desc, currency`,
        tx<Money[]>`
          select currency, sum(balance)::bigint as amount_minor from (
            select s.currency,
              coalesce((select sum(lesson_count * price_minor) from lessons l where l.business_id = s.business_id and l.student_id = s.id and l.archived_at is null), 0)
              - coalesce((select sum(amount_minor) from income_records r where r.business_id = s.business_id and r.student_id = s.id and r.archived_at is null), 0) as balance
            from students s where s.business_id = ${ctx.businessId}
          ) b where balance > 0
          group by currency order by (currency = ${currency}) desc, currency`,
        granularity === "day"
          ? tx<{ bucket: string; incomeMinor: number; expenseMinor: number }[]>`
              select d::date::text as bucket,
                coalesce((select sum(amount_minor) from income_records r where r.business_id = ${ctx.businessId} and r.archived_at is null
                  and r.currency = ${currency} and r.received_on = d::date), 0)::bigint as income_minor,
                coalesce((select sum(amount_minor) from expenses e where e.business_id = ${ctx.businessId} and e.archived_at is null
                  and e.currency = ${currency} and e.spent_on = d::date), 0)::bigint as expense_minor
              from generate_series(${range.from}::date, ${range.to}::date, interval '1 day') d order by 1`
          : tx<{ bucket: string; incomeMinor: number; expenseMinor: number }[]>`
              select to_char(m, 'YYYY-MM') as bucket,
                coalesce((select sum(amount_minor) from income_records r where r.business_id = ${ctx.businessId} and r.archived_at is null
                  and r.currency = ${currency} and date_trunc('month', r.received_on) = m and r.received_on between ${range.from} and ${range.to}), 0)::bigint as income_minor,
                coalesce((select sum(amount_minor) from expenses e where e.business_id = ${ctx.businessId} and e.archived_at is null
                  and e.currency = ${currency} and date_trunc('month', e.spent_on) = m and e.spent_on between ${range.from} and ${range.to}), 0)::bigint as expense_minor
              from generate_series(date_trunc('month', ${range.from}::date), date_trunc('month', ${range.to}::date), interval '1 month') m order by 1`,
      ]);
      financeBlock = {
        revenue: revenue.map((r) => ({ ...r, currency: r.currency.trim() })),
        expenses: expenses.map((r) => ({ ...r, currency: r.currency.trim() })),
        outstanding: outstanding.map((r) => ({ ...r, currency: r.currency.trim() })),
        chart,
        chartGranularity: granularity,
      };
    }

    const overdueTasks = await tx<{ id: string; title: string; dueDate: string; assigneeName: string | null }[]>`
      select t.id, t.title, t.due_date, p.name as assignee_name from tasks t left join people p on p.id = t.assignee_id
      where t.business_id = ${ctx.businessId} and t.archived_at is null and t.status <> 'completed' and t.due_date < ${today}
        ${staff ? tx`` : tx`and t.assignee_id = ${ctx.userId}`}
      order by case t.priority when 'urgent' then 0 when 'high' then 1 else 2 end, t.due_date limit 4`;
    for (const t of overdueTasks) {
      needsAttention.push({
        kind: "task",
        title: t.title,
        detail: `Overdue since ${t.dueDate}${t.assigneeName ? ` · ${t.assigneeName}` : " · unassigned"}`,
        href: `/tasks?task=${t.id}`,
        tone: "danger",
      });
    }
    if (staff) {
      const unassignedToday = await tx<{ n: number }[]>`
        select count(*)::int as n from tasks where business_id = ${ctx.businessId} and archived_at is null
          and status <> 'completed' and assignee_id is null and due_date <= ${addDays(today, 1)}`;
      if (unassignedToday[0].n > 0) {
        needsAttention.push({
          kind: "task",
          title: `${unassignedToday[0].n} task${unassignedToday[0].n === 1 ? "" : "s"} due soon with no one assigned`,
          detail: "Assign them so nothing slips",
          href: "/tasks?assignee=none",
          tone: "warning",
        });
      }
      const unassignedAppts = await tx<{ n: number }[]>`
        select count(*)::int as n from appointments where business_id = ${ctx.businessId} and status = 'scheduled'
          and employee_id is null and starts_at > ${nowUtc} and starts_at < ${weekAheadUtc}`;
      if (unassignedAppts[0].n > 0) {
        needsAttention.push({
          kind: "appointment",
          title: `${unassignedAppts[0].n} upcoming appointment${unassignedAppts[0].n === 1 ? "" : "s"} without a team member`,
          detail: "Next 7 days",
          href: "/appointments",
          tone: "warning",
        });
      }
    }

    return {
      today,
      range,
      finance: financeBlock,
      activeCustomers: customers ? customers[0].n : null,
      tasksDueToday: taskCounts.dueToday,
      overdueTasks: taskCounts.overdue,
      upcomingAppointments: appointments,
      needsAttention,
      myTasks,
      activity,
    };
  });
}
